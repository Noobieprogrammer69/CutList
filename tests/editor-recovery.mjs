import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try { return nextResolve(specifier, context); }
    catch (error) {
      if (error.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) return nextResolve(`${specifier}.ts`, context);
      throw error;
    }
  },
});
const { WorkspaceOperationGate, reloadSavedProject } = await import("../app/editor/recovery.ts");
const { createProject } = await import("../app/editor/model.ts");
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };

test("a failed saved-project request preserves the dirty draft and its unload protection", async () => {
  const pending = deferred();
  const draft = { project: createProject("Unsaved title", "project-a"), dirty: true };
  let replacements = 0;
  const reload = reloadSavedProject("project-a", () => pending.promise, value => { replacements++; draft.project = value; draft.dirty = false; });
  assert.equal(draft.dirty, true, "dirty remains true during the request");
  pending.reject(new Error("Network unavailable"));
  await assert.rejects(reload, /Network unavailable/);
  assert.equal(replacements, 0);
  assert.equal(draft.project.name, "Unsaved title");
  assert.equal(draft.dirty, true);
});

test("reload commits a validated replacement only after the matching request succeeds", async () => {
  const pending = deferred();
  const original = createProject("Unsaved title", "project-a");
  let current = original;
  const saved = { ...original, name: "Saved title", revision: 5 };
  const reload = reloadSavedProject("project-a", () => pending.promise, value => { current = value; });
  assert.equal(current, original);
  pending.resolve(saved);
  await reload;
  assert.equal(current, saved);
});

test("wrong-project and malformed reload responses cannot replace an unsaved graph", async () => {
  const draft = createProject("Draft", "project-a");
  let current = draft;
  const replace = value => { current = value; };
  await assert.rejects(reloadSavedProject(draft.id, async () => createProject("Other", "project-b"), replace), /saved project changed/);
  await assert.rejects(reloadSavedProject(draft.id, async () => ({ ...draft, fps: 0 }), replace));
  assert.equal(current, draft);
});

test("synchronous event leases prevent concurrent media mutation and stale completion", async () => {
  const gate = new WorkspaceOperationGate(), pending = deferred();
  let requests = 0, revision = 2;
  async function importMedia(response) {
    const release = gate.acquire();
    if (!release) return false;
    try { requests++; revision = await response; return true; }
    finally { release(); }
  }
  const first = importMedia(pending.promise);
  assert.equal(await importMedia(Promise.resolve(4)), false, "a second drop cannot issue an overlapping request");
  assert.equal(requests, 1);
  pending.resolve(3);
  assert.equal(await first, true);
  assert.equal(revision, 3);
  assert.equal(await importMedia(Promise.resolve(4)), true);
  assert.equal(revision, 4);
});

test("failed operations release the gate; stale cleanup cannot unlock a newer operation", async () => {
  const gate = new WorkspaceOperationGate();
  const first = gate.acquire();
  assert.ok(first);
  first();
  const next = gate.acquire();
  assert.ok(next);
  first();
  assert.equal(gate.acquire(), null, "an old finally callback cannot release the next operation");
  next();
  const pending = deferred();
  async function failed() { const release = gate.acquire(); assert.ok(release); try { await pending.promise; } finally { release(); } }
  const work = failed(); pending.reject(new Error("Upload failed"));
  await assert.rejects(work, /Upload failed/);
  assert.ok(gate.acquire(), "a failed upload must not permanently lock the workspace");
});

test("manual and timer saves cannot PUT while an asset import holds the workspace lease", async () => {
  const gate = new WorkspaceOperationGate(), transferred = deferred();
  const requests = [];
  const release = gate.acquire(); assert.ok(release);
  const importing = (async () => { try { requests.push("POST asset"); await transferred.promise; } finally { release(); } })();
  const put = async () => { requests.push("PUT graph"); };
  assert.equal(await gate.run(put), false, "manual Save cannot race the asset revision update");
  assert.equal(await gate.run(put), false, "an already-scheduled autosave also checks the gate at execution");
  assert.deepEqual(requests, ["POST asset"]);
  transferred.resolve(); await importing;
  assert.equal(await gate.run(put), true, "the latest graph can save after import releases the lease");
  assert.deepEqual(requests, ["POST asset", "PUT graph"]);
});

test("a manual save holds the lease until PUT completes and releases it after failure", async () => {
  const gate = new WorkspaceOperationGate(), pending = deferred();
  const save = gate.run(() => pending.promise);
  assert.equal(gate.acquire(), null, "an asset request cannot start during a pending graph save");
  pending.reject(new Error("PUT failed"));
  await assert.rejects(save, /PUT failed/);
  const release = gate.acquire(); assert.ok(release, "imports become available after a failed save"); release();
});

test("an owning import can save its preflight draft without releasing its outer lease", async () => {
  const gate = new WorkspaceOperationGate(), pending = deferred();
  const release = gate.acquire(); assert.ok(release);
  let draftSaved = false;
  // Editor operations already holding a lease call their save body directly.
  const saveWhileOwned = async () => { await pending.promise; draftSaved = true; };
  const preflight = saveWhileOwned();
  assert.equal(gate.acquire(), null);
  pending.resolve(); await preflight;
  assert.equal(draftSaved, true);
  assert.equal(gate.acquire(), null, "preflight completion cannot unlock the outer import");
  release();
  assert.equal(await gate.run(async () => {}), true);
});
