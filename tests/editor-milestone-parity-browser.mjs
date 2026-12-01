// Scoped preview/export comparison: synthetic colors, a cut, zoom, captions and a moved title.
// Uses isolated servers/data; requires Chromium, FFmpeg, and the normal local editor environment.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const temp = await mkdtemp(path.join(os.tmpdir(), "cutlist-milestone-parity-"));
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
  children.push(child); return child;
}
async function waitReady(url, child) {
  for (let attempt = 0; attempt < 300; attempt++) {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(`Test server exited: ${child.log}`);
    try { if ((await fetch(url)).ok) return; } catch { /* Starting. */ }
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
function musicWav() {
  const rate = 16000, count = rate * 3, result = Buffer.alloc(44 + count * 2);
  result.write("RIFF", 0); result.writeUInt32LE(result.length - 8, 4); result.write("WAVEfmt ", 8); result.writeUInt32LE(16, 16); result.writeUInt16LE(1, 20); result.writeUInt16LE(1, 22); result.writeUInt32LE(rate, 24); result.writeUInt32LE(rate * 2, 28); result.writeUInt16LE(2, 32); result.writeUInt16LE(16, 34); result.write("data", 36); result.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++) result.writeInt16LE(Math.round(1200 * Math.sin(i / rate * Math.PI * 2 * 220)), 44 + i * 2);
  return result;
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
  const context = await browser.newContext({ viewport: { width: 1600, height: 1100 } });
  const page = await context.newPage(), errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const saved = () => page.getByRole("status").filter({ hasText: "All changes saved" }).waitFor({ timeout: 20000 });
  const graph = async () => {
    const id = new URL(page.url()).searchParams.get("project"); assert.ok(id);
    const response = await page.request.get(`${base}/api/editor/projects/${id}`); assert.equal(response.status(), 200); return response.json();
  };
  async function range(start, end) {
    await page.getByLabel("Source out seconds", { exact: true }).fill(String(end));
    await page.getByLabel("Source in seconds", { exact: true }).fill(String(start));
  }
  async function seekFrame(frame) {
    const slider = page.getByLabel("Preview seek", { exact: true });
    await slider.focus(); await slider.press("Home");
    for (let i = 0; i < frame; i++) await slider.press("ArrowRight");
    assert.equal(Number(await slider.inputValue()), frame);
  }

  await page.goto(`${base}/editor`); await saved();
  // Real browser-generated synthetic recording: two distinct full-frame colors
  // and a green rectangle that makes 115% zoom detectable at the cut.
  const source = await page.evaluate(async () => {
    const canvas = document.createElement("canvas"); canvas.width = 320; canvas.height = 180;
    const ctx = canvas.getContext("2d"), stream = canvas.captureStream(30), chunks = [];
    const recorder = new MediaRecorder(stream, { mimeType: "video/webm;codecs=vp8" });
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    const finished = new Promise(resolve => { recorder.onstop = resolve; });
    let started = performance.now();
    function paint(now) {
      const elapsed = (now - started) / 1000;
      ctx.fillStyle = elapsed < 2 ? "#a02820" : "#2040a0"; ctx.fillRect(0, 0, 320, 180);
      ctx.fillStyle = "#20d040"; ctx.fillRect(80, 72, 32, 36);
      // Leave ample tail for container timestamp rounding/encoder scheduling.
      if (elapsed < 6.5) requestAnimationFrame(paint); else recorder.stop();
    }
    recorder.start(); requestAnimationFrame(paint); await finished;
    stream.getTracks().forEach(track => track.stop());
    return Array.from(new Uint8Array(await new Blob(chunks, { type: "video/webm" }).arrayBuffer()));
  });
  await page.getByLabel("Import media file", { exact: true }).setInputFiles({ name: "parity.webm", mimeType: "video/webm", buffer: Buffer.from(source) });
  await page.locator(".edit-asset.is-selected").filter({ hasText: "parity.webm" }).waitFor({ timeout: 30000 }); await saved();
  assert.ok((await graph()).assets.find(asset => asset.name === "parity.webm").durationFrames >= 120, "synthetic source must cover both ranges");
  await page.getByLabel("Caption file", { exact: true }).setInputFiles({ name: "parity.srt", mimeType: "application/x-subrip", buffer: Buffer.from("1\n00:00:00,000 --> 00:00:01,800\nRed section\n\n2\n00:00:02,100 --> 00:00:03,700\nBlue section\n") });
  await page.getByRole("status").filter({ hasText: "Captions imported." }).waitFor(); await saved();
  await range(.4, 1.4); await page.locator(".edit-range-drag").dragTo(page.getByTestId("timeline-empty-drop"));
  await range(2.3, 3.3);
  await page.locator(".edit-range-drag").dragTo(page.locator(".edit-track-lane").first(), { targetPosition: { x: 42, y: 36 } });
  const clips = page.locator(".edit-timeline-clip"); assert.equal(await clips.count(), 2);
  await clips.nth(1).dragTo(clips.first()); await saved();
  let project = await graph(), video = project.tracks.find(track => track.kind === "video");
  assert.deepEqual(video.clips.map(clip => [clip.sourceInFrame, clip.startFrame, clip.durationFrames]), [[69, 0, 30], [12, 30, 30]]);
  await clips.first().click();
  await page.getByRole("tab", { name: "Blocks", exact: true }).click();
  await page.locator(".edit-block").filter({ hasText: "Pop captions" }).dragTo(clips.first());
  await page.locator(".edit-block").filter({ hasText: "Punch in" }).dragTo(clips.first());
  await page.getByRole("button", { name: "Add editable text" }).click();
  await page.getByLabel("Text content", { exact: true }).fill("Moved title");
  await page.getByLabel("Clip duration seconds", { exact: true }).fill("2");
  const text = page.getByRole("button", { name: "Canvas Moved title", exact: true }); await text.waitFor();
  const box = await text.boundingBox(); assert.ok(box);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 20, { steps: 8 }); await page.mouse.up();
  const moved = await page.getByLabel("Element horizontal position").inputValue(); assert.notEqual(moved, "50");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  assert.equal(await page.getByLabel("Element horizontal position").inputValue(), "50");
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  assert.equal(await page.getByLabel("Element horizontal position").inputValue(), moved);
  await page.getByRole("tab", { name: "Media", exact: true }).click();
  await page.getByLabel("Import media file", { exact: true }).setInputFiles({ name: "music.wav", mimeType: "audio/wav", buffer: musicWav() });
  await page.locator(".edit-asset.is-selected").filter({ hasText: "music.wav" }).waitFor({ timeout: 30000 });
  await page.locator(".edit-range-drag").click(); await saved();
  await page.reload(); await saved(); project = await graph();
  video = project.tracks.find(track => track.kind === "video");
  const music = project.assets.find(asset => asset.name === "music.wav"); assert.ok(music);
  assert.ok(project.tracks.some(track => track.kind === "audio" && track.clips.some(clip => clip.assetId === music.id)), "the imported music clip is on the timeline");
  assert.deepEqual(video.clips[0].blocks.map(block => block.blockId).sort(), ["caption-pop", "punch-in"]);
  await page.keyboard.press("Escape");
  const images = [];
  for (const frame of [29, 30]) {
    await seekFrame(frame);
    const clip = video.clips.find(item => item.startFrame <= frame && frame < item.startFrame + item.durationFrames);
    const sourceFrame = clip.sourceInFrame + frame - clip.startFrame;
    await page.waitForFunction(({ id, seconds }) => {
      const v = document.querySelector(`[data-preview-clip-id="${id}"] video`);
      return v && v.readyState >= 2 && !v.seeking && Math.abs(v.currentTime - seconds) < .02;
    }, { id: clip.id, seconds: sourceFrame / 30 });
    const caption = page.locator(".edit-caption-preview");
    if (frame === 29) assert.equal(await caption.textContent(), "Blue section");
    else assert.equal(await caption.count(), 0);
    await page.getByRole("button", { name: "Canvas Moved title", exact: true }).waitFor();
    await delay(100); // Let the decoded frame paint before capturing the canvas.
    images.push((await page.getByTestId("editor-canvas").screenshot()).toString("base64"));
  }
  await page.getByRole("button", { name: "Export video" }).click();
  const link = page.getByRole("link", { name: "Download MP4", exact: true }); await link.waitFor({ timeout: 180000 });
  const downloadPromise = page.waitForEvent("download"); await link.click(); const download = await downloadPromise;
  const file = path.join(temp, "export.mp4"); await download.saveAs(file);
  const media = await page.request.get(`${base}${await link.getAttribute("href")}`); assert.equal(media.status(), 200);
  const exportBytes = (await media.body()).toString("base64");
  const measured = await page.evaluate(async ({ images, exportBytes }) => {
    const loadImage = src => new Promise((resolve, reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = reject; image.src = src; });
    const url = `data:video/mp4;base64,${exportBytes}`;
    const audioContext = new AudioContext();
    const audio = await audioContext.decodeAudioData(await (await fetch(url)).arrayBuffer());
    const samples = audio.getChannelData(0); let sum = 0;
    const from = Math.floor(.2 * audio.sampleRate), to = Math.floor(.5 * audio.sampleRate);
    for (let i = from; i < to; i++) sum += samples[i] ** 2;
    const audioRms = Math.sqrt(sum / (to - from)); await audioContext.close();
    const element = document.createElement("video"); element.muted = true; element.src = url;
    await new Promise((resolve, reject) => { element.onloadedmetadata = resolve; element.onerror = reject; });
    const results = [];
    for (let i = 0; i < 2; i++) {
      const target = [29, 30][i] / 30 + .001;
      element.currentTime = target; await new Promise(resolve => { element.onseeked = resolve; });
      if (element.readyState < 2) await new Promise((resolve, reject) => { element.onloadeddata = resolve; element.onerror = reject; });
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (element.seeking || Math.abs(element.currentTime - target) > .02) throw new Error("Export frame did not settle at its requested timestamp");
      const preview = await loadImage(`data:image/png;base64,${images[i]}`);
      const can = document.createElement("canvas"); can.width = 320; can.height = 180; const c = can.getContext("2d", { willReadFrequently: true });
      c.drawImage(preview, 0, 0, 320, 180); const p = c.getImageData(0, 0, 320, 180).data;
      c.clearRect(0, 0, 320, 180); c.drawImage(element, 0, 0, 320, 180); const e = c.getImageData(0, 0, 320, 180).data;
      function rgb(data, x, y) { return [...data.slice((y * 320 + x) * 4, (y * 320 + x) * 4 + 3)]; }
      function box(data, x0, y0, x1, y1) {
        let left = 320, top = 180, right = -1, bottom = -1, count = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const k = (y * 320 + x) * 4;
          if (data[k] > 200 && data[k + 1] > 200 && data[k + 2] > 200) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); count++; }
        } return { left, top, right, bottom, count };
      }
      results.push({ previewBackground: rgb(p, 290, 90), exportBackground: rgb(e, 290, 90), previewZoom: rgb(p, 74, 90), exportZoom: rgb(e, 74, 90), previewTitle: box(p, 80, 15, 250, 70), exportTitle: box(e, 80, 15, 250, 70), previewCaption: box(p, 20, 125, 300, 175), exportCaption: box(e, 20, 125, 300, 175) });
    }
    return { frames: results, audioRms };
  }, { images, exportBytes });
  const compare = measured.frames;
  assert.ok(measured.audioRms > .005, `rendered music must be audible in the synthetic silent source: RMS ${measured.audioRms}`);
  console.log(`Exported music RMS: ${measured.audioRms}`);
  console.log(`Observed frame comparisons: ${JSON.stringify(compare)}`);
  if (process.env.CUTLIST_PARITY_ARTIFACTS) {
    const target = process.env.CUTLIST_PARITY_ARTIFACTS;
    await writeFile(`${target}-preview-29.png`, Buffer.from(images[0], "base64"));
    await writeFile(`${target}-preview-30.png`, Buffer.from(images[1], "base64"));
    await writeFile(`${target}-export.mp4`, Buffer.from(exportBytes, "base64"));
  }
  for (const [index, result] of compare.entries()) {
    // This synthetic green witness differed by 25/255 on the measured system.
    // Allow 32/255 per channel for decoding and lossy rendering variation;
    // separate color and geometry witnesses still detect a wrong cut or zoom.
    for (const [a, b] of [[result.previewBackground, result.exportBackground], [result.previewZoom, result.exportZoom]])
      assert.ok(a.every((channel, k) => Math.abs(channel - b[k]) <= 32), `frame ${[29, 30][index]} RGB discrepancy: ${a} vs ${b}`);
    for (const kind of ["Title", ...(index === 0 ? ["Caption"] : [])]) {
      const a = result[`preview${kind}`], b = result[`export${kind}`];
      assert.ok(a.count > 20 && b.count > 20, `${kind} must be visible in both images`);
      for (const edge of ["left", "top", "right", "bottom"]) assert.ok(Math.abs(a[edge] - b[edge]) <= 2, `${kind} ${edge}: ${a[edge]} vs ${b[edge]}`);
    }
    if (index === 1) assert.ok(result.previewCaption.count < 10 && result.exportCaption.count < 10, "caption ends with first clip");
  }
  assert.ok(compare[0].previewBackground[2] > compare[0].previewBackground[0], "first source range is blue");
  assert.ok(compare[1].previewBackground[0] > compare[1].previewBackground[2], "second source range is red");
  assert.ok(compare[0].previewZoom[1] > compare[0].previewZoom[2] + 40, "zoom expands rectangle across witness point");
  assert.ok(compare[1].previewZoom[0] > compare[1].previewZoom[1] + 40, "unzoomed second clip leaves witness point red");
  assert.ok((compare[0].previewTitle.left + compare[0].previewTitle.right) / 2 > 165, "the title was moved right of center");
  assert.deepEqual(errors, []);
  console.log(`Milestone frame parity passed for synthetic frames 29/30 (RGB tolerance 32/255; text box edge tolerance 2/320 px): ${JSON.stringify(compare)}`);
} finally {
  await browser?.close();
  for (const child of children.reverse()) await stop(child);
  await rm(temp, { recursive: true, force: true });
}
