"""Real filesystem/ASGI crash recovery and preservation checks (no models)."""
import asyncio
import io
import json
import fcntl
import os
import signal
import subprocess
import sys
import tempfile
import time
import unittest
import uuid
import wave
from pathlib import Path
from unittest.mock import patch

import httpx
from fastapi import FastAPI
from worker.editor_api import EditorService, install
from worker.store import Store

ROOT = Path(__file__).resolve().parents[2]


def uid():
    return uuid.uuid4().hex


def recording():
    content = io.BytesIO()
    with wave.open(content, "wb") as audio:
        audio.setnchannels(1)
        audio.setsampwidth(2)
        audio.setframerate(16000)
        audio.writeframes(b"\0\0" * 1600)
    return content.getvalue()


class RecoveryTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.data = Path(self.temp.name)
        self.store = Store(self.data)
        self.app = FastAPI()
        @self.app.middleware("http")
        async def owners(request, call_next):
            request.state.owner = request.headers.get("x-owner", "alice")
            return await call_next(request)
        self.service = install(self.app, self.store, self.data, ROOT)
        async def heartbeat():
            while True:
                await asyncio.sleep(.025)
        self.heartbeat = asyncio.create_task(heartbeat())
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url="http://test")
        self.graph = (await self.client.post("/api/editor/projects", json={"name": "Keep my edits"})).json()
        self.project = self.graph["id"]
        self.base = f"/api/editor/projects/{self.project}"
        self.folder = self.service.directory / self.project
        (self.folder / "assets").mkdir(parents=True)
        (self.folder / "exports").mkdir()

    async def asyncTearDown(self):
        await self.client.aclose()
        self.service.shutdown()
        self.heartbeat.cancel()
        self.temp.cleanup()

    def orphan(self, content=None, expected=None):
        path = self.folder / "assets" / uid()
        artifact = self.service.recovery.begin_upload(self.project, path, "/private/person/stream.wav", expected)
        path.write_bytes(recording() if content is None else content)
        return artifact, path

    def export(self, status="running"):
        export = uid()
        record = {"id": export, "project": self.project, "revision": 0, "status": status, "progress": 42}
        with self.store.connection() as db:
            db.execute("INSERT INTO editor_exports VALUES (?,?,?,?)", (export, self.project, time.time(), json.dumps(record)))
        return export

    def restart(self):
        self.service.shutdown()
        other = EditorService(self.store, self.data, ROOT, 1024 ** 3)
        other.shutdown()
        return other

    async def test_restart_preserves_original_and_unregistered_media_idempotently(self):
        response = await self.client.post(self.base + "/assets?name=owned.wav", content=recording())
        self.assertEqual(response.status_code, 201, response.text)
        registered = next(iter(self.service.assets(self.project).values()))
        artifact, path = self.orphan(expected=len(recording()) + 5)
        legacy = path.with_name(uid())
        legacy.write_bytes(b"previous session unregistered recording")
        before = (await self.client.get(self.base)).json()
        self.restart()
        self.restart()
        self.assertEqual((await self.client.get(self.base)).json(), before)
        self.assertTrue(Path(registered["path"]).is_file())
        self.assertEqual(path.read_bytes(), recording())
        self.assertEqual(legacy.read_bytes(), b"previous session unregistered recording")
        inventory = (await self.client.get(self.base + "/recovery")).json()
        items = inventory["artifacts"]
        self.assertEqual(len(items), 2)
        known = next(item for item in items if item["id"] == artifact)
        self.assertEqual(known["name"], "stream.wav")
        self.assertEqual(known["completeness"], "incomplete")
        self.assertNotIn(str(self.data), json.dumps(inventory))
        self.assertEqual(len((await self.client.get(self.base + "/recovery")).json()["artifacts"]), 2)

    async def test_complete_bytes_restore_real_probe_and_atomic_graph_registration(self):
        artifact, path = self.orphan(expected=len(recording()))
        self.restart()
        response = await self.client.post(f"{self.base}/recovery/{artifact}/restore")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(len(response.json()["assets"]), 1)
        self.assertEqual(response.json()["assets"][0]["name"], "stream.wav")
        self.assertTrue(path.exists())
        self.assertEqual((await self.client.get(self.base + "/recovery")).json()["artifacts"], [])
        with self.store.connection() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM editor_artifacts").fetchone()[0], 0)
        self.assertEqual((await self.client.delete(f"{self.base}/recovery/{artifact}")).status_code, 404)

    async def test_legacy_unknown_bytes_restore_requires_real_validation(self):
        path = self.folder / "assets" / uid()
        path.write_bytes(recording())
        item = (await self.client.get(self.base + "/recovery")).json()["artifacts"][0]
        self.assertEqual(item["kind"], "unregistered-media")
        self.assertEqual(item["completeness"], "unknown")
        response = await self.client.post(f"{self.base}/recovery/{item['id']}/restore")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(len(response.json()["assets"]), 1)

    async def test_incomplete_or_undecodable_bytes_are_preserved_with_useful_errors(self):
        incomplete, path = self.orphan(expected=len(recording()) + 100)
        bad, bad_path = self.orphan(content=b"broken", expected=6)
        self.assertEqual((await self.client.post(f"{self.base}/recovery/{incomplete}/restore")).status_code, 409)
        result = await self.client.post(f"{self.base}/recovery/{bad}/restore")
        self.assertEqual(result.status_code, 422, result.text)
        self.assertIn("cannot be decoded", result.json()["detail"])
        self.assertTrue(path.exists())
        self.assertEqual(bad_path.read_bytes(), b"broken")
        backup = await self.client.get(f"{self.base}/recovery/{incomplete}/download")
        self.assertEqual(backup.content, recording())
        self.assertEqual(backup.headers["content-type"], "application/octet-stream")
        self.assertIn("attachment", backup.headers["content-disposition"])

    async def test_owner_scoping_explicit_discard_and_no_arbitrary_paths(self):
        artifact, path = self.orphan(content=b"partial")
        for method, suffix in [("get", "/recovery"), ("get", f"/recovery/{artifact}/download"), ("post", f"/recovery/{artifact}/restore"), ("delete", f"/recovery/{artifact}")]:
            response = await getattr(self.client, method)(self.base + suffix, headers={"x-owner": "bob"})
            self.assertEqual(response.status_code, 404, response.text)
        other = (await self.client.post("/api/editor/projects", json={"name": "Other"})).json()["id"]
        self.assertEqual((await self.client.delete(f"/api/editor/projects/{other}/recovery/{artifact}")).status_code, 404)
        self.assertEqual((await self.client.get(self.base + "/recovery/not-an-id/download")).status_code, 404)
        self.assertTrue(path.exists())
        response = await self.client.delete(f"{self.base}/recovery/{artifact}")
        self.assertEqual(response.json(), {"discarded": True})
        self.assertFalse(path.exists())
        self.assertEqual((await self.client.get(self.base)).json()["name"], "Keep my edits")

    async def test_active_uploads_and_renders_are_never_cleaned_by_inventory(self):
        artifact, path = self.orphan()
        export = self.export()
        partial = self.folder / "exports" / f"{export}.partial.mp4"
        partial.write_bytes(b"actively rendering")
        self.service.uploads.add(self.project)
        try:
            for method, suffix in [("get", "/recovery"), ("post", f"/recovery/{artifact}/restore"), ("delete", f"/recovery/{artifact}"), ("get", f"/recovery/{artifact}/download")]:
                self.assertEqual((await getattr(self.client, method)(self.base + suffix)).status_code, 409)
        finally:
            self.service.uploads.discard(self.project)
        await self.client.get(self.base + "/recovery")
        self.assertTrue(path.exists())
        self.assertEqual(partial.read_bytes(), b"actively rendering")
        self.assertEqual(self.service.export(export)["status"], "running")

    async def test_startup_cleans_only_known_derived_shapes_and_keeps_final_exports(self):
        export = self.export()
        exports = self.folder / "exports"
        final = exports / f"{export}.mp4"
        final.write_bytes(b"finished output before completion commit")
        partial = exports / f"{export}.partial.mp4"
        partial.write_bytes(b"derived partial")
        scratch = exports / "cutlist-render-abc12345"
        scratch.mkdir()
        (scratch / "render.lock").write_text("cutlist editor render lease v1\n")
        (scratch / "fonts").mkdir()
        (scratch / "fonts" / "NotoSans.ttf").write_bytes(b"font copy")
        (scratch / "part-00000.mov").write_bytes(b"derived frames")
        (scratch / "captions-0.ass").write_bytes(b"derived captions")
        (scratch / "parts.txt").write_text("file 'part-00000.mov'")
        unknown = exports / "cutlist-render-unknown1"
        unknown.mkdir()
        (unknown / "editor-original.mov").write_bytes(b"user work")
        other_partial = exports / f"{uid()}.partial.mp4"
        other_partial.write_bytes(b"not tied to interrupted record")
        other = self.restart()
        self.assertEqual(other.recovery_summary["removedRenderArtifacts"], 1)
        self.assertEqual(other.export(export)["status"], "error")
        self.assertTrue(partial.exists())  # Unknown tree makes an orphan child possible.
        self.assertFalse(scratch.exists())
        self.assertEqual(final.read_bytes(), b"finished output before completion commit")
        self.assertEqual((unknown / "editor-original.mov").read_bytes(), b"user work")
        self.assertTrue(other_partial.exists())
        self.assertEqual(self.restart().recovery_summary["removedRenderArtifacts"], 0)

    async def test_idle_leased_scratch_and_partial_are_cleaned(self):
        export = self.export()
        exports = self.folder / "exports"
        partial = exports / f"{export}.partial.mp4"
        partial.write_bytes(b"derived final")
        scratch = exports / "cutlist-render-abcdefgh"
        scratch.mkdir()
        (scratch / "render.lock").write_text("cutlist editor render lease v1\n")
        (scratch / "part-00000.mov").write_bytes(b"derived")
        self.assertEqual(self.restart().recovery_summary["removedRenderArtifacts"], 2)
        self.assertFalse(scratch.exists())
        self.assertFalse(partial.exists())
        self.assertEqual(self.restart().recovery_summary["removedRenderArtifacts"], 0)

    async def test_inherited_ffmpeg_lease_survives_hard_parent_death(self):
        export = self.export()
        exports = self.folder / "exports"
        partial = exports / f"{export}.partial.mp4"
        partial.write_bytes(b"still owned by an orphan render")
        scratch = exports / "cutlist-render-child123"
        scratch.mkdir()
        pidfile = self.data / "child.pid"
        script = r"""
import fcntl, sys
from pathlib import Path
from worker import editor_render
scratch, pidfile = Path(sys.argv[1]), Path(sys.argv[2])
original = editor_render.subprocess.Popen
with (scratch / 'render.lock').open('w') as lease:
    fcntl.flock(lease.fileno(), fcntl.LOCK_EX)
    lease.write('cutlist editor render lease v1\n')
    lease.flush()
    def launched(*args, **kwargs):
        child = original(*args, **kwargs)
        pidfile.write_text(str(child.pid))
        return child
    editor_render.subprocess.Popen = launched
    editor_render.run(['ffmpeg', '-v', 'error', '-nostdin', '-stats_period', '60', '-re', '-f', 'lavfi', '-i', 'color=black:s=64x64:r=30:d=20', '-f', 'null', '-'], duration=20, lease=lease.fileno())
"""
        parent = subprocess.Popen([sys.executable, "-c", script, str(scratch), str(pidfile)], cwd=ROOT if not (Path.cwd() / "worker").exists() else Path.cwd(), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        child = None
        try:
            for _ in range(100):
                if pidfile.exists():
                    break
                await asyncio.sleep(.025)
            self.assertTrue(pidfile.exists(), "real FFmpeg did not start")
            child = int(pidfile.read_text())
            await asyncio.sleep(.3)  # Let the initial FFmpeg progress flush first.
            parent.kill()
            parent.wait(timeout=3)
            await asyncio.sleep(.1)
            other = self.restart()
            self.assertTrue(scratch.exists(), "live child lease must protect scratch")
            self.assertTrue(partial.exists(), "live child lease must protect final staging")
            self.assertEqual(other.recovery_summary["removedRenderArtifacts"], 0)
            with self.store.connection() as db:
                record = json.loads(db.execute("SELECT data FROM editor_exports WHERE id=?", (export,)).fetchone()[0])
            self.assertTrue(record["recoveryPending"])
        finally:
            if parent.poll() is None:
                parent.kill()
                parent.wait(timeout=3)
            if child:
                try:
                    os.kill(child, signal.SIGKILL)
                except ProcessLookupError:
                    pass
        for _ in range(100):
            with (scratch / "render.lock").open("r+") as lease:
                try:
                    fcntl.flock(lease.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                    break
                except BlockingIOError:
                    await asyncio.sleep(.025)
        self.assertEqual(self.restart().recovery_summary["removedRenderArtifacts"], 2)
        self.assertFalse(scratch.exists())
        self.assertFalse(partial.exists())

    async def test_symlinks_are_not_traversed_or_removed(self):
        outside = self.data / "original.wav"
        outside.write_bytes(b"keep original")
        linked = self.folder / "assets" / uid()
        artifact = self.service.recovery.begin_upload(self.project, linked, "source.wav", None)
        linked.symlink_to(outside)
        self.assertEqual((await self.client.get(self.base + "/recovery")).json()["artifacts"], [])
        self.assertEqual((await self.client.delete(f"{self.base}/recovery/{artifact}")).status_code, 404)
        export = self.export()
        (self.folder / "exports" / f"{export}.partial.mp4").symlink_to(outside)
        scratch = self.folder / "exports" / "cutlist-render-safe1234"
        scratch.mkdir()
        (scratch / "part-00000.mov").symlink_to(outside)
        self.restart()
        self.assertEqual(outside.read_bytes(), b"keep original")
        self.assertTrue(linked.is_symlink())
        self.assertTrue(scratch.is_dir())
        # Parent symlink cannot authorize inventory of another directory.
        linked.unlink()
        (self.folder / "assets").rmdir()
        (self.folder / "assets").symlink_to(self.data, target_is_directory=True)
        self.assertEqual((await self.client.get(self.base + "/recovery")).json()["artifacts"], [])

    async def test_failed_transaction_keeps_recovery_intent_and_media(self):
        artifact, path = self.orphan(expected=len(recording()))
        original = self.service.put
        def fail(*args, **kwargs):
            if kwargs or len(args) >= 4:
                raise RuntimeError("simulated graph commit failure")
            return original(*args, **kwargs)
        with patch.object(self.service, "put", side_effect=fail):
            with self.assertRaises(Exception):
                await self.client.post(f"{self.base}/recovery/{artifact}/restore")
        self.assertTrue(path.exists())
        self.assertEqual(self.service.assets(self.project), {})
        self.assertIsNotNone(self.service.recovery.artifact(self.project, artifact))
        self.assertEqual(self.service.uploads, set())

    async def test_successful_and_rejected_uploads_do_not_leave_intents(self):
        response = await self.client.post(self.base + "/assets?name=normal.wav", content=recording())
        self.assertEqual(response.status_code, 201, response.text)
        response = await self.client.post(self.base + "/assets?name=bad.wav", content=b"bad")
        self.assertEqual(response.status_code, 422, response.text)
        with self.store.connection() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM editor_artifacts").fetchone()[0], 0)
        self.assertEqual((await self.client.get(self.base + "/recovery")).json()["artifacts"], [])

    async def test_render_lease_marker_unknown_and_legacy_trees_are_preserved(self):
        export = self.export()
        for name, marker in [("cutlist-render-legacy12", None), ("cutlist-render-badmark1", "not a Cutlist lease")]:
            scratch = self.folder / "exports" / name
            scratch.mkdir()
            (scratch / "part-00000.mov").write_bytes(b"preserve uncertain bytes")
            if marker:
                (scratch / "render.lock").write_text(marker)
        partial = self.folder / "exports" / f"{export}.partial.mp4"
        partial.write_bytes(b"uncertain staging")
        self.assertEqual(self.restart().recovery_summary["removedRenderArtifacts"], 0)
        self.assertTrue(partial.exists())
        self.assertEqual(self.restart().recovery_summary["removedRenderArtifacts"], 0)
        for name in ("cutlist-render-legacy12", "cutlist-render-badmark1"):
            self.assertEqual((self.folder / "exports" / name / "part-00000.mov").read_bytes(), b"preserve uncertain bytes")

    async def test_inventory_is_capped_and_remaining_files_stay_recoverable(self):
        for _ in range(205):
            (self.folder / "assets" / uid()).write_bytes(b"preserve")
        response = (await self.client.get(self.base + "/recovery")).json()
        self.assertEqual(len(response["artifacts"]), 200)
        self.assertTrue(response["truncated"])
        self.assertEqual(len(list((self.folder / "assets").iterdir())), 205)
        for item in response["artifacts"][:6]:
            self.assertEqual((await self.client.delete(f"{self.base}/recovery/{item['id']}")).status_code, 200)
        response = (await self.client.get(self.base + "/recovery")).json()
        self.assertEqual(len(response["artifacts"]), 199)
        self.assertFalse(response["truncated"])

    async def test_project_delete_cleans_artifact_records_only_after_owner_action(self):
        artifact, path = self.orphan()
        self.assertEqual((await self.client.delete(self.base)).status_code, 200)
        self.assertFalse(path.exists())
        with self.store.connection() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM editor_artifacts").fetchone()[0], 0)
