// Isolated browser check for live, nonblocking title export guidance.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
const temp = await mkdtemp(path.join(os.tmpdir(), "cutlist-title-guidance-"));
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
  const live = page.getByRole("status", { name: "Title export guidance", exact: true });
  await live.waitFor({ state: "attached" });
  const liveNode = await live.elementHandle(); assert.ok(liveNode);
  assert.equal(await live.textContent(), "", "live region is mounted before there is a warning");
  await page.getByRole("tab", { name: "Blocks", exact: true }).click();
  await page.getByRole("button", { name: "Add editable text" }).click();
  const title = page.getByLabel("Text content", { exact: true });
  const scale = page.getByLabel("Element scale percent", { exact: true });
  const guidance = page.getByTestId("title-export-guidance");
  const projectGuidance = page.getByTestId("project-title-export-guidance");
  await title.fill("A LONG TITLE WITH MANY WORDS THAT WILL WRAP BEFORE THE ELEMENT IS SCALED");
  assert.equal(await guidance.count(), 0, "unscaled title has no warning");
  await scale.fill("200");
  await guidance.waitFor(); assert.match(await guidance.textContent(), /cannot currently be exported.*shorten the title.*still edit and save/i);
  assert.equal(await live.textContent(), await guidance.textContent());
  assert.equal(await title.isEditable(), true); assert.equal(await scale.isEditable(), true);
  assert.equal(await page.getByRole("button", { name: "Export video" }).isEnabled(), true);
  await saved();
  await title.fill("多言語"); assert.match(await guidance.textContent(), /printable ASCII/);
  await scale.fill("100"); assert.equal(await guidance.count(), 0);
  await scale.fill("200"); await guidance.waitFor();
  assert.match(await projectGuidance.textContent(), /1 title needs attention before export/i);
  await page.getByRole("button", { name: "Duplicate", exact: true }).click();
  assert.match(await projectGuidance.textContent(), /2 titles need attention before export/i);
  await page.getByRole("button", { name: "Hide Titles", exact: true }).click();
  assert.equal(await guidance.count(), 0, "hidden title is not exported");
  assert.equal(await projectGuidance.count(), 0, "hidden titles do not trigger the project warning");
  assert.equal(await live.textContent(), "");
  await page.getByRole("button", { name: "Show Titles", exact: true }).click(); await guidance.waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await live.textContent(), "", "deselection clears the announcement");
  assert.equal(await live.evaluate((node, original) => node === original, liveNode), true, "selection changes do not remount the live region");
  await page.getByRole("button", { name: "Properties" }).click();
  assert.equal(await live.evaluate((node, original) => node === original, liveNode), true, "closing the panel keeps the live region mounted");
  const review = page.getByRole("button", { name: "Review first title" });
  await review.focus(); await page.keyboard.press("Enter");
  await guidance.waitFor();
  assert.equal(await page.locator(".edit-timeline-clip.is-selected").getAttribute("data-clip-id"), await page.locator(".edit-timeline-clip").first().getAttribute("data-clip-id"), "review selects the earliest affected title and opens Properties");
  await title.fill("Short title"); assert.equal(await guidance.count(), 0);
  assert.match(await projectGuidance.textContent(), /1 title needs attention before export/i, "remaining unsupported titles stay visible when the selection is safe");
  await review.click(); await guidance.waitFor();
  assert.equal(await page.locator(".edit-timeline-clip.is-selected").getAttribute("data-clip-id"), await page.locator(".edit-timeline-clip").last().getAttribute("data-clip-id"), "review advances to the remaining title");
  await title.fill("Short title"); assert.equal(await guidance.count(), 0); assert.equal(await projectGuidance.count(), 0);
  await saved(); assert.deepEqual(errors, []);
  console.log("Title export guidance browser test passed: project-wide warning counts visible affected titles, keyboard review opens and selects each, and edits/save/export remain available.");
} finally {
  await browser?.close();
  for (const child of children.reverse()) await stop(child);
  await rm(temp, { recursive: true, force: true });
}
