# Discovery snapshot handoff contract (experimental)

This contract describes an isolated, review-pending implementation. The normal
recording import remains media-only. No snapshot review, retrieval, or editing
interface is provided yet.

A caller may explicitly request `includeSnapshot=true` when importing an
already-completed recording into an editor project. That opt-in saves the entire
discovery result with the imported asset, including source-level transcript
cues, model and caption provenance, candidate evidence, per-clip caption edits
(including an intentionally empty list), crop, caption style and other edit
settings present in the result. It does not apply captions, create timeline
clips, or modify original footage. A future interface must clearly explain the
contents and obtain the user's opt-in before requesting this behavior.

The job and project must belong to the requesting workspace, and the job must
be complete, unexpired and nonprovisional when opened. A durable record marked
complete but still provisional is rejected with HTTP 409 for snapshot capture;
the default media-only import behavior remains unchanged. While holding the discovery job guard,
the worker opens the original and freezes its current result. `capturedAt` is
the snapshot capture time; it is not the time of speech recognition or a claim
of frame-accurate captions. Edits made to the discovery job after capture are
not included. Retained source seconds require 30 fps quantization when applied;
their original precision and recognition uncertainty must be communicated in
any future interface.

The asset, snapshot, project update and import-journal completion are committed
in one SQLite transaction. The asset insert obtains a write lock before the
snapshot quota check. Snapshot reads are scoped to both the project owner and
its existing asset; this groundwork has no public read endpoint. Deleting an
asset or project removes its associated snapshots in the same database
transaction. A snapshot can outlive its expiring discovery job; it persists
with the editor asset until the user deletes that asset or its project.

An individual frozen snapshot is limited to 8 MiB and each editor project to
64 MiB of snapshot payloads. Opted-in imports that exceed either limit fail
without committing the asset and return HTTP 422; the caller can retry as
media-only. Invalid or non-JSON-native snapshot values also return HTTP 422.
An empty or oversized source recording returns HTTP 413. Snapshot
content must use finite, JSON-native values. The digest checks accidental data
corruption, not authenticity or source-media identity. No data is sent to a
third party. Existing local storage and access controls apply; snapshots are not
encrypted by this feature.

Focused synthetic-media and storage tests pass, as does an ASGI run through the
normal bundled sample discovery pipeline. An independent reviewer verified the
provisional guard and persisted-job path. No public snapshot retrieval or
snapshot UI exists, and no normal browser flow exercises snapshot transfer.
Do not present snapshot transfer as complete until privacy disclosures and
actual interface behavior are reviewed together.
