// Isolated real-browser resumable-upload test. No application route is mocked;
// one PUT is deliberately aborted to simulate a network interruption.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const temp = await mkdtemp(path.join(os.tmpdir(), "cutlist-resume-upload-"));
const data = path.join(temp, "data"), filename = path.join(temp, "resumable.wav");
const children = [];
let browser;
const CHUNK = 8 * 1024 * 1024;
function syntheticWav() {
  const rate = 16000, dataBytes = 9 * 1024 * 1024, result = Buffer.alloc(44 + dataBytes);
  result.write("RIFF", 0); result.writeUInt32LE(result.length - 8, 4); result.write("WAVEfmt ", 8);
  result.writeUInt32LE(16, 16); result.writeUInt16LE(1, 20); result.writeUInt16LE(1, 22);
  result.writeUInt32LE(rate, 24); result.writeUInt32LE(rate * 2, 28); result.writeUInt16LE(2, 32);
  result.writeUInt16LE(16, 34); result.write("data", 36); result.writeUInt32LE(dataBytes, 40);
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
async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise(resolve => child.once("exit", resolve));
  child.kill("SIGTERM"); await Promise.race([exited, delay(5000)]);
  if (child.exitCode === null && child.signalCode === null) { child.kill("SIGKILL"); await exited; }
}
try {
  const original = syntheticWav(); await writeFile(filename, original);
  const workerPort = await freePort(), webPort = await freePort();
  const base = `http://127.0.0.1:${webPort}`, workerBase = `http://127.0.0.1:${workerPort}`;
  const env = { CUTLIST_DATA: data, CUTLIST_ACCESS_KEY: "", CUTLIST_ORIGINS: base, CUTLIST_WORKER_URL: workerBase, NEXT_TELEMETRY_DISABLED: "1" };
  const worker = launch(path.resolve(".venv/bin/python"), ["-m", "uvicorn", "worker.main:app", "--host", "127.0.0.1", "--port", String(workerPort)], env);
  await waitReady(`${workerBase}/api/health`, worker);
  const web = launch(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--webpack", "--hostname", "127.0.0.1", "--port", String(webPort)], env);
  await waitReady(`${base}/editor`, web);
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
  browser = await chromium.launch({ executablePath, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const page = await context.newPage(), errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const saved = () => page.getByRole("status").filter({ hasText: "All changes saved" }).waitFor({ timeout: 20000 });
  await page.goto(`${base}/editor`); await saved();
  await page.getByRole("tab", { name: "Projects", exact: true }).click();
  await page.getByRole("button", { name: "New project" }).click(); await saved();
  const project = new URL(page.url()).searchParams.get("project"); assert.match(project, /^[a-f0-9]{32}$/);
  await page.getByRole("tab", { name: "Media", exact: true }).click();
  let aborted = false;
  await page.route(/\/api\/uploads\/[a-f0-9]{32}$/, async route => {
    const request = route.request();
    if (!aborted && request.method() === "PUT" && request.headers()["content-range"]?.startsWith(`bytes ${CHUNK}-`)) {
      aborted = true; await route.abort("internetdisconnected");
    } else await route.continue();
  });
  const initial = page.waitForResponse(response => response.request().method() === "POST" && response.url().endsWith("/api/uploads"));
  await page.getByLabel("Import media file", { exact: true }).setInputFiles(filename);
  const initialResponse = await initial; assert.equal(initialResponse.status(), 201);
  const first = await initialResponse.json(); assert.equal(first.offset, 0);
  await page.locator(".edit-error[role=alert]").waitFor({ timeout: 30000 });
  const interruptionMessage = await page.locator(".edit-error[role=alert]").textContent();
  assert.match(interruptionMessage, /Upload interrupted.*select the same file again to resume saved chunks/i);
  assert.equal(aborted, true, "the second real chunk was interrupted");
  const statusBefore = await context.request.get(`${base}/api/uploads/${first.id}`); assert.equal(statusBefore.status(), 200);
  assert.equal((await statusBefore.json()).offset, CHUNK, "the completed first chunk persists");
  await page.reload(); await saved();
  assert.equal(new URL(page.url()).searchParams.get("project"), project);
  const resumedBegin = page.waitForResponse(response => response.request().method() === "POST" && response.url().endsWith("/api/uploads"));
  const resumedChunk = page.waitForRequest(request => request.method() === "PUT" && request.url().includes(`/api/uploads/${first.id}`));
  await page.getByLabel("Import media file", { exact: true }).setInputFiles(filename);
  const resumedResponse = await resumedBegin; assert.equal(resumedResponse.status(), 201);
  const resumed = await resumedResponse.json(); assert.equal(resumed.id, first.id); assert.equal(resumed.offset, CHUNK);
  assert.match((await resumedChunk).headers()["content-range"], new RegExp(`^bytes ${CHUNK}-`));
  await page.locator(".edit-asset.is-selected").filter({ hasText: "resumable.wav" }).waitFor({ timeout: 30000 }); await saved();
  const graphResponse = await context.request.get(`${base}/api/editor/projects/${project}`); assert.equal(graphResponse.status(), 200);
  const graph = await graphResponse.json(); assert.equal(graph.assets.length, 1);
  const media = await context.request.get(`${base}${graph.assets[0].url}`); assert.equal(media.status(), 200);
  assert.deepEqual(await media.body(), original, "imported original bytes match the selected file");
  assert.deepEqual(await readFile(filename), original, "source file is unchanged");
  // A deliberate cancel must keep its distinct message, and real server-side
  // validation errors must not be rewritten as connectivity failures.
  await page.unroute(/\/api\/uploads\/[a-f0-9]{32}$/);
  const cancelFile = path.join(temp, "cancelled.wav"); await writeFile(cancelFile, original);
  let signalChunk, releaseChunk;
  const chunkStarted = new Promise(resolve => { signalChunk = resolve; });
  const chunkReleased = new Promise(resolve => { releaseChunk = resolve; });
  await page.route(/\/api\/uploads\/[a-f0-9]{32}$/, async route => {
    if (route.request().method() !== "PUT") return route.continue();
    signalChunk(); await chunkReleased;
    await route.continue().catch(() => {});
  });
  await page.getByLabel("Import media file", { exact: true }).setInputFiles(cancelFile);
  await chunkStarted;
  await page.getByRole("button", { name: "Cancel upload", exact: true }).click();
  await page.locator(".edit-error[role=alert]").filter({ hasText: "Upload cancelled." }).waitFor({ timeout: 10000 });
  releaseChunk(); await page.unroute(/\/api\/uploads\/[a-f0-9]{32}$/);
  await page.getByLabel("Import media file", { exact: true }).setInputFiles({ name: "a".repeat(256) + ".wav", mimeType: "audio/wav", buffer: Buffer.from([0]) });
  await page.locator(".edit-error[role=alert]").filter({ hasText: "Choose a recording between 1 byte" }).waitFor({ timeout: 10000 });
  assert.deepEqual(errors, []);
  console.log(`Resumable browser upload passed: first ${CHUNK} of ${original.length} bytes persisted across failed second chunk and reload; reselect resumed at the saved offset and imported bytes matched.`);
  console.log(`Observed interruption message: ${interruptionMessage.trim()}`);
  console.log("Cancellation retained its own message; the real server's validation error remained visible.");
} finally {
  await browser?.close();
  for (const child of children.reverse()) await stop(child);
  await rm(temp, { recursive: true, force: true });
}
