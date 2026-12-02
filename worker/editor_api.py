"""Durable local editor projects, separate from expiring discovery jobs.

All routes authorize against the cookie-workspace owner established by main.py.
The public model contains asset IDs and protected URLs, never disk paths.
"""
import copy
import errno
import json
import math
import os
import re
import shutil
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor, wait
from pathlib import Path

from fastapi import Body, HTTPException, Request
from fastapi.responses import FileResponse
from starlette.concurrency import run_in_threadpool

from worker.captions import parse_captions
from worker import editor_render
from worker.editor_recovery import Recovery, safe_name
from worker.discovery_editor_snapshot import SnapshotStore

IDENTIFIER = re.compile(r"[a-f0-9]{32}\Z")
MAX_JSON = 12 * 1024 * 1024


def identifier():
    return uuid.uuid4().hex


class EditorService:
    def __init__(self, store, data, root, maximum, executor=None):
        self.store, self.directory, self.root, self.maximum = store, (Path(data) / "editor").resolve(), Path(root).resolve(), maximum
        self.directory.mkdir(parents=True, exist_ok=True)
        self.owns_executor = executor is None
        self.executor = executor or ThreadPoolExecutor(max_workers=1, thread_name_prefix="cutlist-editor-export")
        self.lock = threading.RLock()
        self.uploads = set()
        self.decode_slot = threading.Semaphore(1)
        self.futures = {}
        self.stopping = threading.Event()
        self.discovery_condition = threading.Condition()
        self.discovery_imports = 0
        self.discovery_executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix='cutlist-discovery-import')
        self.discovery_slots = threading.BoundedSemaphore(2)
        self.cancelled = {}
        with store.connection() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS editor_projects (id TEXT PRIMARY KEY, owner TEXT NOT NULL, updated REAL NOT NULL, data TEXT NOT NULL);
                CREATE INDEX IF NOT EXISTS editor_project_owner ON editor_projects(owner, updated);
                CREATE TABLE IF NOT EXISTS editor_assets (id TEXT PRIMARY KEY, project TEXT NOT NULL, data TEXT NOT NULL);
                CREATE INDEX IF NOT EXISTS editor_asset_project ON editor_assets(project);
                CREATE TABLE IF NOT EXISTS editor_exports (id TEXT PRIMARY KEY, project TEXT NOT NULL, updated REAL NOT NULL, data TEXT NOT NULL);
            """)
        self.discovery_snapshots = SnapshotStore(store)
        self.recovery = Recovery(store, self.directory)
        self.recovery_summary = self.recovery.startup()

    def inspect(self, path, name):
        with self.decode_slot:
            return editor_render.probe(path, name)

    def shutdown(self):
        # An editor-owned import may still be copying or probing a recording.
        # Let it observe shutdown and clean its journal before returning.
        with self.discovery_condition:
            self.stopping.set()
            self.discovery_condition.wait_for(lambda: self.discovery_imports == 0)
        self.discovery_executor.shutdown(wait=True, cancel_futures=True)
        with self.lock:
            for export_id, future in self.futures.items():
                if future.cancel():
                    record = self.export(export_id)
                    if record and record["status"] in {"queued", "running"}:
                        self.export_update(export_id, status="cancelled", message="Export cancelled because the worker stopped. Export again to retry.")
        if self.owns_executor:
            self.executor.shutdown(wait=True, cancel_futures=True)
        else:
            wait(list(self.futures.values()), timeout=5)

    def check_export(self, export_id):
        if self.stopping.is_set() or self.cancelled[export_id].is_set():
            raise RuntimeError("Export cancelled. Your saved project and original media are unchanged.")
        if shutil.disk_usage(self.directory).free < 64 * 1024 ** 2:
            raise RuntimeError("The render disk is almost full. Free disk space and export again; the original recording and saved edits are intact.")

    def owned(self, project, owner):
        if not owner or not IDENTIFIER.fullmatch(project):
            raise HTTPException(404, "Editor project not found in this workspace.")
        with self.store.connection() as db:
            row = db.execute("SELECT data FROM editor_projects WHERE id=? AND owner=?", (project, owner)).fetchone()
        if not row:
            raise HTTPException(404, "Editor project not found in this workspace.")
        return json.loads(row["data"])

    def assets(self, project):
        with self.store.connection() as db:
            return {row["id"]: json.loads(row["data"]) for row in db.execute("SELECT id,data FROM editor_assets WHERE project=?", (project,)).fetchall()}

    @staticmethod
    def public_asset(project, asset):
        return {**{k: v for k, v in asset.items() if k != "path"}, "url": f"/api/editor/projects/{project}/assets/{asset['id']}/media"}

    def put(self, project, owner, expected=None, connection=None):
        if connection is None:
            with self.store.connection() as db:
                return self.put(project, owner, expected, db)
        db = connection
        now = time.time()
        old = db.execute("SELECT owner,data FROM editor_projects WHERE id=?", (project["id"],)).fetchone()
        if old:
            if old["owner"] != owner:
                raise HTTPException(404, "Editor project not found.")
            previous = json.loads(old["data"])
            if expected is not None and previous["revision"] != expected:
                raise HTTPException(409, "This project changed in another tab. Reload the saved project before editing.")
            project["revision"] = previous["revision"] + 1
        else:
            project["revision"] = 0
        project["updatedAt"] = now
        db.execute("INSERT INTO editor_projects VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET updated=excluded.updated,data=excluded.data", (project["id"], owner, now, json.dumps(project)))
        return project

    def add_asset(self, project_id, owner, asset, artifact=None, snapshot=None):
        with self.lock:
            project = self.owned(project_id, owner)
            if len(project["assets"]) >= 128:
                raise HTTPException(422, "Use at most 128 assets per project in this milestone.")
            asset["id"] = identifier()
            project["assets"].append(self.public_asset(project_id, asset))
            with self.store.connection() as db:
                db.execute("INSERT INTO editor_assets VALUES (?,?,?)", (asset["id"], project_id, json.dumps(asset)))
                # The asset INSERT acquires the SQLite write lock before the
                # per-project quota read, even across multiple worker processes.
                if snapshot is not None:
                    self.discovery_snapshots.insert(db, project_id, owner, asset["id"], *snapshot)
                self.recovery.finish(artifact, db)
                return self.put(project, owner, project["revision"], db)

    def save(self, project_id, owner, incoming):
        with self.lock:
            old = self.owned(project_id, owner)
            unknown = set(incoming) - {"schemaVersion", "id", "name", "revision", "fps", "width", "height", "background", "assets", "tracks", "createdAt", "updatedAt"}
            if unknown:
                raise HTTPException(422, "Unsupported project fields: " + ", ".join(sorted(unknown)))
            if incoming.get("id") != project_id or type(incoming.get("revision")) is not int:
                raise HTTPException(422, "The project ID and saved revision are required.")
            known = self.assets(project_id)
            if not isinstance(incoming.get("assets"), list) or any(not isinstance(a, dict) or not isinstance(a.get("id"), str) or a["id"] not in known for a in incoming["assets"]):
                raise HTTPException(422, "Import media into this project before using it.")
            # Server-owned source metadata cannot be replaced by URLs or another tenant's paths.
            try:
                project = {k: copy.deepcopy(incoming.get(k)) for k in ("schemaVersion", "id", "name", "fps", "width", "height", "background", "tracks")}
                project["assets"] = [self.public_asset(project_id, a) for a in known.values()]
                project["createdAt"] = old["createdAt"]
                editor_render.validate(project, known)
                # The declarative format is being developed in isolation. Until
                # preview and removal are implemented, do not persist a graph
                # that the editor would display as an ordinary hard cut.
                if any(track.get("transitions") for track in project["tracks"]):
                    raise ValueError("Visual dissolves are not available in the editor yet. Remove them before saving.")
            except (ValueError, TypeError, KeyError, RecursionError) as error:
                raise HTTPException(422, str(error) or "Invalid editor project.") from None
            return self.put(project, owner, incoming["revision"])

    def export(self, export_id):
        with self.store.connection() as db:
            row = db.execute("SELECT data FROM editor_exports WHERE id=?", (export_id,)).fetchone()
        return json.loads(row["data"]) if row else None

    def export_update(self, export_id, **changes):
        with self.lock, self.store.connection() as db:
            record = self.export(export_id)
            record.update(changes)
            db.execute("UPDATE editor_exports SET updated=?,data=? WHERE id=?", (time.time(), json.dumps(record), export_id))
            return record

    def run_export(self, export_id, project, assets):
        try:
            self.export_update(export_id, status="running", progress=1, message="Rendering from original media")
            target = self.directory / project["id"] / "exports" / f"{export_id}.mp4"
            editor_render.render(project, assets, target, lambda p, m: self.export_update(export_id, progress=p, message=m), lambda: self.check_export(export_id))
            self.export_update(export_id, status="completed", progress=100, message="Export ready", url=f"/api/editor/projects/{project['id']}/exports/{export_id}/download")
        except Exception as error:
            cancelled = self.stopping.is_set() or self.cancelled.get(export_id, threading.Event()).is_set()
            self.export_update(export_id, status="cancelled" if cancelled else "error", message=str(error)[:1800])


def install(app, store, data, root, maximum=None, executor=None):
    """Install once; call returned service.shutdown() during worker shutdown."""
    maximum = maximum or int(float(os.environ.get("CUTLIST_MAX_UPLOAD_GB", "64")) * 1024 ** 3)
    service = EditorService(store, data, root, maximum, executor)
    app.state.editor = service

    async def read_json(request):
        content = bytearray()
        async for chunk in request.stream():
            content.extend(chunk)
            if len(content) > MAX_JSON:
                raise HTTPException(413, "This project is too large. Use fewer than 12 MB of project metadata.")
        try:
            value = json.loads(content, parse_constant=lambda value: (_ for _ in ()).throw(ValueError("Non-finite JSON numbers are not supported.")))
        except (ValueError, UnicodeError, RecursionError):
            raise HTTPException(422, "Send valid project JSON.") from None
        if not isinstance(value, dict):
            raise HTTPException(422, "Project JSON must be an object.")
        return value

    @app.get("/api/editor/projects")
    def projects(request: Request, summary: bool = False):
        with store.connection() as db:
            if summary:
                return [dict(row) for row in db.execute("SELECT id,json_extract(data,'$.name') AS name,json_extract(data,'$.revision') AS revision,updated AS updatedAt,json_array_length(data,'$.assets') AS assetCount FROM editor_projects WHERE owner=? ORDER BY updated DESC", (request.state.owner,)).fetchall()]
            return [json.loads(row["data"]) for row in db.execute("SELECT data FROM editor_projects WHERE owner=? ORDER BY updated DESC", (request.state.owner,)).fetchall()]

    @app.post("/api/editor/projects", status_code=201)
    async def create(request: Request):
        incoming = await read_json(request)
        name = incoming.get("name", "Untitled project")
        if not isinstance(name, str) or not 1 <= len(name.strip()) <= 200:
            raise HTTPException(422, "Give your project a name of 1–200 characters.")
        if not request.state.owner:
            raise HTTPException(401, "Unlock this workspace first.")
        with store.connection() as db:
            if db.execute("SELECT count(*) FROM editor_projects WHERE owner=?", (request.state.owner,)).fetchone()[0] >= 200:
                raise HTTPException(422, "This local workspace supports up to 200 editor projects. Delete an unused project first.")
        now = time.time()
        project = {"schemaVersion": 1, "id": identifier(), "name": name.strip(), "revision": 0, "fps": 30, "width": 1280, "height": 720, "background": "#101418", "assets": [], "tracks": [{"id": identifier(), "name": "Video", "kind": "video", "locked": False, "hidden": False, "muted": False, "clips": []}, {"id": identifier(), "name": "Music", "kind": "audio", "locked": False, "hidden": False, "muted": False, "clips": []}, {"id": identifier(), "name": "Titles", "kind": "text", "locked": False, "hidden": False, "muted": False, "clips": []}], "createdAt": now}
        return service.put(project, request.state.owner)

    def require_idle(project_id):
        with store.connection() as db:
            if db.execute("SELECT 1 FROM editor_exports WHERE project=? AND json_extract(data,'$.status') IN ('queued','running')", (project_id,)).fetchone():
                raise HTTPException(409, "Wait for this project's active export to finish before deleting its media.")

    @app.delete("/api/editor/projects/{project_id}")
    def delete_project(project_id: str, request: Request):
        with service.lock:
            service.owned(project_id, request.state.owner)
            require_idle(project_id)
            if project_id in service.uploads:
                raise HTTPException(409, "Wait for the active asset upload before deleting this project.")
            with store.connection() as db:
                service.discovery_snapshots.remove_project(db, project_id)
                db.execute("DELETE FROM editor_exports WHERE project=?", (project_id,))
                db.execute("DELETE FROM editor_artifacts WHERE project=?", (project_id,))
                db.execute("DELETE FROM editor_assets WHERE project=?", (project_id,))
                db.execute("DELETE FROM editor_projects WHERE id=?", (project_id,))
            shutil.rmtree(service.directory / project_id, ignore_errors=True)
            return {"deleted": True}

    @app.delete("/api/editor/projects/{project_id}/assets/{asset_id}")
    def delete_asset(project_id: str, asset_id: str, request: Request):
        with service.lock:
            project = service.owned(project_id, request.state.owner)
            require_idle(project_id)
            asset = service.assets(project_id).get(asset_id)
            if not asset:
                raise HTTPException(404, "Asset not found in this project.")
            if any(c.get("assetId") == asset_id for t in project["tracks"] for c in t["clips"]):
                raise HTTPException(409, "Remove this asset's timeline clips before deleting its original media.")
            project["assets"] = [a for a in project["assets"] if a["id"] != asset_id]
            with store.connection() as db:
                service.discovery_snapshots.remove_asset(db, project_id, asset_id)
                db.execute("DELETE FROM editor_assets WHERE id=?", (asset_id,))
                result = service.put(project, request.state.owner, project["revision"], db)
            path = Path(asset["path"])
            if path.is_relative_to(service.directory / project_id / "assets"):
                path.unlink(missing_ok=True)
            return result

    @app.get("/api/editor/projects/{project_id}")
    def get(project_id: str, request: Request):
        return service.owned(project_id, request.state.owner)

    @app.put("/api/editor/projects/{project_id}")
    async def save(project_id: str, request: Request):
        incoming = await read_json(request)
        return await run_in_threadpool(service.save, project_id, request.state.owner, incoming)

    @app.post("/api/editor/projects/{project_id}/sample")
    def sample(project_id: str, request: Request):
        service.owned(project_id, request.state.owner)
        source = service.root / "public" / "sample" / "studio-notes.mp4"
        captions = source.with_suffix(".vtt")
        if not source.exists():
            raise HTTPException(422, "Sample media is missing. Run scripts/make_sample.py first.")
        try:
            asset = service.inspect(source, "Studio notes · sample recording")
            asset["path"] = str(source)
            asset["captions"] = [{"startFrame": round(c.start * 30), "endFrame": min(asset["durationFrames"], round(c.end * 30)), "text": c.text} for c in parse_captions(captions.read_text()) if round(c.start * 30) < asset["durationFrames"]] if captions.exists() else []
            return service.add_asset(project_id, request.state.owner, asset)
        except ValueError as error:
            raise HTTPException(422, str(error)) from None

    @app.post("/api/editor/projects/{project_id}/assets", status_code=201)
    async def upload(project_id: str, request: Request, name: str = "recording.mp4"):
        service.owned(project_id, request.state.owner)
        owner = request.state.owner
        with service.lock:
            if project_id in service.uploads:
                raise HTTPException(409, "Another asset is uploading into this project. Wait for it to finish.")
            if len(service.uploads) >= 2:
                raise HTTPException(429, "Two media imports are already active. Wait for one to finish.")
            service.uploads.add(project_id)
        directory = service.directory / project_id / "assets"
        destination = directory / identifier()
        artifact = None
        try:
            directory.mkdir(parents=True, exist_ok=True)
            if request.headers.get("content-type", "").split(";", 1)[0] == "application/json":
                incoming = await read_json(request)
                upload_id = incoming.get("uploadId")
                if not isinstance(upload_id, str) or not IDENTIFIER.fullmatch(upload_id):
                    raise HTTPException(422, "A completed uploadId is required.")
                old = store.upload(upload_id)
                if not old or old["owner"] != owner or old["expires"] <= time.time() or old["offset"] != old["size"]:
                    raise HTTPException(404, "Upload not found, incomplete, or expired. Select the file again.")
                if old["size"] > maximum:
                    raise HTTPException(413, "This upload exceeds the current editor upload limit.")
                name = old["name"]
                artifact = service.recovery.begin_upload(project_id, destination, name, old["size"])
                try:
                    os.link(old["path"], destination)
                except OSError:
                    await run_in_threadpool(shutil.copyfile, old["path"], destination)
            else:
                length = request.headers.get("content-length")
                if length and (not length.isdigit() or int(length) > maximum):
                    raise HTTPException(413, "This file exceeds the configured upload limit.")
                artifact = service.recovery.begin_upload(project_id, destination, name, int(length) if length else None)
                received, checked = 0, 0
                with destination.open("wb") as output:
                    async for chunk in request.stream():
                        received += len(chunk)
                        if received > maximum:
                            raise HTTPException(413, "This file exceeds the configured upload limit.")
                        if received - checked >= 64 * 1024 ** 2 or not checked:
                            checked = received
                            if shutil.disk_usage(directory).free < len(chunk) + 128 * 1024 ** 2:
                                raise HTTPException(507, "Not enough free disk space. Free space or choose a smaller recording.")
                        output.write(chunk)
                    output.flush()
                    os.fsync(output.fileno())
                if not received:
                    raise HTTPException(422, "This recording is empty.")
            asset = await run_in_threadpool(service.inspect, destination, safe_name(name))
            asset["path"] = str(destination)
            return service.add_asset(project_id, owner, asset, artifact)
        except ValueError as error:
            destination.unlink(missing_ok=True)
            raise HTTPException(422, str(error)) from None
        except OSError as error:
            destination.unlink(missing_ok=True)
            if error.errno == errno.ENOSPC:
                raise HTTPException(507, "The media disk is full. Free disk space and import the recording again.") from None
            raise HTTPException(422, "The recording could not be saved. Check that the media folder is writable and select the file again.") from None
        except BaseException:
            destination.unlink(missing_ok=True)
            raise
        finally:
            with service.lock:
                service.uploads.discard(project_id)
                if artifact:
                    service.recovery.forget(artifact)

    def recovery_artifact(project_id, artifact_id, owner):
        service.owned(project_id, owner)
        if project_id in service.uploads:
            raise HTTPException(409, "Wait for this project's active import before recovering or discarding interrupted files.")
        artifact = service.recovery.artifact(project_id, artifact_id)
        if not artifact:
            raise HTTPException(404, "Interrupted import not found in this project.")
        return artifact

    @app.get("/api/editor/projects/{project_id}/recovery")
    def recovery_inventory(project_id: str, request: Request):
        with service.lock:
            service.owned(project_id, request.state.owner)
            if project_id in service.uploads:
                raise HTTPException(409, "Wait for the active import before checking interrupted files.")
            return service.recovery.inventory(project_id)

    @app.get("/api/editor/projects/{project_id}/recovery/{artifact_id}/download")
    def recovery_download(project_id: str, artifact_id: str, request: Request):
        with service.lock:
            record, path = recovery_artifact(project_id, artifact_id, request.state.owner)
            return FileResponse(path, media_type="application/octet-stream", filename=safe_name(record["name"]) + ".recovered")

    @app.delete("/api/editor/projects/{project_id}/recovery/{artifact_id}")
    def recovery_discard(project_id: str, artifact_id: str, request: Request):
        with service.lock:
            record, path = recovery_artifact(project_id, artifact_id, request.state.owner)
            try:
                path.unlink()
            except OSError:
                raise HTTPException(422, "This interrupted file could not be discarded. Check that its folder is writable.") from None
            service.recovery.forget(artifact_id)
            return {"discarded": True}

    @app.post("/api/editor/projects/{project_id}/recovery/{artifact_id}/restore")
    async def recovery_restore(project_id: str, artifact_id: str, request: Request):
        with service.lock:
            record, path = recovery_artifact(project_id, artifact_id, request.state.owner)
            size = path.stat().st_size
            if record["expected"] is not None and size != record["expected"]:
                raise HTTPException(409, "The transfer is incomplete. Download a backup if needed, then import the original recording again.")
            if not 0 < size <= maximum:
                raise HTTPException(413, "This interrupted file is empty or exceeds the current upload limit. Import the original recording again.")
            if len(service.uploads) >= 2:
                raise HTTPException(429, "Two media imports are already active. Wait for one to finish.")
            service.uploads.add(project_id)
        try:
            asset = await run_in_threadpool(service.inspect, path, safe_name(record["name"]))
            asset["path"] = str(path)
            return service.add_asset(project_id, request.state.owner, asset, artifact_id)
        except ValueError as error:
            raise HTTPException(422, str(error)) from None
        finally:
            with service.lock:
                service.uploads.discard(project_id)

    @app.post("/api/editor/projects/{project_id}/assets/{asset_id}/captions")
    async def captions(project_id: str, asset_id: str, request: Request):
        project = service.owned(project_id, request.state.owner)
        assets = service.assets(project_id)
        asset = assets.get(asset_id)
        if not asset or asset["kind"] != "video":
            raise HTTPException(404, "Video asset not found in this project.")
        content = bytearray()
        async for chunk in request.stream():
            content.extend(chunk)
            if len(content) > 5 * 1024 ** 2:
                raise HTTPException(413, "Caption files must be smaller than 5 MB.")
        try:
            cues = parse_captions(content.decode("utf-8-sig"))
            if any(len(c.text) > 10000 for c in cues):
                raise ValueError("Each caption cue must contain at most 10,000 characters.")
            asset["captions"] = [{"startFrame": round(c.start * 30), "endFrame": min(asset["durationFrames"], round(c.end * 30)), "text": c.text} for c in cues if round(c.start * 30) < asset["durationFrames"] and round(c.end * 30) > round(c.start * 30)]
            if not asset["captions"]:
                raise ValueError("No caption cues fall within the source recording at frame precision. Check the caption timings.")
            with service.lock:
                project = service.owned(project_id, request.state.owner)
                assets = service.assets(project_id)
                if asset_id not in assets:
                    raise HTTPException(404, "This source was removed while captions were uploading.")
                project["assets"] = [service.public_asset(project_id, asset if a["id"] == asset_id else a) for a in assets.values()]
                with store.connection() as db:
                    db.execute("UPDATE editor_assets SET data=? WHERE id=?", (json.dumps(asset), asset_id))
                    return service.put(project, request.state.owner, project["revision"], db)
        except (ValueError, UnicodeError) as error:
            raise HTTPException(422, str(error)) from None

    @app.get("/api/editor/projects/{project_id}/assets/{asset_id}/media")
    def media(project_id: str, asset_id: str, request: Request):
        service.owned(project_id, request.state.owner)
        asset = service.assets(project_id).get(asset_id)
        if not asset or not Path(asset["path"]).is_file():
            raise HTTPException(404, "Source media is missing. Relink it by importing the recording again.")
        return FileResponse(asset["path"], media_type=asset.get("mimeType", "application/octet-stream"), headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})

    @app.post("/api/editor/projects/{project_id}/exports", status_code=202)
    async def start_export(project_id: str, request: Request):
        incoming = await read_json(request)
        with service.lock:
            project = service.owned(project_id, request.state.owner)
            if type(incoming.get("revision")) is not int or incoming["revision"] != project["revision"]:
                raise HTTPException(409, "Save the latest project revision before exporting.")
            assets = service.assets(project_id)
            try:
                editor_render.validate(project, assets)
            except ValueError as error:
                raise HTTPException(422, str(error)) from None
            if not any(t["clips"] for t in project["tracks"] if not t["hidden"]):
                raise HTTPException(422, "Add clips to the timeline before exporting.")
            with store.connection() as db:
                active = db.execute("SELECT data FROM editor_exports WHERE json_extract(data,'$.status') IN ('queued','running')").fetchall()
                for row in active:
                    old = json.loads(row["data"])
                    if old["project"] == project_id and old["revision"] == project["revision"]:
                        return old
                if len(active) >= 3:
                    raise HTTPException(429, "The local render queue is full. Wait for an export to finish.")
                record = {"id": identifier(), "project": project_id, "revision": project["revision"], "status": "queued", "progress": 0, "message": "Waiting for local renderer", "createdAt": time.time()}
                db.execute("INSERT INTO editor_exports VALUES (?,?,?,?)", (record["id"], project_id, time.time(), json.dumps(record)))
            service.cancelled[record["id"]] = threading.Event()
            service.futures[record["id"]] = service.executor.submit(service.run_export, record["id"], copy.deepcopy(project), copy.deepcopy(assets))
            return record

    def owned_export(project_id, export_id, owner):
        service.owned(project_id, owner)
        record = service.export(export_id) if IDENTIFIER.fullmatch(export_id) else None
        if not record or record["project"] != project_id:
            raise HTTPException(404, "Export not found in this project.")
        return record

    @app.post("/api/editor/projects/{project_id}/exports/{export_id}/cancel")
    def cancel_export(project_id: str, export_id: str, request: Request):
        with service.lock:
            record = owned_export(project_id, export_id, request.state.owner)
            if record["status"] not in {"queued", "running"}:
                return record
            service.cancelled.setdefault(export_id, threading.Event()).set()
            future = service.futures.get(export_id)
            if future and future.cancel():
                return service.export_update(export_id, status="cancelled", message="Export cancelled. Your project is unchanged.")
            return service.export_update(export_id, message="Cancelling local render…")

    @app.get("/api/editor/projects/{project_id}/exports/{export_id}")
    def export_status(project_id: str, export_id: str, request: Request):
        return owned_export(project_id, export_id, request.state.owner)

    @app.get("/api/editor/projects/{project_id}/exports/{export_id}/download")
    def download(project_id: str, export_id: str, request: Request):
        record = owned_export(project_id, export_id, request.state.owner)
        target = service.directory / project_id / "exports" / f"{export_id}.mp4"
        if record["status"] != "completed" or not target.is_file():
            raise HTTPException(409, "The export is not ready. Check its status or export again after an interrupted render.")
        return FileResponse(target, media_type="video/mp4", filename="cutlist-edit.mp4")

    return service
