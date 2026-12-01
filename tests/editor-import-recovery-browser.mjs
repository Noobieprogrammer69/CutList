// Real crash recovery in an isolated worker/data directory and browser workspace.
// Requires the project's local node_modules, .venv, FFmpeg and Chromium.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const temp = await mkdtemp(path.join(os.tmpdir(), "cutlist-import-recovery-"));
const data = path.join(temp, "data");
const children = [];
let browser;
function wav() {
  const rate = 16000, count = rate * 3, result = Buffer.alloc(44 + count * 2);
  result.write("RIFF", 0); result.writeUInt32LE(result.length - 8, 4); result.write("WAVEfmt ", 8);
  result.writeUInt32LE(16, 16); result.writeUInt16LE(1, 20); result.writeUInt16LE(1, 22);
  result.writeUInt32LE(rate, 24); result.writeUInt32LE(rate * 2, 28); result.writeUInt16LE(2, 32);
  result.writeUInt16LE(16, 34); result.write("data", 36); result.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++) result.writeInt16LE(Math.round(1000 * Math.sin(i / rate * 2 * Math.PI * 220)), 44 + i * 2);
  return result;
}
async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}
function launch(command, args, extraEnv) {
  const child = spawn(command, args, { env: { ...process.env, ...extraEnv }, stdio: ["ignore", "pipe", "pipe"] });
  child.log = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => { child.log = (child.log + chunk).slice(-12000); });
  children.push(child);
  return child;
}
async function waitReady(url, child) {
  for (let attempt = 0; attempt < 300; attempt++) {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(`Test server exited: ${child.log}`);
    try { if ((await fetch(url)).ok) return; } catch { /* Server still starting. */ }
    await delay(200);
  }
  throw new Error(`Test server did not start: ${child.log}`);
}
async function stop(child, signal = "SIGTERM") {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise(resolve => child.once("exit", resolve));
  child.kill(signal);
  await Promise.race([exited, delay(5000)]);
  if (child.exitCode === null && child.signalCode === null) { child.kill("SIGKILL"); await exited; }
}
try {
  const workerPort = await freePort(), webPort = await freePort();
  const base = `http://127.0.0.1:${webPort}`, workerBase = `http://127.0.0.1:${workerPort}`;
  const env = { CUTLIST_DATA: data, CUTLIST_ACCESS_KEY: "", CUTLIST_ORIGINS: base, CUTLIST_WORKER_URL: workerBase, NEXT_TELEMETRY_DISABLED: "1" };
  const startWorker = () => launch(path.resolve(".venv/bin/python"), ["-m", "uvicorn", "worker.main:app", "--host", "127.0.0.1", "--port", String(workerPort)], env);
  let worker = startWorker(); await waitReady(`${workerBase}/api/health`, worker);
  const web = launch(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--webpack", "--hostname", "127.0.0.1", "--port", String(webPort)], env);
  await waitReady(`${base}/editor`, web);
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
  browser = await chromium.launch({ executablePath, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1600, height: 1000 } });
  const page = await context.newPage();
  const errors = []; page.on("pageerror", error => errors.push(error.message));
  const saved = () => page.getByRole("status").filter({ hasText: "All changes saved" }).waitFor({ timeout: 20000 });
  await page.goto(`${base}/editor`); await saved();
  await page.getByRole("tab", { name: "Projects", exact: true }).click();
  await page.getByRole("button", { name: "New project" }).click(); await saved();
  await page.getByLabel("Project name", { exact: true }).fill("Interrupted import browser test"); await saved();
  const project = new URL(page.url()).searchParams.get("project"); assert.match(project, /^[a-f0-9]{32}$/);
  await page.getByRole("tab", { name: "Media", exact: true }).click();
  const cookie = (await context.cookies(base)).find(item => item.name === "cutlist_session"); assert.ok(cookie);
  const original = wav(), partial = original.subarray(0, 32768);
  // This is the real streaming asset route, intentionally interrupted mid-body.
  // The standard UI upload is resumable and only invokes the asset route once all
  // chunks arrive, so this isolates the crash-recovery path without altering data.
  const request = http.request(`${workerBase}/api/editor/projects/${project}/assets?name=interrupted.wav`, {
    method: "POST", headers: { Cookie: `${cookie.name}=${cookie.value}`, "Content-Type": "audio/wav", "Content-Length": original.length },
  });
  request.on("error", () => {}); request.write(partial);
  const folder = path.join(data, "editor", project, "assets");
  let partialFile;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      const entries = await readdir(folder);
      if (entries.length === 1) {
        const candidate = path.join(folder, entries[0]);
        if ((await stat(candidate)).size === partial.length) { partialFile = candidate; break; }
      }
    } catch { /* The streaming handler has not created the asset yet. */ }
    await delay(100);
  }
  assert.ok(partialFile, "worker saved the partial request before its crash");
  assert.deepEqual(await readFile(partialFile), partial);
  await stop(worker, "SIGKILL"); request.destroy();
  worker = startWorker(); await waitReady(`${workerBase}/api/health`, worker);
  await page.reload(); await saved();
  const recovery = page.getByRole("region", { name: "Interrupted imports", exact: true });
  await recovery.waitFor({ timeout: 15000 });
  await recovery.getByText("interrupted.wav", { exact: true }).waitFor();
  assert.match(await recovery.textContent(), /Incomplete transfer/);
  assert.equal(await recovery.getByRole("button", { name: "Recover media", exact: true }).isDisabled(), true);
  const pending = page.waitForEvent("download"); await recovery.getByRole("link", { name: "Download file", exact: true }).click();
  const download = await pending; assert.deepEqual(await readFile(await download.path()), partial, "download preserves the actual interrupted bytes");
  await recovery.getByRole("button", { name: "Discard…", exact: true }).click();
  await recovery.getByRole("button", { name: "Keep file", exact: true }).click();
  assert.deepEqual(await readFile(partialFile), partial, "Keep file preserves the interrupted import");
  await recovery.getByRole("button", { name: "Discard…", exact: true }).click();
  await recovery.getByRole("button", { name: "Delete interrupted file", exact: true }).click();
  await recovery.waitFor({ state: "hidden" });
  await assert.rejects(stat(partialFile), { code: "ENOENT" });
  await page.getByLabel("Import media file", { exact: true }).setInputFiles({ name: "original.wav", mimeType: "audio/wav", buffer: original });
  await page.locator(".edit-asset.is-selected").filter({ hasText: "original.wav" }).waitFor({ timeout: 30000 });
  await saved();
  const response = await context.request.get(`${base}/api/editor/projects/${project}`); assert.equal(response.status(), 200);
  const graph = await response.json(); assert.equal(graph.name, "Interrupted import browser test");
  assert.equal(graph.assets.length, 1); assert.equal(graph.assets[0].name, "original.wav");
  assert.deepEqual(errors, []);
  console.log(`Interrupted import recovery passed: isolated crash preserved ${partial.length}/${original.length} bytes; UI download matched, Keep preserved, explicit discard deleted, and original reimported.`);
} finally {
  await browser?.close();
  for (const child of children.reverse()) await stop(child);
  await rm(temp, { recursive: true, force: true });
}
