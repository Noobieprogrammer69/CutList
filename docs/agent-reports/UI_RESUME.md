# UI resume reliability review — 2026-11-29

Task: UI-002, targeted REV-001/UI-001 follow-up. Actual agent: ui_review_resume. Worktree `/tmp/cutlist-ui-review-resume`, branch `agent/ui-review-resume`, base `a6b2e5258cfea6413da0fe659f113c11c778cff1`. Owned files only: `app/editor/editor-workspace.tsx`, new `app/editor/recovery.ts`, `tests/editor-recovery.mjs`, `tests/editor-browser.mjs`, this report. Lead owns integration/status/task/checkpoint files; media agent has disjoint worker files.

## Concrete findings and changes

1. The conflict reload button cleared `dirtyRef` before fetching the saved graph. A failed GET could remove before-unload protection while retaining unsaved edits and raise an unhandled rejection. Reload now holds the workspace lease, blocks editing during the request, fetches and validates the expected project before replacing history, and catches failure while keeping dirty state unchanged. It still downloads the draft first. A recovered saved graph may present the existing browser draft decision; that draft is not silently removed.
2. File drops bypassed disabled import buttons, so two drops before React rendered busy state could start concurrent imports and deliver out-of-order revisions, overwrite cancellation state, or clear another import's busy indicator. A synchronous, idempotently released lease now serializes imports, sample/caption mutations, project opening/creation, conflict reload and export submission. A rejected second event never alters the active upload/controller/busy state. Unready/recovery-pending/switching workspaces reject imports. Timeline editing remains available during media processing and existing asset-merge behavior preserves those edits. Accepted media responses now validate both project identity and graph before changing state.
3. A source player was not explicitly paused when its library/asset DOM node was detached or while switching projects. A stable callback ref pauses the captured previous node, and project opening/switching/reload plus component cleanup pause source playback. Existing timeline/source exclusivity remains.

## Shared helper contract

`WorkspaceOperationGate.acquire()` returns an idempotent release callback or null when another operation owns the lease. Acquisition is synchronous, so same-turn browser events cannot both enter; old cleanup cannot unlock a newer operation.

`reloadSavedProject(projectId, load, replace)` awaits a project, verifies identity, validates the actual editor graph and only then invokes the replacement callback. A rejected request or invalid response never invokes replacement. The caller owns busy/error UI and prevents concurrent editor commands while replacing.

## Actual executed validation

- `node tests/editor-recovery.mjs`: 5 passed, 0 failed, 0 skipped. Deferred-promise cases cover failed reload retaining a dirty draft, successful validation-before-replace, wrong/malformed graph rejection, same-turn media-request exclusion and lease cleanup after failure/stale release.
- `node tests/editor-model.mjs`: 19 passed, 0 failed, 0 skipped.
- `node node_modules/typescript/bin/tsc --noEmit`: passed using a worktree symlink to the existing checkout node_modules. The first attempt before linking dependencies failed resolving React/Next; no dependency install was needed.
- `node --check tests/editor-browser.mjs`: passed.
- `git diff --check`: passed.

## Authored browser checks, not executed

The ordinary browser runner now also exercises two same-turn real file drops, a real second-tab revision conflict followed by browser offline mode during reload, source pause on collapsing its library and source/timeline audio exclusivity. No request mocks, model calls or server-injected fake projects were added. These interactions remain unverified in a normal browser: the lead rechecked socket EPERM/no connected browser, so UI-001/REV-001 remain pending that gate. Unit helper success is not presented as browser acceptance or visual parity.

## Dependencies and next steps

Lead independently reviews this diff, runs integrated recovery/model/type checks, adds the recovery test command to package scripts and updates checkpoint/task records. Normal environment: run `npm run dev`, then `npm run test:editor:browser` and inspect output/screenshots. Later-phase controls and design were not changed. No model/dependency download, paid service, remote push or deployment occurred.

## Interrupted-import panel integration follow-up

Lead-owned `ImportRecovery` is connected below the Media import zone only after a real project has loaded. Restoring/discarding uses the same workspace lease, so file drops/project switches cannot race these mutations. Restore first saves the current draft, validates/merges the actual server Project, preserves edits made during the request and selects the recovered asset. Discard leaves the graph unchanged. Callback failures propagate to the panel for useful retry feedback and also appear in the editor alert; the active operation's busy state is cleared only by its own release.

The new component is authored/owned by Lead and was borrowed into this worktree solely for strict TypeScript verification; it is intentionally not part of this agent's commits. The integration depends on its agreed projectId/disabled/refreshKey/onRestore/onDiscard props and the media agent's owned recovery API. Strict TypeScript, the five recovery tests and diff checks passed again with that actual component present. Browser recovery-panel interaction remains unexecuted under the same environment restriction.

## Independent-review correction: save/media revision race

Lead found that autosave timers/manual saves did not share the asset mutation lease. The Save button already had busy feedback, but a queued timer can run before React removes it. `WorkspaceOperationGate.run()` now acquires synchronously for the complete manual/autosave request. The private `saveWhileOwned` body is called only by handlers already holding that lease, so preflight saves remain possible without unlocking the outer import. Timer execution during an import returns without PUT; pending save requests exclude new media mutations. Three additional deferred tests cover both directions, release after failed PUT, and preflight lease preservation. Recovery tests are now **8 passed**, strict TypeScript passes, and diff checks pass. Browser execution remains pending.

Independent read-only review of Lead-owned checkpoint tooling/panel: ran `node tests/checkpoint.mjs` in the source checkout, **8 passed**. Reviewed source allowlists, static symlink rejection, atomic replacement and previous-copy retention; no critical blocker found. This is trusted local developer tooling, not an isolation boundary against a concurrently hostile host process replacing directories. Reviewed the recovery panel's encoded routes, escaped text, cookie credentials, aborted/stale fetch handling and explicit discard confirmation. Added `key={project.id}` in this agent-owned workspace integration to remount panel state immediately on project change rather than briefly carrying the old inventory until its effect resets. No Lead-owned files were edited. No ordinary browser/security isolation pass is inferred from this code review.
