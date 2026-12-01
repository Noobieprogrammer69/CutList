// Isolated, real-browser regression for three supported layer-order cases.
// Run: node tests/editor-layer-order-browser.mjs (requires local Next, Python,
// FFmpeg and Chromium). No routes are mocked; all media is synthetic and the
// generated projects, worker data, and exports are removed after the test.
// As with other Next dev tests, Next may update next-env.d.ts; use a dedicated
// worktree when its existing contents must remain untouched.
// Existing contract: footage in track order, then captions in track order, then
// titles in track order. This test does not establish general visual parity.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const temp = await mkdtemp(path.join(os.tmpdir(), "cutlist-layers-"));
const children = [];
let browser;
async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}
function launch(command, args, env) {
  const child = spawn(command, args, { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  child.log = "";
  child.on("error", error => { child.spawnError = error; });
  for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => { child.log = (child.log + chunk).slice(-12000); });
  children.push(child);
  return child;
}
async function ready(url, child) {
  for (let i = 0; i < 300; i++) {
    if (child.spawnError) throw new Error(`Cannot start test server: ${child.spawnError.message}`);
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(`Test server exited: ${child.log}`);
    try { if ((await fetch(url)).ok) return; } catch { /* Starting. */ }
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
  // Two generated fixtures (a moving-ball MP4 and a VFR WebM); their provenance
  // is documented in fixtures/README.md. Audio is muted. Captions are supplied here.
  const synthetic = await readFile("worker/tests/fixtures/synthetic-delayed-audio.mp4");
  const blueVideo = await readFile("worker/tests/fixtures/synthetic-variable-fps.webm");
  const workerPort = await freePort();
  let webPort = await freePort();
  while (webPort === workerPort) webPort = await freePort();
  const base = `http://127.0.0.1:${webPort}`, workerBase = `http://127.0.0.1:${workerPort}`;
  const env = { CUTLIST_DATA: path.join(temp, "data"), CUTLIST_ACCESS_KEY: "", CUTLIST_ORIGINS: base,
    CUTLIST_WORKER_URL: workerBase, NEXT_TELEMETRY_DISABLED: "1" };
  const worker = launch(path.resolve(".venv/bin/python"), ["-m", "uvicorn", "worker.main:app", "--host", "127.0.0.1", "--port", String(workerPort)], env);
  await ready(`${workerBase}/api/health`, worker);
  const web = launch(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--webpack", "--hostname", "127.0.0.1", "--port", String(webPort)], env);
  await ready(`${base}/editor`, web);
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
  browser = await chromium.launch({ executablePath, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } }), errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const saved = () => page.getByRole("status").filter({ hasText: "All changes saved" }).waitFor({ timeout: 30000 });
  await page.goto(`${base}/editor`); await saved();
  async function post(route, data, headers) {
    const response = await page.request.post(`${base}${route}`, { data, headers });
    assert.ok(response.ok(), `${route}: ${response.status()} ${await response.text()}`);
    return response.json();
  }
  async function pixelsFromImage(dataUrl) {
    return page.evaluate(async dataUrl => {
      const image = new Image(); image.src = dataUrl; await image.decode();
      const canvas = document.createElement("canvas"); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext("2d"); context.drawImage(image, 0, 0);
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data, counts = { yellow: 0, cyan: 0, magenta: 0, blue: 0 };
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = data.subarray(i, i + 3);
        if (r > 180 && g > 180 && b < 100) counts.yellow++;
        if (r < 100 && g > 180 && b > 180) counts.cyan++;
        if (r > 180 && g < 100 && b > 180) counts.magenta++;
        if (r < 80 && g < 80 && b > 180) counts.blue++;
      }
      return counts;
    }, dataUrl);
  }
  async function pixelsFromVideo(dataUrl) {
    return page.evaluate(async dataUrl => {
      const video = document.createElement("video"); video.src = dataUrl; video.muted = true;
      await new Promise((resolve, reject) => { video.onloadedmetadata = resolve; video.onerror = () => reject(new Error("Export video failed to load")); });
      video.currentTime = .5;
      await new Promise((resolve, reject) => { video.onseeked = resolve; video.onerror = () => reject(new Error("Export video failed to seek")); });
      // seeked can precede availability of the decoded frame in headless Chromium.
      await new Promise(resolve => setTimeout(resolve, 250));
      const canvas = document.createElement("canvas"); canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      const context = canvas.getContext("2d"); context.drawImage(video, 0, 0);
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data, counts = { yellow: 0, cyan: 0, magenta: 0, blue: 0 };
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = data.subarray(i, i + 3);
        if (r > 180 && g > 180 && b < 100) counts.yellow++;
        if (r < 100 && g > 180 && b > 180) counts.cyan++;
        if (r > 180 && g < 100 && b > 180) counts.magenta++;
        if (r < 80 && g < 80 && b > 180) counts.blue++;
      }
      return counts;
    }, dataUrl);
  }
  const cases = [
    { name: "caption above later footage", color: "yellow", upperCaption: false, title: false },
    { name: "later caption above earlier caption", color: "cyan", upperCaption: true, title: false },
    { name: "title above captions despite earlier track", color: "magenta", upperCaption: true, title: true },
  ];
  for (const scenario of cases) {
    let project = await post("/api/editor/projects", { name: scenario.name });
    project = await post(`/api/editor/projects/${project.id}/assets?name=synthetic.mp4`, synthetic, { "Content-Type": "application/octet-stream" });
    const lowerId = project.assets[0].id;
    project = await post(`/api/editor/projects/${project.id}/assets?name=synthetic-vfr.webm`, blueVideo, { "Content-Type": "application/octet-stream" });
    const upperId = project.assets.find(item => item.id !== lowerId).id;
    const subtitles = "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nMASK\n";
    for (const assetId of [lowerId, upperId]) {
      project = await post(`/api/editor/projects/${project.id}/assets/${assetId}/captions`, subtitles, { "Content-Type": "text/vtt" });
    }
    const clip = (clipId, assetId, caption, color) => ({ id: clipId, assetId, startFrame: 0, sourceInFrame: 0, durationFrames: 30, volume: 0,
      transform: { x: .5, y: .5, scale: 1 }, blocks: caption ? [{ id: `${clipId}-caption`, blockId: "caption-pop", version: 1,
        parameters: { size: 80, x: .5, y: .5, color } }] : [] });
    const track = (trackId, kind, clips) => ({ id: trackId, name: trackId, kind, locked: false, hidden: false, muted: false, clips });
    const title = { id: "title", text: "MASK", textColor: "#ff00ff", textSize: 80, startFrame: 0, sourceInFrame: 0, durationFrames: 30,
      volume: 0, transform: { x: .5, y: .5, scale: 1 }, blocks: [] };
    // Deliberately put titles earlier in track order to test the established
    // type-based layer contract rather than relying on incidental DOM order.
    project.tracks = [track("title-track", "text", scenario.title ? [title] : []),
      track("lower", "video", [clip("lower-clip", lowerId, true, "#ffff00")]),
      track("upper", "video", [clip("upper-clip", upperId, scenario.upperCaption, "#00ffff")])];
    const savedResponse = await page.request.put(`${base}/api/editor/projects/${project.id}`, { data: project });
    assert.ok(savedResponse.ok(), `save: ${savedResponse.status()} ${await savedResponse.text()}`); project = await savedResponse.json();
    await page.goto(`${base}/editor?project=${project.id}`); await saved();
    const slider = page.getByLabel("Preview seek"); await slider.focus(); await slider.press("Home");
    for (let i = 0; i < 15; i++) await slider.press("ArrowRight");
    assert.equal(await slider.inputValue(), "15");
    await page.waitForFunction(() => [...document.querySelectorAll(".edit-canvas video")].length === 2 &&
      [...document.querySelectorAll(".edit-canvas video")].every(video => video.readyState >= 2 && Math.abs(video.currentTime - .5) < .05));
    await delay(250);
    const screenshot = await page.getByTestId("editor-canvas").screenshot();
    const preview = await pixelsFromImage(`data:image/png;base64,${screenshot.toString("base64")}`);
    const exportJob = await post(`/api/editor/projects/${project.id}/exports`, { revision: project.revision });
    let state;
    for (let attempt = 0; attempt < 150; attempt++) {
      const response = await page.request.get(`${base}/api/editor/projects/${project.id}/exports/${exportJob.id}`);
      assert.equal(response.status(), 200); state = await response.json();
      if (["completed", "error", "cancelled"].includes(state.status)) break;
      await delay(200);
    }
    assert.equal(state?.status, "completed", JSON.stringify(state));
    const download = await page.request.get(`${base}${state.url}`); assert.equal(download.status(), 200);
    const exported = await pixelsFromVideo(`data:video/mp4;base64,${(await download.body()).toString("base64")}`);
    for (const [name, counts] of [["preview", preview], ["export", exported]]) {
      assert.ok(counts.blue > 10000, `${scenario.name}: upper blue video must be visible in ${name}: ${JSON.stringify(counts)}`);
      assert.ok(counts[scenario.color] > 300, `${scenario.name}: expected visible ${scenario.color} text in ${name}: ${JSON.stringify(counts)}`);
      assert.equal(Object.entries(counts).filter(([color]) => color !== "blue").sort((a, b) => b[1] - a[1])[0][0], scenario.color,
        `${scenario.name}: the top text color must dominate in ${name}: ${JSON.stringify(counts)}`);
    }
    console.log(`${scenario.name}: preview ${JSON.stringify(preview)}; export ${JSON.stringify(exported)}`);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  for (const child of children.reverse()) await stop(child);
  await rm(temp, { recursive: true, force: true });
}
