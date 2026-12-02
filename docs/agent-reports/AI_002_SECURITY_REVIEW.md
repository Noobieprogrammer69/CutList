# AI-002 discovery snapshot security review

## Scope and disposition

Read-only review of the committed discovery snapshot foundation and the planned owner-scoped snapshot read API. No implementation files were changed. No confirmed security blocker was found in the reviewed base (`0f39da00ec657381a9fbbb1945f0bb0ed15ba99d`). The read API does not yet exist in that base, so its route-level authorization remains a required review point.

## Evidence reviewed

- `worker/discovery_editor.py`: opt-in snapshot transfer path and local editor route.
- `worker/discovery_editor_snapshot.py`: result freezing, authorized source open, durable snapshot table and reads.
- `worker/editor_api.py`: project ownership, asset registration, asset/project deletion, and existing editor endpoints.
- `worker/store.py` and `worker/main.py`: discovery ownership, expiration, and cleanup behavior.
- `worker/tests/test_discovery_editor.py`, `worker/tests/test_discovery_editor_snapshot.py`, and `worker/tests/test_discovery_editor_snapshot_integration.py`.

## Findings

1. **Discovery authorization and completion checks are server-side.** The transfer requires a nonempty owner, `Store.authorized(job_id, owner, now)`, a still-valid state with matching owner, `status == 'complete'`, and a result object. Snapshot capture additionally rejects `result.provisional is True`. These checks and result freezing occur while holding the shared discovery guard. The API uses the owner placed on `request.state` by workspace middleware, rather than a client-supplied owner.

2. **Snapshot reads in the base are asset- and project-bound.** `SnapshotStore.read(project, owner, asset)` uses SQL parameters and joins the snapshot to `editor_assets` and `editor_projects`, requiring the matching project owner. Missing, orphaned, wrong-project, and wrong-owner rows return `None`; no snapshot retrieval HTTP route is registered in the reviewed base. The route must retain these properties and must not become a lookup by discovery job ID.

3. **The copy preserves source immutability and resists path substitution.** `_open_original` accepts only the server-recorded job source in that job directory or the bundled sample, opens a regular file without following a final symlink, and returns an FD. Import copies from the open FD using copy-on-write where available and bounded reads otherwise; it checks size and source metadata before commit. It does not accept a path from the request. Editor asset metadata omits its disk path from the public project object.

4. **Snapshot and editor asset lifecycle are transactional.** Asset creation, snapshot insertion and recovery journal completion share a DB transaction. Project and asset deletion remove the associated snapshots in their transaction. Read joins make an orphan inaccessible even if cleanup were bypassed. Discovery-job deletion does not delete an editor-owned snapshot, which is necessary for the intended durable handoff.

5. **Expiry cleanup race is bounded but should be exercised at the integration boundary.** Snapshot open checks persisted ownership/expiry before capture and keeps an opened FD alive if cleanup unlinks the original afterwards. If cleanup wins before source open, transfer fails and the uncommitted artifact is cleaned. A request that passes authorization immediately before expiry can finish a snapshot transfer after the retention worker removes the job; this is consistent with authorization linearizing at the check and the handoff becoming editor-owned. The current tests cover unlink/replacement during copy, deletion after capture, expiry rejection and atomic rollback, but not the cleanup worker racing the opt-in HTTP transfer.

## Required conditions for the new read route

- Obtain the owner only from authenticated `request.state.owner`; reject an empty owner.
- Call `service.owned(project_id, owner)` and read only via `SnapshotStore.read(project_id, owner, asset_id)`.
- Return the same not-found response for unknown, wrong-owner, wrong-project, deleted-asset, and no-snapshot cases; do not disclose whether another workspace has a snapshot.
- Never add a public route keyed only by `job_id`, call unauthenticated `/api/jobs/{job}` to retrieve snapshot state, trust an owner/project/path from JSON, or accept a filesystem path.
- Treat the digest as integrity metadata, not authorization. Decode the bounded payload as data; do not execute it or render its text as HTML.
- Preserve snapshots after discovery-job expiration/deletion, but remove them when their editor asset/project is deleted.

## Concrete route-level test cases still needed

1. No session/owner cannot read a snapshot; another owner cannot read it by guessed project and asset IDs. Both should receive the same 404-style response.
2. An owner cannot read using a different project ID, a different asset ID, a deleted asset, or IDs containing traversal/encoded path characters. No file access should occur.
3. An ordinary media-only asset has no snapshot and receives the same not-found response.
4. The correct project owner can read the exact snapshot tied to the imported asset after the discovery job expires or is deleted.
5. Concurrent asset/project deletion and snapshot read is serialized or yields either a complete read before deletion or not-found after deletion; no orphan becomes readable.
6. Race opt-in capture against `cleanup()`/expiry: permitted outcomes are a fully committed asset+snapshot from an already-authorized open source or a not-found/conflict with no asset, snapshot, or recovery artifact. Include a deterministic barrier test rather than relying on timing.
7. Include a complete-status result marked provisional, a running job with `partial_result`, and a completed nonprovisional job; only the last can create a snapshot.

## Executed checks

- `/home/jover/CutList/.venv/bin/python -m unittest worker.tests.test_discovery_editor worker.tests.test_discovery_editor_snapshot worker.tests.test_discovery_editor_snapshot_integration` — **39 tests passed** in 5.616s.
- A preliminary attempt with the system `python` could not load FastAPI/httpx because dependencies are absent there; it is not counted as a passing test. Re-running with the repository virtual environment passed.

No tests were authored. No frontend, real HTTP session-auth integration, export, or browser check was executed as part of this review. The API tests use synthetic local FFmpeg media; no private footage or paid service was used.

## Files, branch and dependencies

- Changed file: `docs/agent-reports/AI_002_SECURITY_REVIEW.md` only.
- Branch: `review/ai002-security`.
- Commit: `0f39da00ec657381a9fbbb1945f0bb0ed15ba99d` (review branch is uncommitted and has no new commit).
- Worktree/clone: `/tmp/cutlist-ai002-security-review`.
- Dependency: review the new route implementation and its owner-scoped API tests once the AI-002 implementation branch is available. This review has not inspected any active agent worktree.
