# MED-002 — interrupted editor import and render recovery

Owner: actual `data_recovery` agent, media/backend/QA roles. Branch `agent/data-recovery`, worktree `/tmp/cutlist-data-recovery`, base `a6b2e52`. Only the files below are owned. Lead owns shared task/checkpoint/status files and integration. Independent review and browser acceptance remain Lead gates.

## Audit and decisions

The existing editor wrote imports directly to `editor/<project>/assets/<uuid32>` and registered the source plus project graph in one SQLite transaction. A hard process death before registration left bytes with no provenance. Existing render scratch consists of `exports/cutlist-render-<eight generated characters>/` (fonts, per-section MOV/ASS and concat list), `exports/<export-id>.partial.mp4`, then the final MP4. Existing startup marked queued/running exports interrupted but retained scratch. Graceful failure already cleaned derived scratch.

New `editor_artifacts` rows record import intent before receiving/copying bytes, including the leaf filename and expected byte count when known. Successful import/recovery clears the intent in the same transaction as the asset and project update. Failed recovery retains both bytes and intent. Legacy UUID-shaped unregistered media is inventoried conservatively in place. Nothing automatically expires or deletes these files, registered originals, final exports or saved editor projects. Explicit project deletion remains an owner action.

A size match is evidence of the expected transfer length, not proof of an intact recording; real FFprobe/FFmpeg decoding remains necessary. A known size mismatch cannot be restored as complete. Legacy completeness stays unknown even if the container can decode: the interface must communicate that uncertainty. Recovery never modifies the original bytes.

Render scratch now has an advisory `render.lock`, held by the worker and inherited by every FFmpeg child through `pass_fds`. A still-running child holds the same open file description after hard parent death; startup cannot acquire its lock. Cleanup requires the exact v1 lease marker, a nonblocking exclusive lock, a known interrupted export/project and only recognized generated regular files. Unknown files, symlinks, unleased legacy trees, busy leases and unsafe parent directories preserve the tree. Any uncertain tree also preserves partial final files in that project. Completed MP4s are always preserved. A persisted `recoveryPending` flag allows another startup to retry after a busy child exits or a cleanup is interrupted. No process is killed by recovery.

This uses Linux/POSIX `fcntl.flock` and file-descriptor inheritance, matching the current Linux FFmpeg worker. The existing single-worker process restriction remains; this does not make the worker safe for simultaneous independent Uvicorn workers. Cleanup runs only before requests are served. Runtime inventory does no render cleanup.

## API contract

All routes authorize the cookie workspace/project owner using the existing middleware/service. Foreign projects/artifacts return404. No response includes filesystem paths. Active imports block recovery actions with409. Two concurrent import/recovery operations is the local limit. Media restores reuse the serial decode semaphore.

- `GET /api/editor/projects/{project}/recovery`: `{artifacts, truncated, notice}`. Each artifact has `id`, `kind` (`interrupted-upload` or `unregistered-media`), leaf `name`, `bytes`, nullable `expectedBytes`, `completeness` (`incomplete`, `expected-size`, `unknown`), `createdAt`, `message`.
- `POST /api/editor/projects/{project}/recovery/{artifact}/restore`: real media validation, then atomic asset/graph/intent update; returns updated project. Known incomplete size returns409; empty/over-limit returns413; undecodable returns422 and preserves bytes.
- `GET /api/editor/projects/{project}/recovery/{artifact}/download`: protected `application/octet-stream` attachment, including partial bytes for backup. It does not claim those bytes are playable.
- `DELETE /api/editor/projects/{project}/recovery/{artifact}`: explicit owner discard; `{discarded:true}`. References are rechecked so registered media cannot be discarded through this route.

Inventory returns at most200 artifacts and scans at most10,000 directory entries per call; remaining bytes stay untouched. The flag warns about more results. Discard/recover visible entries then refresh. Arbitrary non-UUID files and unsupported/legacy render trees are preserved for manual operator investigation, not silently deleted.

## Files changed

- `worker/editor_api.py`: recovery initialization, transactional import intent integration, owner-scoped recovery endpoints, recovery rows removed by explicit project deletion; also ensures import guard releases if directory creation fails.
- `worker/editor_recovery.py`: bounded no-link-traversal inventory and conservative restart cleanup.
- `worker/editor_render.py`: durable inherited render lease, no rendering behavior or graph change.
- `worker/tests/test_editor_recovery.py`: real filesystem, in-process ASGI, real decoder and real hard-parent-death FFmpeg lease checks.
- `docs/agent-reports/DATA_RECOVERY.md`: this handoff.

## Actual executed validation

- Before edits: original14 `test_editor.py` API/FFmpeg tests passed in4.761s.
- With inherited leases: original14 tests passed in4.772s.
- Recovery15 tests passed in2.267s: owner/project isolation, incomplete/unknown/complete transfer handling, real restore decoding, backup, explicit discard, atomic rollback, non-expiring original/unregistered preservation, idempotent restart, final MP4 preservation, active import/render protection, safe/unsafe generated scratch, symlinks including parent links, capped inventory, and real FFmpeg retaining the lock after parent SIGKILL.
- `py_compile` for changed modules and `git diff --check` passed.
- Full `test_editor*.py` regression/contract run:30 tests passed in7.998s, including original14, client-reducer/real-cookie-API/FFmpeg cross-contract and15 recovery tests. No browser or paid/model operation is claimed.

## Remaining limits and dependencies

Lead/frontend should save pending edits before accepting a restored updated graph. The browser recovery panel needs real browser verification, which remains blocked in the current environment. No resumable continuation of an old raw editor POST is introduced: incomplete bytes can be backed up/discarded, then the editor selects the original recording again through the existing resumable uploader. Unknown legacy media may decode despite being truncated; the API and UI disclose that uncertainty. Final MP4s whose rename succeeded before the completion-row commit are kept but not automatically declared complete. Unleased old render scratch is deliberately preserved. Recoverable records do not bypass missing account/cookie recovery; real accounts remain a later phase.
