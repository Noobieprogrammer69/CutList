"""Owner-isolated discovery-to-editor media transfer.

Discovery recordings may expire. Editor assets use a separate durable directory
entry and only server-owned job state can identify the source.
"""
import asyncio
import errno
import fcntl
import os
import re
import shutil
import stat
import threading
import time
from pathlib import Path

from fastapi import HTTPException, Request
from worker.editor_api import IDENTIFIER, identifier
from worker.editor_recovery import safe_name

SOURCE_NAME = re.compile(r"source(?:\.[a-z0-9]{1,8})?\Z")
FICLONE = 0x40049409  # Linux: create a separate copy-on-write inode.


def _open_original(state, job_id, data, root):
    source = state.get('source')
    if not isinstance(source, str):
        raise HTTPException(409, 'This analysis has no original recording to add to the editor.')
    source = Path(source)
    sample = Path(root).resolve() / 'public' / 'sample' / 'studio-notes.mp4'
    # Do not accept a client-supplied path or a different job's recording.
    if source == sample:
        parent, name = sample.parent, sample.name
    elif source.parent == Path(data).resolve() / job_id and SOURCE_NAME.fullmatch(source.name):
        parent, name = source.parent, source.name
    else:
        raise HTTPException(409, 'The original recording is not available for this analysis.')
    parent_fd = None
    try:
        parent_fd = os.open(parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        # Nonblocking open prevents a replaced FIFO from hanging while the
        # global discovery guard is held; fstat below rejects non-regular files.
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=parent_fd)
    except OSError:
        raise HTTPException(409, 'The original recording is unavailable. Import the recording again.') from None
    finally:
        if parent_fd is not None:
            os.close(parent_fd)
    info = os.fstat(fd)
    if not stat.S_ISREG(info.st_mode):
        os.close(fd)
        raise HTTPException(409, 'The original recording is not a regular file.')
    return fd, info, source


def import_original(service, store, jobs, guard, data, root, job_id, project_id, owner, check=lambda: None, include_snapshot=False):
    """Register a transfer so graceful editor shutdown waits for cleanup."""
    with service.discovery_condition:
        if service.stopping.is_set():
            raise HTTPException(409, 'Import cancelled because the editor is stopping.')
        service.discovery_imports += 1
    def checked():
        check()
        if service.stopping.is_set():
            raise HTTPException(409, 'Import cancelled because the editor is stopping.')
    try:
        return _import_original(service, store, jobs, guard, data, root, job_id, project_id, owner, checked, include_snapshot)
    finally:
        with service.discovery_condition:
            service.discovery_imports -= 1
            service.discovery_condition.notify_all()


def _import_original(service, store, jobs, guard, data, root, job_id, project_id, owner, check, include_snapshot):
    """Copy an authorized completed job's original into an editor project.

    The open descriptor survives concurrent expiry/deletion. Use a copy-on-write
    clone when supported, otherwise stream bounded chunks from that descriptor.
    File operations remain recoverable via the editor's import-artifact journal.
    """
    if not isinstance(job_id, str) or not IDENTIFIER.fullmatch(job_id):
        raise HTTPException(404, 'Analysis not found in this workspace.')
    service.owned(project_id, owner)
    with service.lock:
        if project_id in service.uploads:
            raise HTTPException(409, 'Another asset is importing into this project.')
        if len(service.uploads) >= 2:
            raise HTTPException(429, 'Two media imports are already active.')
        service.uploads.add(project_id)
    fd = artifact = destination = None
    snapshot = None
    try:
        check()
        if include_snapshot:
            # Explicit opt-in: capture all discovery edits and provenance from
            # the same job revision as the original opened under its guard.
            from worker.discovery_editor_snapshot import open_authorized_snapshot
            fd, info, name, frozen, digest = open_authorized_snapshot(store, jobs, guard, data, root, job_id, owner, service.maximum)
            snapshot = (frozen, digest)
        else:
            with guard:
                if not owner or not store.authorized(job_id, owner, time.time()):
                    raise HTTPException(404, 'Analysis not found in this workspace, or it has expired.')
                state = jobs.get(job_id) or store.get(job_id)
                if not state or state.get('owner') != owner or state.get('expires', 0) <= time.time():
                    raise HTTPException(404, 'Analysis not found in this workspace, or it has expired.')
                if state.get('status') != 'complete' or not state.get('result'):
                    raise HTTPException(409, 'Finish analysis before adding the recording to the editor.')
                fd, info, _ = _open_original(state, job_id, data, root)
                name = safe_name(state.get('source_name') or 'Recording')
        if not 0 < info.st_size <= service.maximum:
            raise HTTPException(413, 'This recording is empty or exceeds the editor upload limit.')
        directory = service.directory / project_id / 'assets'
        directory.mkdir(parents=True, exist_ok=True)
        destination = directory / identifier()
        artifact = service.recovery.begin_upload(project_id, destination, name, info.st_size)
        with destination.open('xb') as output:
            try:
                fcntl.ioctl(output.fileno(), FICLONE, fd)
            except OSError as error:
                if error.errno not in {errno.EXDEV, errno.EPERM, errno.EACCES, errno.EINVAL, errno.ENOTTY, errno.ENOSYS, errno.EOPNOTSUPP}:
                    raise
                if shutil.disk_usage(directory).free < info.st_size + 128 * 1024 ** 2:
                    raise HTTPException(507, 'Not enough free disk space to copy this recording.') from None
                output.seek(0); output.truncate()
                with os.fdopen(os.dup(fd), 'rb') as original:
                    copied = 0
                    while chunk := original.read(1024 * 1024):
                        check()
                        copied += len(chunk)
                        if copied > info.st_size:
                            raise HTTPException(409, 'The original recording changed during import. Try again.')
                        output.write(chunk)
                    if copied != info.st_size:
                        raise HTTPException(409, 'The original recording changed during import. Try again.')
            check()
            output.flush()
            os.fsync(output.fileno())
        after = os.fstat(fd)
        if (after.st_size, after.st_mtime_ns) != (info.st_size, info.st_mtime_ns):
            raise HTTPException(409, 'The original recording changed during import. Try again.')
        check()
        asset = service.inspect(destination, name)
        if asset.get('kind') != 'video':
            raise HTTPException(422, 'This editor handoff currently supports video recordings.')
        asset['path'] = str(destination)
        # Cancellation observed before this serialized commit prevents the
        # asset from being added. Once entered, a committed asset may remain
        # after disconnect; a later project reload reveals the outcome.
        with service.discovery_condition:
            check()
            project = (service.add_asset(project_id, owner, asset, artifact, snapshot=snapshot)
                       if snapshot is not None else service.add_asset(project_id, owner, asset, artifact))
            return {'project': project, 'assetId': asset['id']}
    except OSError as error:
        if error.errno == errno.ENOSPC:
            raise HTTPException(507, 'The media disk is full. Free space and try again.') from None
        raise HTTPException(422, 'The recording could not be imported into the editor.') from None
    finally:
        if fd is not None:
            os.close(fd)
        # An interrupted process leaves its journal for startup recovery. A
        # completed call removes only the uncommitted destination on error.
        try:
            if artifact:
                with service.store.connection() as db:
                    still_pending = db.execute('SELECT 1 FROM editor_artifacts WHERE id=?', (artifact,)).fetchone()
                if still_pending:
                    if destination is not None:
                        destination.unlink(missing_ok=True)
                    service.recovery.forget(artifact)
        finally:
            with service.lock:
                service.uploads.discard(project_id)


def install(app, service, store, jobs, guard, data, root):
    """Install a local endpoint; no frontend workflow is implied by this route."""
    @app.post('/api/editor/projects/{project_id}/discovery/{job_id}/asset', status_code=201)
    async def add_discovery_recording(project_id: str, job_id: str, request: Request, includeSnapshot: bool = False):
        if not service.discovery_slots.acquire(blocking=False):
            raise HTTPException(429, 'Two media imports are already active.')
        cancelled = threading.Event()

        def check():
            if cancelled.is_set() or service.stopping.is_set():
                raise HTTPException(409, 'Import cancelled. The original recording remains unchanged.')

        async def watch_disconnect():
            while True:
                if not cancelled.is_set() and await request.is_disconnected():
                    cancelled.set()
                await asyncio.sleep(.2)

        watcher = asyncio.create_task(watch_disconnect())
        try:
            worker = service.discovery_executor.submit(import_original, service, store, jobs, guard, data, root,
                                                       job_id, project_id, request.state.owner, check, includeSnapshot)
        except RuntimeError:
            cancelled.set()
            watcher.cancel()
            service.discovery_slots.release()
            raise HTTPException(409, 'Import cancelled because the editor is stopping.') from None
        # The admission lease belongs to the worker, not the request task. A
        # request can be cancelled repeatedly while its copy/probe is still
        # unwinding; release only after the executor confirms actual completion.
        worker.add_done_callback(lambda _worker: service.discovery_slots.release())
        task = asyncio.wrap_future(worker)
        # If the request is cancelled repeatedly it may stop awaiting this
        # wrapper; still observe the worker exception when it eventually ends.
        task.add_done_callback(lambda future: None if future.cancelled() else future.exception())
        try:
            try:
                return await asyncio.shield(task)
            except ValueError as error:
                raise HTTPException(422, str(error) or 'This recording cannot be decoded.') from None
            except asyncio.CancelledError:
                cancelled.set()
                try:
                    await asyncio.shield(task)
                except Exception:
                    pass
                raise
        finally:
            cancelled.set()
            watcher.cancel()
