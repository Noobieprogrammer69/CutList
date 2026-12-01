"""Real FFmpeg and in-process owner-isolated editor integration tests."""
import asyncio
import io
import threading
import wave
import copy
import json
import os
import subprocess
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx
import numpy as np
from fastapi import FastAPI
from worker.editor_api import install, EditorService
from worker import editor_render
from worker.store import Store

ROOT = Path(__file__).resolve().parents[2]


def ffmpeg(args):
    subprocess.run(["ffmpeg", "-hide_banner", "-v", "error", "-nostdin", "-y", "-threads", "1", *args], check=True, capture_output=True)


def clip(asset, source=0, start=0, duration=30, **extra):
    return {"id": f"clip-{asset}-{source}-{start}", "assetId": asset, "startFrame": start, "sourceInFrame": source, "durationFrames": duration, "volume": 1, "transform": {"x": .5, "y": .5, "scale": 1}, "blocks": [], **extra}


def project(assets, clips):
    return {"id": "p", "schemaVersion": 1, "name": "Test", "revision": 0, "fps": 30, "width": 320, "height": 180, "background": "#101418", "assets": assets, "tracks": [{"id": "v", "name": "Video", "kind": "video", "locked": False, "hidden": False, "muted": False, "clips": clips}]}


class RenderTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.directory = Path(cls.temp.name)
        cls.source = cls.directory / "colors.mp4"
        ffmpeg(["-f", "lavfi", "-i", "color=red:s=320x180:r=30:d=1", "-f", "lavfi", "-i", "color=blue:s=320x180:r=30:d=1", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=2", "-filter_complex_threads", "1", "-filter_complex", "[0:v][1:v]concat=n=2:v=1:a=0[v]", "-map", "[v]", "-map", "2:a", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(cls.source)])
        cls.asset = {"id": "a", **editor_render.probe(cls.source, "Colors"), "path": str(cls.source)}

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def pixels(self, path, seconds):
        data = subprocess.check_output(["ffmpeg", "-v", "error", "-threads", "1", "-ss", str(seconds), "-i", str(path), "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])
        return np.frombuffer(data, dtype=np.uint8).reshape(180, 320, 3)

    def test_reordered_reused_sources_frame_accuracy_and_audio(self):
        graph = project([self.asset], [clip("a", 30, 0), clip("a", 0, 30), clip("a", 30, 60)])
        target = self.directory / "ordered.mp4"
        progress = []
        editor_render.render(graph, {"a": self.asset}, target, lambda p, m: progress.append(p))
        info = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(target)]))
        video = next(s for s in info["streams"] if s["codec_type"] == "video")
        self.assertEqual(int(video["nb_frames"]), 90)
        self.assertAlmostEqual(float(video["duration"]), 3, places=3)
        self.assertLess(abs(float(info["format"]["duration"]) - 3), 1 / 30 + .002)
        for second, channel in [(0.5, 2), (1.5, 0), (2.5, 2)]:
            pixel = self.pixels(target, second)[80, 80]
            self.assertGreater(pixel[channel], 220)
        audio = subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(target), "-f", "f32le", "-ac", "1", "-ar", "48000", "-"])
        self.assertGreater(float(np.std(np.frombuffer(audio, dtype="<f4"))), .02)
        self.assertEqual(progress[-1], 100)

    def test_text_position_caption_escape_and_zoom(self):
        asset = copy.deepcopy(self.asset)
        asset["captions"] = [{"startFrame": 0, "endFrame": 30, "text": r"A safe {caption} \pos(1,1)"}]
        scene = clip("a", duration=30, transform={"x": .5, "y": .5, "scale": .5}, blocks=[{"id": "zoom", "blockId": "punch-in", "version": 1, "parameters": {"scale": 1.15}}, {"id": "captions", "blockId": "caption-pop", "version": 1, "parameters": {"size": 18, "y": .8}}])
        graph = project([asset], [scene])
        graph["tracks"].append({"id": "t", "name": "Titles", "kind": "text", "hidden": False, "muted": False, "locked": False, "clips": [{"id": "title", "text": "CUTLIST", "textColor": "#FFFFFF", "textSize": 28, "startFrame": 0, "sourceInFrame": 0, "durationFrames": 30, "volume": 1, "blocks": [], "transform": {"x": .25, "y": .25, "scale": 1}}]})
        target = self.directory / "text.mp4"
        editor_render.render(graph, {"a": asset}, target)
        picture = self.pixels(target, .4)
        # Centered half-size video with 1.15 punch-in occupies ~184 x 104 px.
        self.assertGreater(picture[90, 75, 0], 220)
        self.assertLess(picture[90, 60, 0], 40)
        self.assertGreater(np.count_nonzero(np.all(picture[25:65, 15:145] > 190, axis=2)), 100)
        ass = editor_render.subtitles(graph, [(graph["tracks"][0], scene)], {"a": asset}, 0, 30)
        self.assertIn("\\t(0,120,\\fscx106\\fscy106)", ass)
        self.assertIn(r"\{{}caption}", ass)
        self.assertNotIn("\\pos(1,1)", ass)

    def test_music_mix_fade_and_muting(self):
        graph = project([self.asset], [clip("a", duration=30, volume=0)])
        music = {**self.asset, "id": "m", "kind": "audio"}
        graph["assets"].append(music)
        graph["tracks"].append({"id": "mtrack", "name": "Music", "kind": "audio", "hidden": False, "muted": False, "locked": False, "clips": [clip("m", duration=30, blocks=[{"id": "fade", "blockId": "audio-fade", "version": 1, "parameters": {"seconds": .3}}])]})
        target = self.directory / "music.mp4"
        editor_render.render(graph, {"a": self.asset, "m": music}, target)
        raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(target), "-f", "f32le", "-ac", "1", "-ar", "48000", "-"])
        samples = np.frombuffer(raw, dtype="<f4")
        self.assertLess(np.std(samples[1000:2500]), np.std(samples[18000:23000]) * .5)
        graph["tracks"][1]["muted"] = True
        editor_render.render(graph, {"a": self.asset, "m": music}, target)
        raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(target), "-f", "f32le", "-ac", "1", "-"])
        self.assertLess(np.max(np.abs(np.frombuffer(raw, dtype="<f4"))), .0001)

    def test_hidden_track_duration_and_gaps(self):
        graph = project([self.asset], [clip("a", duration=15)])
        graph["tracks"].append({"id": "hidden", "name": "Hidden", "kind": "video", "hidden": True, "muted": False, "locked": False, "clips": [clip("a", start=30, duration=60)]})
        target = self.directory / "owner's cuts: [draft]" / "hidden.mp4"
        editor_render.render(graph, {"a": self.asset}, target)
        info = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=nb_frames,duration", "-of", "json", str(target)]))
        self.assertEqual(int(info["streams"][0]["nb_frames"]), 90)
        self.assertLess(np.max(self.pixels(target, 2.5)), 40)

    def test_display_rotation_and_pixel_aspect_are_preserved(self):
        rotated = self.directory / "rotated.mp4"
        ffmpeg(["-display_rotation:v:0", "90", "-i", str(self.source), "-map", "0", "-c", "copy", str(rotated)])
        asset = {"id": "r", **editor_render.probe(rotated, "Phone"), "path": str(rotated)}
        self.assertEqual((asset["width"], asset["height"]), (180, 320))
        graph = project([asset], [clip("r")])
        target = self.directory / "portrait.mp4"
        editor_render.render(graph, {"r": asset}, target)
        image = self.pixels(target, .4)
        self.assertGreater(image[90, 160, 0], 220)
        self.assertLess(image[90, 80, 0], 40)
        anamorphic = self.directory / "anamorphic.mp4"
        ffmpeg(["-f", "lavfi", "-i", "color=red:s=160x180:r=30:d=1", "-vf", "setsar=2/1", "-c:v", "libx264", str(anamorphic)])
        meta = editor_render.probe(anamorphic, "Anamorphic")
        self.assertEqual((meta["width"], meta["height"]), (320, 180))

    def test_cancel_stops_owned_ffmpeg_promptly(self):
        stopped = threading.Event()
        def check():
            if stopped.is_set():
                raise RuntimeError("Cancelled in test")
        timer = threading.Timer(.15, stopped.set)
        timer.start()
        begin = time.monotonic()
        try:
            with self.assertRaisesRegex(RuntimeError, "Cancelled"):
                editor_render.run(["ffmpeg", "-v", "error", "-nostdin", "-re", "-f", "lavfi", "-i", "color=black:s=320x180:r=30:d=30", "-f", "null", "-"], duration=30, check=check)
        finally:
            timer.cancel()
        self.assertLess(time.monotonic() - begin, 3)

    def test_invalid_graphs_and_decode_errors(self):
        graph = project([self.asset], [clip("a", duration=31, source=30)])
        with self.assertRaisesRegex(ValueError, "beyond"):
            editor_render.validate(graph, {"a": self.asset})
        graph["tracks"][0]["clips"] = [clip("a", blocks=[{"id": "bad", "blockId": "execute-code", "version": 1, "parameters": {}}])]
        with self.assertRaisesRegex(ValueError, "Unknown"):
            editor_render.validate(graph, {"a": self.asset})
        graph["tracks"][0]["clips"] = [clip("a"), clip("a", start=10)]
        with self.assertRaisesRegex(ValueError, "overlap"):
            editor_render.validate(graph, {"a": self.asset})
        damaged = self.directory / "bad.mp4"
        damaged.write_bytes(b"not media")
        with self.assertRaisesRegex(ValueError, "cannot be decoded"):
            editor_render.probe(damaged, "bad.mp4")


class EditorApiTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.store = Store(self.temp.name)
        self.app = FastAPI()
        @self.app.middleware("http")
        async def owners(request, call_next):
            request.state.owner = request.headers.get("x-owner", "alice")
            return await call_next(request)
        self.service = install(self.app, self.store, Path(self.temp.name), ROOT)
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url="http://test")
        async def heartbeat():
            while True:
                await asyncio.sleep(.025)
        self.heartbeat = asyncio.create_task(heartbeat())
        response = await self.client.post("/api/editor/projects", json={"name": "New film"})
        self.assertEqual(response.status_code, 201, response.text)
        self.graph = response.json()
        self.base = f"/api/editor/projects/{self.graph['id']}"

    async def asyncTearDown(self):
        await self.client.aclose()
        self.service.shutdown()
        self.heartbeat.cancel()
        self.temp.cleanup()

    async def test_revision_isolation_durable_reopen_and_deletion(self):
        saved = await self.client.put(self.base, json=self.graph)
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(saved.json()["revision"], 1)
        conflict = await self.client.put(self.base, json=self.graph)
        self.assertEqual(conflict.status_code, 409)
        for verb in ("get", "delete"):
            response = await getattr(self.client, verb)(self.base, headers={"x-owner": "bob"})
            self.assertEqual(response.status_code, 404)
        response = await self.client.get("/api/editor/projects", headers={"x-owner": "bob"})
        self.assertEqual(response.json(), [])
        self.service.shutdown()
        other = EditorService(self.store, Path(self.temp.name), ROOT, 1024 ** 3)
        self.assertEqual(other.owned(self.graph["id"], "alice")["revision"], 1)
        other.shutdown()
        self.assertEqual((await self.client.delete(self.base)).status_code, 200)
        self.assertEqual((await self.client.get(self.base)).status_code, 404)

    async def test_sample_media_range_captions_and_security(self):
        response = await self.client.post(self.base + "/sample")
        self.assertEqual(response.status_code, 200, response.text)
        graph = response.json()
        asset = graph["assets"][0]
        self.assertTrue(asset["captions"])
        self.assertNotIn("path", asset)
        media = await self.client.get(asset["url"], headers={"Range": "bytes=0-99"})
        self.assertEqual(media.status_code, 206)
        self.assertEqual(len(media.content), 100)
        self.assertEqual(media.headers["content-type"], "video/mp4")
        self.assertEqual((await self.client.get(asset["url"], headers={"x-owner": "bob"})).status_code, 404)
        response = await self.client.post(self.base + f"/assets/{asset['id']}/captions", content=b"1\n00:00:00,000 --> 00:00:01,000\nA revised caption\n")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["assets"][0]["captions"][0]["text"], "A revised caption")
        graph = response.json()
        graph["assets"][0]["url"] = "/etc/passwd"
        saved = await self.client.put(self.base, json=graph)
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.json()["assets"][0]["url"], asset["url"])
        graph["assets"][0]["id"] = "../../secret"
        self.assertEqual((await self.client.put(self.base, json=graph)).status_code, 422)
        response = await self.client.delete(self.base + f"/assets/{asset['id']}")
        self.assertEqual(response.status_code, 200)
        self.assertTrue((ROOT / "public/sample/studio-notes.mp4").exists())

    async def test_streamed_import_malformed_upload_and_export_snapshot(self):
        data = (ROOT / "public/sample/studio-notes.mp4").read_bytes()
        response = await self.client.post(self.base + "/assets?name=../my.mp4", content=data, headers={"content-type": "video/mp4"})
        self.assertEqual(response.status_code, 201, response.text)
        graph = response.json()
        asset = graph["assets"][0]
        self.assertEqual(asset["name"], "my.mp4")
        graph["width"], graph["height"] = 320, 180
        graph["tracks"][0]["clips"] = [clip(asset["id"], duration=15)]
        saved = await self.client.put(self.base, json=graph)
        self.assertEqual(saved.status_code, 200, saved.text)
        graph = saved.json()
        response = await self.client.post(self.base + "/exports", json={"revision": graph["revision"]})
        self.assertEqual(response.status_code, 202, response.text)
        export = response.json()
        self.assertEqual((await self.client.get(self.base + f"/exports/{export['id']}", headers={"x-owner": "bob"})).status_code, 404)
        # Mutating the live project cannot modify the immutable render snapshot.
        graph["name"] = "Changed after export"
        self.assertEqual((await self.client.put(self.base, json=graph)).status_code, 200)
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            response = await self.client.get(self.base + f"/exports/{export['id']}")
            record = response.json()
            if record["status"] in {"error", "completed"}:
                break
            await asyncio.sleep(.05)
        self.assertEqual(record["status"], "completed", record)
        self.assertEqual(record["revision"], graph["revision"])
        download = await self.client.get(record["url"])
        self.assertEqual(download.status_code, 200)
        self.assertEqual(download.headers["content-type"], "video/mp4")
        response = await self.client.post(self.base + "/assets", content=b"bad media")
        self.assertEqual(response.status_code, 422)
        self.assertIn("cannot be decoded", response.text)
        await self.client.delete(self.base)
        self.assertFalse((self.service.directory / graph["id"]).exists())

    async def test_audio_image_import_and_summary(self):
        content = io.BytesIO()
        with wave.open(content, "wb") as sound:
            sound.setnchannels(1)
            sound.setsampwidth(2)
            sound.setframerate(16000)
            sound.writeframes((np.sin(np.arange(16000) * 2 * np.pi * 220 / 16000) * 3000).astype("<i2").tobytes())
        response = await self.client.post(self.base + "/assets?name=music.wav", content=content.getvalue(), headers={"content-type": "audio/wav"})
        self.assertEqual(response.status_code, 201, response.text)
        music = response.json()["assets"][0]
        self.assertEqual(music["kind"], "audio")
        self.assertNotIn("width", music)
        picture = Path(self.temp.name) / "image.png"
        ffmpeg(["-f", "lavfi", "-i", "color=green:s=160x90", "-frames:v", "1", str(picture)])
        response = await self.client.post(self.base + "/assets?name=overlay.png", content=picture.read_bytes(), headers={"content-type": "image/png"})
        self.assertEqual(response.status_code, 201, response.text)
        image = response.json()["assets"][1]
        self.assertEqual(image["kind"], "image")
        summaries = (await self.client.get("/api/editor/projects?summary=true")).json()
        self.assertEqual(summaries[0]["assetCount"], 2)
        self.assertNotIn("assets", summaries[0])

    async def test_malformed_graphs_return_useful_validation(self):
        for wrong in ({"id": []}, {"id": "not-imported"}, None):
            graph = copy.deepcopy(self.graph)
            graph["assets"] = [wrong]
            response = await self.client.put(self.base, json=graph)
            self.assertEqual(response.status_code, 422, response.text)
        response = await self.client.put(self.base, content=b'{"width":NaN}')
        self.assertEqual(response.status_code, 422)
        graph = copy.deepcopy(self.graph)
        graph["keyframes"] = [{"execute": "untrusted"}]
        response = await self.client.put(self.base, json=graph)
        self.assertEqual(response.status_code, 422)
        self.assertIn("Unsupported", response.text)
        # Asset metadata and graph revision are committed atomically.
        with patch.object(self.service, "put", side_effect=RuntimeError("interrupted save")):
            with self.assertRaises(RuntimeError):
                self.service.add_asset(self.graph["id"], "alice", {"kind": "audio", "name": "Unused", "durationFrames": 30, "hasAudio": True, "captions": [], "path": "/not-a-client-path"})
        self.assertEqual(self.service.assets(self.graph["id"]), {})

    async def test_queue_capacity_cancel_and_delete_guard(self):
        graph = (await self.client.post(self.base + "/sample")).json()
        graph["tracks"][0]["clips"] = [clip(graph["assets"][0]["id"])]
        graph = (await self.client.put(self.base, json=graph)).json()
        records = []
        with patch.object(self.service.executor, "submit"):
            for index in range(3):
                record = await self.client.post(self.base + "/exports", json={"revision": graph["revision"]})
                self.assertEqual(record.status_code, 202, record.text)
                records.append(record.json())
                graph["name"] = f"Version {index}"
                graph = (await self.client.put(self.base, json=graph)).json()
            full = await self.client.post(self.base + "/exports", json={"revision": graph["revision"]})
            self.assertEqual(full.status_code, 429)
            self.assertEqual((await self.client.delete(self.base)).status_code, 409)
            for record in records:
                cancelled = await self.client.post(self.base + f"/exports/{record['id']}/cancel")
                self.assertEqual(cancelled.status_code, 200, cancelled.text)
                self.assertEqual(cancelled.json()["status"], "cancelled")
            self.assertEqual((await self.client.delete(self.base)).status_code, 200)

    async def test_interrupted_render_recovery_and_bounded_queue(self):
        response = await self.client.post(self.base + "/sample")
        graph = response.json()
        graph["tracks"][0]["clips"] = [clip(graph["assets"][0]["id"])]
        response = await self.client.put(self.base, json=graph)
        graph = response.json()
        with patch.object(self.service.executor, "submit") as submit:
            response = await self.client.post(self.base + "/exports", json={"revision": graph["revision"]})
            self.assertEqual(response.status_code, 202, response.text)
            first = response.json()
            duplicate = await self.client.post(self.base + "/exports", json={"revision": graph["revision"]})
            self.assertEqual(duplicate.json()["id"], first["id"])
            self.assertEqual(submit.call_count, 1)
        unauthorized = await self.client.post(self.base + f"/exports/{first['id']}/cancel", headers={"x-owner": "bob"})
        self.assertEqual(unauthorized.status_code, 404)
        second = EditorService(self.store, Path(self.temp.name), ROOT, 1024 ** 3)
        self.assertEqual(second.export(first["id"])["status"], "error")
        self.assertIn("restart", second.export(first["id"])["message"])
        second.shutdown()
