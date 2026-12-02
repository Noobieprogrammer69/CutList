"""Bounded snapshots for explicit, owner-authorized discovery handoff.

The importer captures a completed nonprovisional result under the discovery
guard. SnapshotStore binds that data transactionally to an editor-owned asset;
it intentionally exposes no public retrieval endpoint.
"""
import hashlib
import json
import math
import re
import time

MAX_SNAPSHOT_BYTES = 8 * 1024 * 1024
MAX_PROJECT_SNAPSHOT_BYTES = 64 * 1024 * 1024
_JOB_ID = re.compile(r'[a-f0-9]{32}\Z')
MAX_SNAPSHOT_NODES = 1_000_000


def _validate_json(value):
    # Reject Python-only values that json would silently coerce. Count escaped
    # string size before JSONEncoder can allocate an oversized string chunk.
    seen, nodes, string_bytes = set(), 0, 0

    def string_size(text):
        nonlocal string_bytes
        for char in text:
            code = ord(char)
            string_bytes += (12 if code > 0xffff else 6 if code >= 127 else
                             2 if char in ('\\', '"', '\b', '\f', '\n', '\r', '\t') else 6 if code < 32 else 1)
            if string_bytes > MAX_SNAPSHOT_BYTES:
                raise ValueError('The discovery snapshot exceeds the 8 MiB limit.')

    def visit(item, depth):
        nonlocal nodes
        nodes += 1
        if nodes > MAX_SNAPSHOT_NODES or depth > 100:
            raise ValueError('The discovery snapshot is too complex.')
        if item is None or type(item) is bool:
            return
        if type(item) is str:
            string_size(item); return
        if type(item) is int:
            if abs(item) > 2**53 - 1:
                raise ValueError('Discovery integers must be exactly representable in JSON clients.')
            return
        if type(item) is float:
            if not math.isfinite(item):
                raise ValueError('Discovery numbers must be finite.')
            return
        if type(item) not in (list, dict):
            raise ValueError('Discovery data must use JSON-native types.')
        identity = id(item)
        if identity in seen:
            raise ValueError('Discovery data cannot be circular.')
        seen.add(identity)
        try:
            if type(item) is list:
                for child in item: visit(child, depth + 1)
            else:
                for key, child in item.items():
                    if type(key) is not str:
                        raise ValueError('Discovery object keys must be strings.')
                    string_size(key)
                    visit(child, depth + 1)
        finally:
            seen.remove(identity)

    visit(value, 0)


def freeze_result(job_id, result, *, captured_at=None):
    """Encode an immutable snapshot of the entire result, or fail explicitly.

    Capturing the complete result retains clip-specific captions (including an
    intentional empty list), crop/style/burn settings, source-level cues,
    evidence and provenance. It does not apply any of these edits. Metadata
    time denotes capture time, not when recognition or editing occurred.

    The size limit bounds the stored payload. Call only while a caller-owned
    lock prevents concurrent mutation, then release the lock before disk IO.
    """
    if not isinstance(job_id, str) or not _JOB_ID.fullmatch(job_id) or not isinstance(result, dict):
        raise ValueError('Invalid discovery job snapshot.')
    captured_at = time.time() if captured_at is None else captured_at
    if type(captured_at) not in (int, float) or not 0 <= captured_at <= 10**12 or not math.isfinite(captured_at):
        raise ValueError('Invalid discovery snapshot time.')
    envelope = {'schemaVersion': 1, 'jobId': job_id, 'capturedAt': captured_at, 'result': result}
    _validate_json(envelope)
    encoder = json.JSONEncoder(ensure_ascii=True, allow_nan=False, separators=(',', ':'))
    output = bytearray()
    length = 0
    try:
        for chunk in encoder.iterencode(envelope):
            # ensure_ascii means length equals encoded byte count; check before
            # encoding, so oversized chunks do not create a second large copy.
            length += len(chunk)
            if length > MAX_SNAPSHOT_BYTES:
                raise ValueError('The discovery snapshot exceeds the 8 MiB limit.')
            output.extend(chunk.encode('ascii'))
        frozen = bytes(output)
    except (TypeError, OverflowError, RecursionError, UnicodeError) as error:
        raise ValueError('The discovery result cannot be safely captured.') from error
    return frozen, hashlib.sha256(frozen).hexdigest()


def open_authorized_snapshot(store, jobs, guard, data, root, job_id, owner, maximum):
    """Freeze a completed, authorized result while opening its original.

    Returns an owned file descriptor, its fstat result, a safe source name,
    frozen bytes and digest. The caller must close the descriptor. Authorization
    and snapshot capture occur under the same job guard as source opening, so
    ordinary edit/deletion paths cannot mix two discovery revisions. The caller
    must still atomically bind these bytes to a newly persisted editor asset.
    """
    import os
    from fastapi import HTTPException
    from worker.discovery_editor import _open_original
    from worker.editor_recovery import safe_name

    if not isinstance(job_id, str) or not _JOB_ID.fullmatch(job_id):
        raise HTTPException(404, 'Analysis not found in this workspace.')
    if type(maximum) is not int or maximum <= 0:
        raise ValueError('Invalid source size limit.')
    fd = None
    with guard:
        now = time.time()
        if not owner or not store.authorized(job_id, owner, now):
            raise HTTPException(404, 'Analysis not found in this workspace, or it has expired.')
        state = jobs.get(job_id) or store.get(job_id)
        if not state or state.get('owner') != owner or state.get('expires', 0) <= now:
            raise HTTPException(404, 'Analysis not found in this workspace, or it has expired.')
        if state.get('status') != 'complete' or not isinstance(state.get('result'), dict) or not state['result']:
            raise HTTPException(409, 'Finish analysis before adding the recording to the editor.')
        if state['result'].get('provisional') is True:
            raise HTTPException(409, 'Wait for final analysis before capturing its results in the editor.')
        try:
            fd, info, _ = _open_original(state, job_id, data, root)
            if not 0 < info.st_size <= maximum:
                raise HTTPException(413, 'This recording is empty or exceeds the editor upload limit.')
            frozen, digest = freeze_result(job_id, state['result'], captured_at=time.time())
            return fd, info, safe_name(state.get('source_name') or 'Recording'), frozen, digest
        except BaseException:
            if fd is not None:
                os.close(fd)
            raise


class SnapshotStore:
    """Transactional storage for snapshots bound to editor-owned assets.

    Insert/remove share the transaction used to create or delete the asset or
    project. Reads join back to both owner and asset; orphan rows are never
    authority. The application has no public route for reading these records.
    """
    def __init__(self, store):
        self.store = store
        with store.connection() as db:
            db.execute('''CREATE TABLE IF NOT EXISTS editor_discovery_snapshots (
                asset TEXT PRIMARY KEY, project TEXT NOT NULL, payload BLOB NOT NULL,
                digest TEXT NOT NULL, CHECK(length(payload) <= 8388608))''')
            db.execute('CREATE INDEX IF NOT EXISTS editor_discovery_snapshot_project ON editor_discovery_snapshots(project)')

    @staticmethod
    def insert(db, project, owner, asset, payload, digest):
        if not isinstance(project, str) or not _JOB_ID.fullmatch(project) or not isinstance(asset, str) or not _JOB_ID.fullmatch(asset):
            raise ValueError('Invalid snapshot project or asset identifier.')
        if not isinstance(payload, bytes) or not 0 < len(payload) <= MAX_SNAPSHOT_BYTES or not isinstance(digest, str) or not re.fullmatch(r'[a-f0-9]{64}', digest):
            raise ValueError('Invalid frozen discovery snapshot.')
        if hashlib.sha256(payload).hexdigest() != digest:
            raise ValueError('Discovery snapshot integrity check failed.')
        row = db.execute('''SELECT 1 FROM editor_assets a JOIN editor_projects p ON p.id=a.project
                            WHERE a.id=? AND a.project=? AND p.owner=?''', (asset, project, owner)).fetchone()
        if row is None:
            raise ValueError('Snapshot asset is not owned by this project.')
        used = db.execute('SELECT coalesce(sum(length(payload)),0) FROM editor_discovery_snapshots WHERE project=?', (project,)).fetchone()[0]
        if used + len(payload) > MAX_PROJECT_SNAPSHOT_BYTES:
            raise ValueError('This project exceeds the 64 MiB discovery snapshot limit.')
        db.execute('INSERT INTO editor_discovery_snapshots VALUES (?,?,?,?)', (asset, project, payload, digest))

    def read(self, project, owner, asset):
        with self.store.connection() as db:
            row = db.execute('''SELECT s.payload, s.digest FROM editor_discovery_snapshots s
                                JOIN editor_assets a ON a.id=s.asset AND a.project=s.project
                                JOIN editor_projects p ON p.id=s.project
                                WHERE s.project=? AND s.asset=? AND p.owner=?''', (project, asset, owner)).fetchone()
        if row is None:
            return None
        payload, digest = bytes(row['payload']), row['digest']
        if not 0 < len(payload) <= MAX_SNAPSHOT_BYTES or hashlib.sha256(payload).hexdigest() != digest:
            raise ValueError('Stored discovery snapshot failed its integrity check.')
        return payload, digest

    @staticmethod
    def remove_asset(db, project, asset):
        db.execute('DELETE FROM editor_discovery_snapshots WHERE project=? AND asset=?', (project, asset))

    @staticmethod
    def remove_project(db, project):
        db.execute('DELETE FROM editor_discovery_snapshots WHERE project=?', (project,))
