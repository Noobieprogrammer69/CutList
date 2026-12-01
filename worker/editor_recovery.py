"""Conservative recovery of editor-owned crash artifacts.

Only derived render scratch is automatically removed. Unregistered media stays
in place until its owner explicitly restores, downloads, or discards it. Paths
come from server-generated IDs and are never accepted from an API client.
"""
import json
import fcntl
import os
import re
import stat
import time
import uuid
from pathlib import Path

ID = re.compile(r"[a-f0-9]{32}\Z")
SCRATCH = re.compile(r"cutlist-render-[a-z0-9_]{8}\Z")
PART = re.compile(r"(?:part-[0-9]{5}\.mov|captions-[0-9]+\.ass|parts\.txt)\Z")
SCAN_LIMIT = 10000
PAGE_LIMIT = 200
LEASE_MARKER = b"cutlist editor render lease v1\n"


def safe_name(value):
    return str(value).replace("\\", "/").split("/")[-1].replace("\x00", "")[:255] or "Recovered recording"


class Recovery:
    def __init__(self, store, directory):
        self.store, self.directory = store, Path(directory)
        with store.connection() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS editor_artifacts (
                    id TEXT PRIMARY KEY, project TEXT NOT NULL, path TEXT NOT NULL,
                    name TEXT NOT NULL, expected INTEGER, created REAL NOT NULL,
                    kind TEXT NOT NULL, UNIQUE(project,path));
                CREATE INDEX IF NOT EXISTS editor_artifact_project ON editor_artifacts(project);
            """)

    def safe_path(self, project, relative, *, directory=False):
        """Check every component without following links, including directories."""
        if not ID.fullmatch(project):
            return None
        parts = Path(relative).parts
        if not parts or parts[0] != project or any(p in {".", ".."} for p in parts):
            return None
        current = self.directory
        try:
            for index, part in enumerate(parts):
                current /= part
                mode = current.lstat().st_mode
                if stat.S_ISLNK(mode) or (index < len(parts) - 1 and not stat.S_ISDIR(mode)):
                    return None
            if not (stat.S_ISDIR(mode) if directory else stat.S_ISREG(mode)):
                return None
        except (FileNotFoundError, NotADirectoryError, PermissionError):
            return None
        return current

    def begin_upload(self, project, path, name, expected=None):
        artifact = uuid.uuid4().hex
        relative = str(Path(path).relative_to(self.directory))
        with self.store.connection() as db:
            db.execute("INSERT INTO editor_artifacts VALUES (?,?,?,?,?,?,?)",
                       (artifact, project, relative, safe_name(name), expected, time.time(), "interrupted-upload"))
        return artifact

    @staticmethod
    def finish(artifact, db):
        if artifact:
            db.execute("DELETE FROM editor_artifacts WHERE id=?", (artifact,))

    def forget(self, artifact):
        with self.store.connection() as db:
            self.finish(artifact, db)

    def _referenced(self, project):
        with self.store.connection() as db:
            return {str(Path(json.loads(row["data"])["path"])) for row in db.execute("SELECT data FROM editor_assets WHERE project=?", (project,))}

    def _scratch_files(self, project, path):
        """An unknown entry preserves the entire tree, never recursive blind rmtree."""
        relative = str(path.relative_to(self.directory))
        if not self.safe_path(project, relative, directory=True):
            return None
        files, dirs, count = [], [], 0
        try:
            with os.scandir(path) as entries:
                for item in entries:
                    count += 1
                    if count > SCAN_LIMIT or item.is_symlink():
                        return None
                    entry = Path(item.path)
                    if item.name == "fonts" and item.is_dir(follow_symlinks=False):
                        dirs.append(entry)
                        with os.scandir(entry) as fonts:
                            for font in fonts:
                                count += 1
                                if count > SCAN_LIMIT or font.is_symlink() or not font.is_file(follow_symlinks=False) or not font.name.endswith(".ttf"):
                                    return None
                                files.append(Path(font.path))
                    elif (PART.fullmatch(item.name) or item.name == "render.lock") and item.is_file(follow_symlinks=False):
                        files.append(entry)
                    else:
                        return None
        except OSError:
            return None
        return files, dirs

    def startup(self):
        """Run before serving requests, in the documented single-worker process."""
        interrupted = {}
        with self.store.connection() as db:
            rows = db.execute("SELECT id,project,data FROM editor_exports WHERE json_extract(data,'$.status') IN ('queued','running') OR json_extract(data,'$.recoveryPending')=1")
            for row in rows:
                record = json.loads(row["data"])
                project, export = row["project"], row["id"]
                if ID.fullmatch(project) and ID.fullmatch(export):
                    interrupted.setdefault(project, set()).add(export)
                record.update(status="error", recoveryPending=True, message="Rendering was interrupted by a worker restart. Your saved project is intact; export again to retry.")
                db.execute("UPDATE editor_exports SET data=?,updated=? WHERE id=?", (json.dumps(record), time.time(), row["id"]))
        removed, preserved = 0, 0
        for project, exports in interrupted.items():
            # A missing project record is not authority to delete its directory.
            with self.store.connection() as db:
                if not db.execute("SELECT 1 FROM editor_projects WHERE id=?", (project,)).fetchone():
                    continue
            folder = self.safe_path(project, f"{project}/exports", directory=True)
            if not folder:
                continue
            uncertain = False
            try:
                with os.scandir(folder) as entries:
                    paths = []
                    for count, item in enumerate(entries):
                        if count >= SCAN_LIMIT:
                            uncertain = True
                            break
                        paths.append(Path(item.path))
                for path in paths:
                    if not path.name.startswith("cutlist-render-"):
                        continue
                    scratch = self._scratch_files(project, path) if SCRATCH.fullmatch(path.name) else None
                    lease_path = self.safe_path(project, str((path / "render.lock").relative_to(self.directory)))
                    if scratch is None or lease_path is None:
                        # Legacy unleased scratch may still have an orphaned
                        # decoder; no PID assumption proves that it is idle.
                        uncertain = True
                        preserved += 1
                        continue
                    descriptor = None
                    try:
                        descriptor = os.open(lease_path, os.O_RDWR | os.O_NOFOLLOW)
                        fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
                        if os.read(descriptor, len(LEASE_MARKER) + 1) != LEASE_MARKER:
                            uncertain = True
                            preserved += 1
                            continue
                        files, dirs = scratch
                        for file in files:
                            if file != lease_path:
                                file.unlink()
                        for directory in dirs:
                            directory.rmdir()
                        lease_path.unlink()
                        path.rmdir()
                        removed += 1
                    except OSError:
                        uncertain = True
                        preserved += 1
                    finally:
                        if descriptor is not None:
                            os.close(descriptor)
                # A partial final file is outside its scratch tree. Any busy,
                # unknown or unleased tree makes its ownership uncertain.
                if not uncertain:
                    expected = {f"{export}.partial.mp4" for export in exports}
                    for path in paths:
                        if path.name in expected:
                            safe = self.safe_path(project, str(path.relative_to(self.directory)))
                            if safe:
                                try:
                                    safe.unlink()
                                    removed += 1
                                except OSError:
                                    uncertain = True
                                    preserved += 1
            except OSError:
                uncertain = True
                preserved += 1
            # A crash before this commit leaves recoveryPending set, so a later
            # startup safely repeats the remaining work.
            with self.store.connection() as db:
                for export in exports:
                    row = db.execute("SELECT data FROM editor_exports WHERE id=?", (export,)).fetchone()
                    if row:
                        record = json.loads(row["data"])
                        if not uncertain:
                            record.pop("recoveryPending", None)
                        db.execute("UPDATE editor_exports SET data=? WHERE id=?", (json.dumps(record), export))
        return {"removedRenderArtifacts": removed, "preservedRenderArtifacts": preserved}

    def inventory(self, project):
        """Discover legacy unregistered assets without moving or deleting media."""
        registered = self._referenced(project)
        folder = self.safe_path(project, f"{project}/assets", directory=True)
        truncated = False
        if folder:
            with self.store.connection() as db:
                with os.scandir(folder) as entries:
                    for count, item in enumerate(entries):
                        if count >= SCAN_LIMIT:
                            truncated = True
                            break
                        if ID.fullmatch(item.name) and item.is_file(follow_symlinks=False) and str(Path(item.path)) not in registered:
                            db.execute("INSERT OR IGNORE INTO editor_artifacts VALUES (?,?,?,?,?,?,?)",
                                       (uuid.uuid4().hex, project, str(Path(item.path).relative_to(self.directory)), "Unregistered recording", None, item.stat(follow_symlinks=False).st_mtime, "unregistered-media"))
        result = []
        with self.store.connection() as db:
            for row in db.execute("SELECT * FROM editor_artifacts WHERE project=? ORDER BY created,id", (project,)):
                path = self.safe_path(project, row["path"])
                if not path or str(path) in registered:
                    continue
                if len(result) >= PAGE_LIMIT:
                    truncated = True
                    break
                size = path.stat().st_size
                expected = row["expected"]
                completeness = "unknown" if expected is None else "expected-size" if size == expected else "incomplete"
                result.append({"id": row["id"], "kind": row["kind"], "name": row["name"], "bytes": size,
                               "expectedBytes": expected, "completeness": completeness, "createdAt": row["created"],
                               "message": "Some bytes are missing; select the original file again." if completeness == "incomplete" else "The saved bytes need media validation before recovery; original completeness is uncertain." if completeness == "unknown" else "The expected bytes are present; recovery will verify that the media decodes."})
        return {"artifacts": result, "truncated": truncated,
                "notice": "Interrupted imports are preserved without automatic expiration. Recover a decodable file, download a backup, or explicitly discard it. Original media and saved projects are never automatically removed."}

    def artifact(self, project, artifact):
        if not ID.fullmatch(artifact):
            return None
        with self.store.connection() as db:
            row = db.execute("SELECT * FROM editor_artifacts WHERE project=? AND id=?", (project, artifact)).fetchone()
        if not row:
            return None
        path = self.safe_path(project, row["path"])
        parts = Path(row["path"]).parts
        if len(parts) != 3 or parts[1] != "assets" or not ID.fullmatch(parts[2]) or path is None or str(path) in self._referenced(project):
            return None
        return dict(row), path
