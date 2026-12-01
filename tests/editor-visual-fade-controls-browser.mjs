// Isolated browser check for visual-fade editing, validation, history and recovery.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
const temp = await mkdtemp(path.join(os.tmpdir(), "cutlist-fade-controls-"));
const data = path.join(temp, "data"), children = [];
let browser;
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
  child.on("error", error => { child.spawnError = error; });
  for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => { child.log = (child.log + chunk).slice(-12000); });
  children.push(child);
  return child;
}
async function waitReady(url, child) {
  for (let attempt = 0; attempt < 300; attempt++) {
    if (child.spawnError) throw new Error(`Cannot start test server: ${child.spawnError.message}`);
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(`Test server exited: ${child.log}`);
    try { if ((await fetch(url)).ok) return; } catch { /* Server still starting. */ }
    await delay(200);
  }
  throw new Error(`Test server did not start: ${child.log}`);
}
async function stop(child) {
  if (!child || child.spawnError || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise(resolve => child.once("exit", resolve));
  child.kill("SIGTERM"); await Promise.race([exited, delay(5000)]);
  if (child.exitCode === null && child.signalCode === null) { child.kill("SIGKILL"); await exited; }
}
try {
  const workerPort = await freePort(); let webPort = await freePort(); while (webPort === workerPort) webPort = await freePort();
  const base = `http://127.0.0.1:${webPort}`, workerBase = `http://127.0.0.1:${workerPort}`;
  const env = { CUTLIST_DATA: data, CUTLIST_ACCESS_KEY: "", CUTLIST_ORIGINS: base, CUTLIST_WORKER_URL: workerBase, NEXT_TELEMETRY_DISABLED: "1" };
  const worker = launch(path.resolve(".venv/bin/python"), ["-m", "uvicorn", "worker.main:app", "--host", "127.0.0.1", "--port", String(workerPort)], env);
  await waitReady(`${workerBase}/api/health`, worker);
  const web = launch(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--webpack", "--hostname", "127.0.0.1", "--port", String(webPort)], env);
  await waitReady(`${base}/editor`, web);
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
  browser = await chromium.launch({ executablePath, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  let page = await context.newPage(); const errors = [];
  const monitor = target => target.on("pageerror", error => errors.push(error.message)); monitor(page);
  const saved = () => page.getByRole("status").filter({ hasText: "All changes saved" }).waitFor({ timeout: 20000 });
  async function graph() {
    const id = new URL(page.url()).searchParams.get("project"); assert.ok(id);
    const response = await page.request.get(`${base}/api/editor/projects/${id}`); assert.equal(response.status(), 200); return response.json();
  }
  const frames = project => project.tracks.flatMap(track => track.clips).flatMap(clip => clip.blocks).find(block => block.blockId === "visual-fade")?.parameters.frames;
  const fadeButton = () => page.locator(".edit-block").filter({ hasText: "Visual fade" }).getByRole("button", { name: "Apply to selected clip" });
  await page.goto(`${base}/editor`); await saved();
  await page.getByRole("button", { name: "Load sample", exact: true }).click();
  await page.locator(".edit-source video").waitFor();
  await page.locator(".edit-range-drag").click(); await saved();
  await page.locator(".edit-timeline-clip.video").first().click();
  await page.getByRole("tab", { name: "Blocks", exact: true }).click();
  await fadeButton().focus(); await page.keyboard.press("Enter"); await saved();
  const input = () => page.getByLabel("Fade length (frames)", { exact: true });
  assert.equal(await input().inputValue(), "9"); assert.equal(frames(await graph()), 9);
  const element = () => page.locator(".edit-visual-layer video").first();
  assert.ok(Math.abs(Number(await element().evaluate(node => getComputedStyle(node).opacity)) - 1 / 18) < .0001);
  await input().fill("15"); await input().press("Enter"); await saved(); assert.equal(frames(await graph()), 15);
  await page.getByRole("button", { name: "Undo", exact: true }).click(); await saved(); assert.equal(frames(await graph()), 9);
  await page.getByRole("button", { name: "Redo", exact: true }).click(); await saved(); assert.equal(frames(await graph()), 15);
  const stable = await graph();
  for (const value of ["0", "301", "1.5", ""]) {
    await input().fill(value); await input().press("Tab");
    await page.locator(".edit-fade-settings [role=alert]").waitFor();
    assert.equal(await input().getAttribute("aria-invalid"), "true");
    assert.deepEqual(await graph(), stable, `invalid ${JSON.stringify(value)} must not edit the saved project`);
  }
  await input().fill("20"); await input().press("Escape");
  assert.equal(await input().inputValue(), "15"); assert.equal(await input().getAttribute("aria-invalid"), "false");
  assert.equal(await page.locator(".edit-timeline-clip.video.is-selected").count(), 1, "Escape cancels the draft without deselecting the clip");
  assert.deepEqual(await graph(), stable);
  // Invalid and cancelled entries must not add undo history.
  await page.getByRole("button", { name: "Undo", exact: true }).click(); await saved(); assert.equal(frames(await graph()), 9);
  await page.getByRole("button", { name: "Redo", exact: true }).click(); await saved(); assert.equal(frames(await graph()), 15);
  await input().fill("18"); await input().press("Tab"); await saved(); assert.equal(frames(await graph()), 18);
  await page.getByRole("button", { name: "Undo", exact: true }).click(); await saved(); assert.equal(frames(await graph()), 15);
  await page.getByRole("button", { name: "Redo", exact: true }).click(); await saved(); assert.equal(frames(await graph()), 18);
  const beforeClose = await graph(); await page.close(); page = await context.newPage(); monitor(page);
  await page.goto(`${base}/editor?project=${encodeURIComponent(beforeClose.id)}`); await saved();
  assert.deepEqual(await graph(), beforeClose, "fresh page restores committed settings");
  assert.ok(Math.abs(Number(await element().evaluate(node => getComputedStyle(node).opacity)) - 1 / 36) < .0001);
  await page.locator(".edit-timeline-clip.video").first().click();
  assert.equal(await input().inputValue(), "18");
  await page.getByRole("tab", { name: "Blocks", exact: true }).click();
  await page.getByRole("button", { name: "Lock Video", exact: true }).click(); await saved();
  assert.equal(await fadeButton().isDisabled(), true, "locked video is not editable");
  await page.getByRole("button", { name: "Unlock Video", exact: true }).click(); await saved();
  assert.equal(await fadeButton().isEnabled(), true);
  await page.getByRole("button", { name: "Add editable text" }).click(); await saved();
  assert.equal(await fadeButton().isDisabled(), true, "title track cannot accept visual fades");
  await page.getByRole("tab", { name: "Media", exact: true }).click();
  const rate = 8000, count = rate, wav = Buffer.alloc(44 + count * 2);
  wav.write("RIFF", 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(count * 2, 40);
  await page.getByLabel("Import media file", { exact: true }).setInputFiles({ name: "audio.wav", mimeType: "audio/wav", buffer: wav });
  await page.locator(".edit-asset.is-selected").filter({ hasText: "audio.wav" }).waitFor({ timeout: 30000 });
  await page.locator(".edit-range-drag").click(); await saved();
  await page.locator(".edit-timeline-clip.audio").first().click();
  await page.getByRole("tab", { name: "Blocks", exact: true }).click();
  assert.equal(await fadeButton().isDisabled(), true, "audio track cannot accept visual fades");
  assert.deepEqual(errors, []);
  console.log("Visual fade controls passed: keyboard apply, Enter/blur, invalid values, Escape, undo/redo, fresh-page save/reopen, and locked/title/audio compatibility.");
} finally {
  try { await browser?.close(); }
  finally {
    try { for (const child of children.reverse()) await stop(child); }
    finally { await rm(temp, { recursive: true, force: true }); }
  }
}
