// Exercise the ordinary editor UI against a running Cutlist instance.
// npm run dev, then node tests/editor-browser.mjs. No route mocks or injected projects.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const base = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000";
try { assert.equal((await fetch(`${base}/editor`)).ok, true); }
catch { console.error(`Cannot reach ${base}/editor. Start npm run dev in another terminal.`); process.exit(1); }
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
const browser = await chromium.launch({ executablePath, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const context = await browser.newContext({ viewport: { width: 1600, height: 1100 } });
let page = await context.newPage();
const errors = [];
page.on("pageerror", error => errors.push(error.message));
mkdirSync("test-results", { recursive: true });
const clips = () => page.locator(".edit-timeline-clip");
const saved = () => page.getByRole("status").filter({ hasText: "All changes saved" }).waitFor({ timeout: 15000 });
async function graph() { const id = new URL(page.url()).searchParams.get("project"); assert.ok(id); return page.request.get(`${base}/api/editor/projects/${id}`).then(response => { assert.equal(response.status(), 200); return response.json(); }); }
async function range(start, end) { // Set out first so the previous in does not constrain it.
  await page.getByLabel("Source out seconds", { exact: true }).fill(String(end));
  await page.getByLabel("Source in seconds", { exact: true }).fill(String(start));
}
async function seekPreview(frame) {
  const slider = page.getByLabel("Preview seek", { exact: true });
  const max = Number(await slider.getAttribute("max")); assert.ok(frame >= 0 && frame <= max);
  // Use the real native range control, then its one-frame keyboard adjustment.
  // This avoids assigning React state or assuming a browser's thumb dimensions.
  const box = await slider.boundingBox(); assert.ok(box);
  await slider.click({ position: { x: Math.max(1, Math.min(box.width - 1, box.width * frame / max)), y: box.height / 2 } });
  let current = Number(await slider.inputValue());
  while (current !== frame) {
    await slider.press(current < frame ? "ArrowRight" : "ArrowLeft");
    const next = Number(await slider.inputValue());
    assert.notEqual(next, current, "the preview seek control advances one project frame"); current = next;
  }
}
async function assertPreviewAt(project, frame) {
  await seekPreview(frame);
  const duration = Math.max(...project.tracks.flatMap(track => track.clips.map(clip => clip.startFrame + clip.durationFrames)));
  const displayFrame = Math.min(frame, duration - 1);
  const expected = project.tracks.filter(track => !track.hidden).flatMap(track => track.clips.filter(clip => clip.startFrame <= displayFrame && displayFrame < clip.startFrame + clip.durationFrames));
  const items = page.locator("[data-preview-clip-id]");
  assert.deepEqual(await items.evaluateAll(nodes => nodes.map(node => node.dataset.previewClipId)), expected.map(clip => clip.id), `preview clips at project frame ${frame}`);
  for (const clip of expected) {
    const sourceFrame = clip.sourceInFrame + displayFrame - clip.startFrame;
    const asset = project.assets.find(asset => asset.id === clip.assetId); assert.ok(asset);
    const item = page.locator(`[data-preview-clip-id="${clip.id}"]`);
    assert.equal(await item.getAttribute("data-source-frame"), String(sourceFrame));
    await page.waitForFunction(({ id, seconds }) => {
      const video = document.querySelector(`[data-preview-clip-id="${id}"] video`);
      return video?.readyState >= 1 && video.paused && Math.abs(video.currentTime - seconds) <= .05;
    }, { id: clip.id, seconds: sourceFrame / 30 });
    const cue = clip.blocks.some(block => block.blockId === "caption-pop") && asset.captions.find(cue => cue.startFrame <= sourceFrame && sourceFrame < cue.endFrame);
    const caption = item.locator(".edit-caption-preview");
    assert.equal(await caption.count(), cue ? 1 : 0, `half-open caption boundary at source frame ${sourceFrame}`);
    if (cue) {
      assert.equal(await caption.textContent(), cue.text);
      assert.equal(await caption.getAttribute("data-caption-start-frame"), String(cue.startFrame));
      assert.equal(await caption.getAttribute("data-caption-end-frame"), String(cue.endFrame));
    }
  }
}
async function assertPreviewBoundaries(project) {
  const frames = new Set([0]);
  for (const clip of project.tracks.flatMap(track => track.clips)) {
    frames.add(clip.startFrame); frames.add(clip.startFrame + clip.durationFrames - 1);
    const asset = project.assets.find(asset => asset.id === clip.assetId); assert.ok(asset);
    for (const cue of asset.captions) for (const sourceFrame of [cue.startFrame - 1, cue.startFrame, cue.endFrame - 1, cue.endFrame]) {
      const offset = sourceFrame - clip.sourceInFrame;
      if (offset >= 0 && offset < clip.durationFrames) frames.add(clip.startFrame + offset);
    }
  }
  for (const frame of [...frames].sort((a, b) => a - b)) await assertPreviewAt(project, frame);
}
async function hoverDrag(source, lane, x, y = 48) {
  await source.scrollIntoViewIfNeeded();
  const start = await source.boundingBox(), target = await lane.boundingBox(); assert.ok(start && target);
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + start.width / 2 + 10, start.y + start.height / 2, { steps: 3 });
  await page.mouse.move(target.x + x, target.y + y, { steps: 12 });
  // Chromium dispatches dragover after moving over a native drop target again.
  await page.mouse.move(target.x + x, target.y + y + 1);
}
async function trimBy(handle, pixels, cancel = false) {
  const box = await handle.boundingBox(); assert.ok(box);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down("Shift"); await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + pixels, box.y + box.height / 2, { steps: 10 });
  if (cancel) await page.keyboard.press("Escape");
  await page.mouse.up(); await page.keyboard.up("Shift");
}
const timings = value => value.tracks.flatMap(track => track.clips.map(clip => [track.id, clip.id, clip.startFrame, clip.sourceInFrame, clip.durationFrames]));
function musicWav() {
  const rate = 16000, count = rate * 8, result = Buffer.alloc(44 + count * 2);
  result.write("RIFF", 0); result.writeUInt32LE(result.length - 8, 4); result.write("WAVEfmt ", 8); result.writeUInt32LE(16, 16); result.writeUInt16LE(1, 20); result.writeUInt16LE(1, 22); result.writeUInt32LE(rate, 24); result.writeUInt32LE(rate * 2, 28); result.writeUInt16LE(2, 32); result.writeUInt16LE(16, 34); result.write("data", 36); result.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++) result.writeInt16LE(Math.round(1200 * Math.sin(i / rate * Math.PI * 2 * 220)), 44 + i * 2);
  return result;
}
try {
  await page.goto(`${base}/editor`);
  await saved();
  await page.getByRole("tab", { name: "Projects", exact: true }).click();
  await page.getByRole("button", { name: "New project" }).click();
  await saved();
  await page.getByLabel("Project name", { exact: true }).fill("Browser editor acceptance");
  await saved();
  await page.getByRole("tab", { name: "Media", exact: true }).click();
  const uploadedFile = path.resolve("public/sample/studio-notes.mp4");
  await page.getByLabel("Import media file", { exact: true }).setInputFiles(uploadedFile);
  await page.locator(".edit-asset.is-selected").filter({ hasText: "studio-notes.mp4" }).waitFor({ timeout: 30000 });
  await saved();
  const imported = await graph(), uploadedAsset = imported.assets.find(asset => asset.name === "studio-notes.mp4");
  assert.ok(uploadedAsset && uploadedAsset.kind === "video");
  const originalResponse = await page.request.get(`${base}${uploadedAsset.url}`);
  assert.equal(originalResponse.status(), 200);
  assert.deepEqual(await originalResponse.body(), readFileSync(uploadedFile), "editor import preserves original video bytes");
  const sourceVideo = page.locator(".edit-source video"); await sourceVideo.waitFor();
  await sourceVideo.evaluate(async video => { video.muted = true; await video.play(); });
  await page.waitForFunction(() => document.querySelector(".edit-source video")?.currentTime > .2);
  await sourceVideo.evaluate(video => video.pause());
  await page.getByLabel("Caption file", { exact: true }).setInputFiles(path.resolve("public/sample/studio-notes.srt"));
  await page.getByRole("status").filter({ hasText: "Captions imported." }).waitFor();
  await saved();
  const captionedAsset = (await graph()).assets.find(asset => asset.id === uploadedAsset.id);
  assert.ok(captionedAsset.captions.some(cue => cue.text.includes("Welcome to Studio Notes")), "matching SRT is attached to the uploaded video");
  await page.getByLabel("Source out seconds", { exact: true }).waitFor();
  await range(5, 9);
  await page.locator(".edit-range-drag").dragTo(page.getByTestId("timeline-empty-drop"));
  await clips().first().waitFor();
  await range(20, 24);
  // Four seconds at initial 42px/second; snap the second source range to the first end.
  await page.locator(".edit-range-drag").dragTo(page.locator(".edit-track-lane").first(), { targetPosition: { x: 168, y: 36 } });
  assert.equal(await clips().count(), 2);
  await clips().nth(1).dragTo(clips().first());
  await saved();
  let current = await graph();
  let videoTrack = current.tracks.find(track => track.kind === "video");
  assert.equal(videoTrack.clips[0].sourceInFrame, 600);
  assert.equal(videoTrack.clips[1].sourceInFrame, 150);
  // Both portions use one immutable source asset.
  assert.equal(videoTrack.clips[0].assetId, videoTrack.clips[1].assetId);

  // Pointer trims change one non-destructive source/timeline interval per gesture.
  const originalTiming = timings(current), firstId = videoTrack.clips[0].id;
  const firstClip = page.locator(`[data-clip-id="${firstId}"]`);
  await trimBy(firstClip.locator(".edit-trim-end"), -42); await saved();
  let trimmed = (await graph()).tracks.flatMap(track => track.clips).find(clip => clip.id === firstId);
  assert.deepEqual([trimmed.startFrame, trimmed.sourceInFrame, trimmed.durationFrames], [0, 600, 90]);
  await page.getByRole("button", { name: "Undo", exact: true }).click(); await saved();
  assert.deepEqual(timings(await graph()), originalTiming, "one undo reverses the entire pointer trim");
  await page.getByRole("button", { name: "Redo", exact: true }).click(); await saved();
  assert.equal((await graph()).tracks.flatMap(track => track.clips).find(clip => clip.id === firstId).durationFrames, 90);
  await page.getByRole("button", { name: "Undo", exact: true }).click(); await saved();
  await trimBy(firstClip.locator(".edit-trim-start"), 42); await saved();
  trimmed = (await graph()).tracks.flatMap(track => track.clips).find(clip => clip.id === firstId);
  assert.deepEqual([trimmed.startFrame, trimmed.sourceInFrame, trimmed.durationFrames], [30, 630, 90]);
  await page.getByRole("button", { name: "Undo", exact: true }).click(); await saved();
  await trimBy(firstClip.locator(".edit-trim-end"), -56, true);
  assert.deepEqual(timings(await graph()), originalTiming, "Escape cancels without committing a trim");
  assert.equal(await page.locator(".is-trimming").count(), 0);
  // A handle press/release beside a snap target must not change the graph.
  await page.locator(".edit-ruler-content").click({ position: { x: 164, y: 12 } });
  await firstClip.locator(".edit-trim-end").click();
  assert.deepEqual(timings(await graph()), originalTiming);
  await firstClip.locator(".edit-trim-end").focus();
  await page.keyboard.press("ArrowLeft"); await saved();
  assert.equal((await graph()).tracks.flatMap(track => track.clips).find(clip => clip.id === firstId).durationFrames, 119);
  await page.getByRole("button", { name: "Undo", exact: true }).click(); await saved();
  const endBox = await firstClip.locator(".edit-trim-end").boundingBox(); assert.ok(endBox);
  await page.mouse.move(endBox.x + endBox.width / 2, endBox.y + endBox.height / 2); await page.mouse.down();
  await page.mouse.move(endBox.x - 42, endBox.y + endBox.height / 2, { steps: 6 });
  await firstClip.locator(".edit-trim-end").dispatchEvent("pointercancel", { pointerId: 1 }); await page.mouse.up();
  assert.deepEqual(timings(await graph()), originalTiming, "pointer cancellation removes listeners before later pointerup");

  // A locked destination shows invalid feedback before drop and disables its trim edges.
  await page.getByRole("button", { name: "Lock Video", exact: true }).click(); await saved();
  assert.equal(await firstClip.locator(".edit-trim-end").isDisabled(), true);
  await hoverDrag(page.locator(".edit-range-drag"), page.locator(".edit-track-lane").first(), 420);
  await page.locator('.edit-track-lane[data-drop-valid="false"]').waitFor();
  assert.match(await page.locator(".edit-timeline-feedback").textContent(), /Unlock/);
  await page.keyboard.press("Escape"); await page.mouse.up();
  assert.deepEqual(timings(await graph()), originalTiming);
  await page.getByRole("button", { name: "Unlock Video", exact: true }).click(); await saved();

  await clips().first().click();
  await page.getByRole("tab", { name: "Blocks", exact: true }).click();
  await page.locator(".edit-block").filter({ hasText: "Pop captions" }).dragTo(clips().first());
  await page.locator(".edit-block").filter({ hasText: "Punch in" }).dragTo(clips().first());
  await saved();
  current = await graph(); videoTrack = current.tracks.find(track => track.kind === "video");
  assert.deepEqual(videoTrack.clips[0].blocks.map(block => block.blockId).sort(), ["caption-pop", "punch-in"]);

  // Copy the selected clip, including its editable blocks, into an empty range.
  const copiedSource = structuredClone(videoTrack.clips[0]);
  await page.locator(`[data-clip-id="${copiedSource.id}"]`).click();
  await page.getByRole("button", { name: "Copy selected clip", exact: true }).click();
  const inputCopyPrevented = await page.getByLabel("Project name", { exact: true }).evaluate(input => {
    const event = new KeyboardEvent("keydown", { key: "c", ctrlKey: true, bubbles: true, cancelable: true });
    input.dispatchEvent(event); return event.defaultPrevented;
  });
  assert.equal(inputCopyPrevented, false, "text fields retain ordinary clipboard shortcuts");
  const projectName = page.getByLabel("Project name", { exact: true });
  await projectName.selectText(); await page.keyboard.press("Control+c"); await page.keyboard.press("Control+v");
  assert.equal(await projectName.inputValue(), "Browser editor acceptance", "native text copy and paste work while the editor clipboard is populated");
  await saved();
  await page.getByRole("button", { name: "Go to end", exact: true }).click();
  await page.keyboard.press("Control+v"); await saved();
  let copiedGraph = await graph();
  let pasted = copiedGraph.tracks.flatMap(track => track.clips).find(clip => !videoTrack.clips.some(original => original.id === clip.id));
  assert.ok(pasted); assert.equal(pasted.startFrame, 240);
  assert.deepEqual([pasted.assetId, pasted.sourceInFrame, pasted.durationFrames], [copiedSource.assetId, copiedSource.sourceInFrame, copiedSource.durationFrames]);
  assert.deepEqual(pasted.blocks.map(block => block.blockId), copiedSource.blocks.map(block => block.blockId));
  assert.ok(pasted.blocks.every(block => !copiedSource.blocks.some(original => original.id === block.id)));
  assert.equal(await page.locator(`[data-clip-id="${pasted.id}"]`).evaluate(node => node.classList.contains("is-selected")), true);
  await page.getByRole("button", { name: "Undo", exact: true }).click(); await saved();
  assert.deepEqual(timings(await graph()), timings(current), "one undo removes the pasted clip");
  assert.equal(await page.getByRole("button", { name: "Copy selected clip", exact: true }).isDisabled(), true);
  await page.evaluate(() => {
    window.__copyAfterUndoPrevented = null;
    function observe(event) {
      if (event.key.toLowerCase() !== "c" || !event.ctrlKey) return;
      window.__copyAfterUndoPrevented = event.defaultPrevented;
      window.removeEventListener("keydown", observe);
    }
    window.addEventListener("keydown", observe);
  });
  await page.keyboard.press("Control+c");
  assert.equal(await page.evaluate(() => window.__copyAfterUndoPrevented), false, "copy after undo retains the native shortcut when no clip exists");
  assert.equal(await page.locator(".edit-error[role=alert]").count(), 0);
  await page.getByRole("button", { name: "Redo", exact: true }).click(); await saved();
  assert.ok((await graph()).tracks.flatMap(track => track.clips).some(clip => clip.id === pasted.id));
  await page.getByRole("button", { name: "Undo", exact: true }).click(); await saved();

  // Keyboard copy and button paste also work, and an overlap leaves selection intact.
  await page.locator(`[data-clip-id="${copiedSource.id}"]`).click();
  await page.keyboard.press("Control+c");
  await seekPreview(copiedSource.startFrame);
  await page.getByRole("button", { name: "Paste clip at playhead", exact: true }).click();
  assert.match(await page.locator(".edit-error[role=alert]").textContent(), /cannot overlap/);
  assert.equal(await page.locator(`[data-clip-id="${copiedSource.id}"]`).evaluate(node => node.classList.contains("is-selected")), true);
  assert.deepEqual(timings(await graph()), timings(current));
  await page.getByRole("button", { name: "Dismiss error", exact: true }).click();
  await page.getByRole("button", { name: "Go to end", exact: true }).click();
  await page.getByRole("button", { name: "Paste clip at playhead", exact: true }).click(); await saved();
  copiedGraph = await graph(); pasted = copiedGraph.tracks.flatMap(track => track.clips).find(clip => !videoTrack.clips.some(original => original.id === clip.id));
  assert.ok(pasted); assert.equal(pasted.startFrame, 240);
  await page.getByRole("button", { name: "Undo", exact: true }).click(); await saved();
  await page.getByRole("button", { name: "Go to start", exact: true }).click();

  await page.getByRole("tab", { name: "Media", exact: true }).click();
  await page.getByLabel("Import media file", { exact: true }).setInputFiles({ name: "test-music.wav", mimeType: "audio/wav", buffer: musicWav() });
  await page.locator(".edit-asset.is-selected").filter({ hasText: "test-music.wav" }).waitFor({ timeout: 30000 });
  await page.locator(".edit-range-drag").click();
  await saved();
  current = await graph(); assert.ok(current.tracks.some(track => track.kind === "audio" && track.clips.length === 1));
  // Validate drop compatibility, actual-duration ghosts, free placement and cancellation.
  const beforeGestures = timings(current);
  await page.locator(".edit-asset").first().click(); await range(5, 9);
  const audioLane = page.locator(`.edit-track-lane[data-track-id="${current.tracks.find(track => track.kind === "audio").id}"]`);
  await audioLane.evaluate(node => node.scrollIntoView({ block: "nearest", inline: "nearest" }));
  await hoverDrag(page.locator(".edit-range-drag"), audioLane, 340);
  assert.equal(await audioLane.getAttribute("data-drop-valid"), "false");
  assert.match(await page.locator(".edit-timeline-feedback").textContent(), /video track/);
  await page.keyboard.press("Escape"); await page.mouse.up();
  assert.deepEqual(timings(await graph()), beforeGestures);
  await page.getByRole("button", { name: "Add video track", exact: true }).click(); await saved();
  const overlayLane = page.locator(".edit-track-lane").last();
  await page.locator(".edit-timeline-scroll").evaluate(node => { node.scrollTop = node.scrollHeight; node.scrollLeft = 0; });
  await hoverDrag(page.locator(".edit-range-drag"), overlayLane, 420);
  const ghost = page.getByTestId("timeline-drop-ghost"); await ghost.waitFor();
  assert.equal(await overlayLane.getAttribute("data-drop-valid"), "true");
  assert.ok(Math.abs((await ghost.boundingBox()).width - 168) <= 2, "four-second ghost uses four seconds of timeline width");
  const ghostLeft = await ghost.evaluate(node => parseFloat(node.style.left));
  await page.mouse.up(); await saved();
  let placed = (await graph()).tracks.at(-1).clips[0];
  assert.equal(placed.durationFrames, 120); assert.ok(Math.abs(placed.startFrame / 30 * 42 - ghostLeft) <= 1);
  await page.getByRole("button", { name: "Undo", exact: true }).click(); await saved();
  assert.deepEqual(timings(await graph()), beforeGestures);
  await page.getByRole("button", { name: "Redo", exact: true }).click(); await saved();
  assert.equal((await graph()).tracks.at(-1).clips[0].id, placed.id);
  await page.getByRole("button", { name: "Undo", exact: true }).click(); await saved();

  // External MIME data is checked on drop, never trusted by a TypeScript cast.
  const sampleAsset = (await graph()).assets.find(asset => asset.kind === "video");
  await overlayLane.evaluate((lane, asset) => {
    const transfer = new DataTransfer(); transfer.setData("application/x-cutlist-edit", JSON.stringify({ type: "asset", assetId: asset.id, sourceInFrame: asset.durationFrames - 1, durationFrames: 2 }));
    const rect = lane.getBoundingClientRect(); lane.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer, clientX: rect.left + 400, clientY: rect.top + 40 }));
  }, sampleAsset);
  assert.match(await page.locator(".edit-error[role=alert]").textContent(), /past the recording/);
  assert.deepEqual(timings(await graph()), beforeGestures);
  await page.getByRole("button", { name: "Dismiss error", exact: true }).click();
  // A cancelled native session cannot route its remaining payload through the canvas.
  await page.evaluate(() => {
    const source = document.querySelector(".edit-range-drag"), transfer = new DataTransfer();
    source.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: transfer }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    document.querySelector('[data-testid="editor-canvas"]').dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));
    source.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: transfer }));
  });
  assert.deepEqual(timings(await graph()), beforeGestures);

  await page.getByLabel("Timeline zoom", { exact: true }).focus(); await page.keyboard.press("End");
  await page.locator(".edit-timeline-scroll").evaluate(node => { node.scrollTop = node.scrollHeight; node.scrollLeft = 0; });
  const scrollBox = await page.locator(".edit-timeline-scroll").boundingBox(), laneBox = await overlayLane.boundingBox(); assert.ok(scrollBox && laneBox);
  // Chromium can continue its own drag-edge scroll briefly after mouseup. Count
  // JavaScript writes separately so this checks Cutlist's animation cleanup.
  await page.evaluate(() => {
    const node = document.querySelector(".edit-timeline-scroll");
    const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, "scrollLeft");
    window.__timelineAutoScrollWrites = 0;
    Object.defineProperty(node, "scrollLeft", { configurable: true,
      get() { return descriptor.get.call(this); },
      set(value) { window.__timelineAutoScrollWrites++; descriptor.set.call(this, value); }
    });
  });
  await hoverDrag(page.locator(".edit-range-drag"), overlayLane, scrollBox.x + scrollBox.width - laneBox.x - 5);
  await ghost.waitFor();
  // Scroll may already exceed 80px before the ghost appears, and React can
  // commit the refreshed preview after the scroll event. Wait for the actual
  // visual relationship: the asset's start follows the stationary pointer.
  // Snapping can move it by up to 8px, plus a few pixels of frame rounding.
  await page.waitForFunction(pointerX => {
    const scroller = document.querySelector(".edit-timeline-scroll");
    const preview = document.querySelector('[data-testid="timeline-drop-ghost"]');
    return scroller && preview && scroller.scrollLeft > 80 && Math.abs(preview.getBoundingClientRect().left - pointerX) <= 12;
  }, scrollBox.x + scrollBox.width - 5, { polling: 50 });
  const alignedScroll = await page.locator(".edit-timeline-scroll").evaluate(node => node.scrollLeft);
  // Require another movement after the first aligned render so a frozen ghost
  // cannot pass simply because the initial preview appeared after scrolling.
  await page.waitForFunction(({ pointerX, alignedScroll }) => {
    const scroller = document.querySelector(".edit-timeline-scroll");
    const preview = document.querySelector('[data-testid="timeline-drop-ghost"]');
    return scroller && preview && scroller.scrollLeft >= alignedScroll + 80 && Math.abs(preview.getBoundingClientRect().left - pointerX) <= 12;
  }, { pointerX: scrollBox.x + scrollBox.width - 5, alignedScroll }, { polling: 50 });
  await page.keyboard.press("Escape"); await page.mouse.up();
  assert.equal(await ghost.count(), 0);
  const stoppedWrites = await page.evaluate(() => window.__timelineAutoScrollWrites);
  assert.ok(stoppedWrites > 0, "Cutlist autoscroll performed writes during the gesture");
  await page.waitForTimeout(120);
  assert.equal(await page.evaluate(() => window.__timelineAutoScrollWrites), stoppedWrites, "cancellation stops Cutlist's autoscroll animation");
  assert.deepEqual(timings(await graph()), beforeGestures);
  await page.mouse.move(scrollBox.x + scrollBox.width / 2, scrollBox.y - 10);
  await page.locator(".edit-timeline-scroll").evaluate(node => { delete node.scrollLeft; node.scrollLeft = 0; node.scrollTop = 0; });
  current = await graph();
  // Two native file drops in the same event turn must not start overlapping
  // asset requests before React has displayed its busy state. Use real uploads.
  const assetsBeforeDrops = current.assets.length;
  await page.evaluate(bytes => {
    const zone = document.querySelector(".edit-import-zone");
    for (let i = 0; i < 2; i++) {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array(bytes)], "drop-test.wav", { type: "audio/wav" }));
      zone.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));
    }
  }, Array.from(musicWav()));
  await page.locator(".edit-asset.is-selected").filter({ hasText: "drop-test.wav" }).waitFor({ timeout: 30000 });
  current = await graph();
  assert.equal(current.assets.length, assetsBeforeDrops + 1);
  assert.equal(current.assets.filter(asset => asset.name === "drop-test.wav").length, 1);
  await page.getByRole("tab", { name: "Blocks", exact: true }).click();
  await page.getByRole("button", { name: "Add editable text", exact: false }).click();
  await page.getByLabel("Text content", { exact: true }).fill("An editable title");
  await page.getByLabel("Preview seek", { exact: true }).focus(); await page.getByLabel("Preview seek", { exact: true }).press("Home");
  const text = page.getByRole("button", { name: "Canvas An editable title", exact: true });
  await text.waitFor();
  const box = await text.boundingBox(); assert.ok(box);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 45, box.y + box.height / 2 + 20, { steps: 10 }); await page.mouse.up();
  const moved = await page.getByLabel("Element horizontal position", { exact: true }).inputValue(); assert.notEqual(moved, "50");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  assert.equal(await page.getByLabel("Element horizontal position", { exact: true }).inputValue(), "50");
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  assert.equal(await page.getByLabel("Element horizontal position", { exact: true }).inputValue(), moved);
  const resize = page.getByLabel("Resize selected canvas element", { exact: true }); const corner = await resize.boundingBox(); assert.ok(corner);
  await page.mouse.move(corner.x + 5, corner.y + 5); await page.mouse.down(); await page.mouse.move(corner.x + 45, corner.y + 5, { steps: 8 }); await page.mouse.up();
  assert.ok(Number(await page.getByLabel("Element scale percent", { exact: true }).inputValue()) > 100);
  await saved();
  // Opening the current project immediately after an edit must save before GET.
  await page.getByLabel("Project name", { exact: true }).fill("Save before reopening");
  await page.getByRole("tab", { name: "Projects", exact: true }).click();
  await page.locator(".edit-project-list > button.is-selected").click();
  await saved();
  assert.equal(await page.getByLabel("Project name", { exact: true }).inputValue(), "Save before reopening");
  // Crash-style reload before autosave: recovery is a required decision and
  // cannot be overwritten by editing the saved graph while the banner is open.
  await page.getByLabel("Project name", { exact: true }).fill("Recovered browser acceptance");
  await page.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith("cutlist.editor.draft.") && localStorage.getItem(key)?.includes("Recovered browser acceptance")));
  page.once("dialog", dialog => dialog.accept());
  await page.reload();
  await page.getByRole("button", { name: "Recover draft", exact: true }).waitFor();
  assert.equal(await page.getByLabel("Project name", { exact: true }).isDisabled(), true);
  await page.getByRole("button", { name: "Recover draft", exact: true }).click();
  assert.equal(await page.getByLabel("Project name", { exact: true }).inputValue(), "Recovered browser acceptance");
  await saved();
  // A genuine second-tab revision conflict followed by a failed reload must
  // preserve the current dirty draft. This uses browser offline mode, no mocks.
  const conflictId = (await graph()).id;
  const otherTab = await page.context().newPage();
  await otherTab.goto(`${base}/editor?project=${conflictId}`);
  await otherTab.getByRole("status").filter({ hasText: "All changes saved" }).waitFor();
  await otherTab.getByLabel("Project name", { exact: true }).fill("Saved by another tab");
  await otherTab.getByRole("status").filter({ hasText: "All changes saved" }).waitFor();
  await otherTab.close();
  await page.getByLabel("Project name", { exact: true }).fill("Preserve my conflict draft");
  const reloadConflict = page.getByRole("button", { name: "Download draft & reload saved project", exact: true });
  await reloadConflict.waitFor({ timeout: 15000 });
  await page.context().setOffline(true);
  try {
    await reloadConflict.click();
    await page.getByRole("alert").filter({ hasText: "Your unsaved draft is still open" }).waitFor();
    assert.equal(await page.getByLabel("Project name", { exact: true }).inputValue(), "Preserve my conflict draft");
    assert.equal(await page.getByLabel("Project name", { exact: true }).isDisabled(), false);
  } finally { await page.context().setOffline(false); }
  await reloadConflict.click();
  await page.getByRole("button", { name: "Keep saved version", exact: true }).click();
  assert.equal(await page.getByLabel("Project name", { exact: true }).inputValue(), "Saved by another tab");
  await saved();
  const beforeReload = await graph();
  await page.screenshot({ path: "test-results/editor-light.png", fullPage: true });
  await page.getByRole("button", { name: "Dark", exact: true }).click();
  await page.screenshot({ path: "test-results/editor-dark.png", fullPage: true });
  await page.reload(); await saved(); assert.deepEqual(await graph(), beforeReload);
  // A fresh page in the same browser context must recover the durable project,
  // not rely on React state from a reload of the original editor page.
  const closedPage = page;
  await closedPage.close(); assert.equal(closedPage.isClosed(), true);
  page = await context.newPage(); page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${base}/editor?project=${encodeURIComponent(beforeReload.id)}`);
  await saved(); assert.deepEqual(await graph(), beforeReload, "a newly opened editor page restores the saved project graph");
  assert.equal(await clips().count(), 4);
  const sourcePreview = await page.locator(".edit-source video").elementHandle();
  assert.ok(sourcePreview);
  await sourcePreview.evaluate(async video => { video.muted = true; await video.play(); });
  await page.getByRole("button", { name: "Library", exact: false }).click();
  assert.equal(await sourcePreview.evaluate(video => video.paused), true, "collapsing the library pauses its detached source player");
  await page.getByRole("button", { name: "Library", exact: false }).click();
  await page.locator(".edit-source video").evaluate(async video => { video.muted = true; await video.play(); });
  await page.getByRole("button", { name: "Play timeline", exact: true }).click();
  assert.equal(await page.locator(".edit-source video").evaluate(video => video.paused), true, "timeline playback pauses source audio");
  await page.waitForFunction(() => document.querySelector(".edit-transport output")?.textContent?.startsWith("00:01"), null, { timeout: 5000 });
  await page.getByRole("button", { name: "Pause timeline", exact: true }).click();
  await page.getByRole("button", { name: "Go to end", exact: true }).click();
  assert.ok(await page.getByRole("button", { name: "Play timeline", exact: true }).isVisible());

  await page.getByRole("button", { name: "Export video", exact: false }).click();
  const link = page.getByRole("link", { name: "Download MP4", exact: true });
  await link.waitFor({ timeout: 180000 });
  const pendingDownload = page.waitForEvent("download"); await link.click(); const download = await pendingDownload;
  const output = "test-results/editor-acceptance.mp4"; await download.saveAs(output); assert.ok(statSync(output).size > 1000);
  const metadata = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", output], { encoding: "utf8" }));
  const expectedFrames = Math.max(...beforeReload.tracks.flatMap(track => track.clips.map(clip => clip.startFrame + clip.durationFrames)));
  assert.ok(Math.abs(Number(metadata.format.duration) - expectedFrames / 30) <= .1);
  assert.ok(metadata.streams.some(stream => stream.codec_type === "video"));
  assert.ok(metadata.streams.some(stream => stream.codec_type === "audio"));
  // A different cookie workspace must not see the saved project or its media.
  const outsider = await browser.newContext(); const outsiderPage = await outsider.newPage(); await outsiderPage.goto(`${base}/editor`);
  assert.equal((await outsider.request.get(`${base}/api/editor/projects/${beforeReload.id}`)).status(), 404);
  assert.equal((await outsider.request.get(base + beforeReload.assets[0].url)).status(), 404);
  await outsider.close();

  // Reuse the real sample in distinct and repeated source regions. All graph
  // changes go through editor controls; API requests only inspect saved results.
  await page.getByRole("tab", { name: "Projects", exact: true }).click();
  await page.getByRole("button", { name: "New project" }).click(); await saved();
  await page.getByLabel("Project name", { exact: true }).fill("Indexed preview acceptance");
  await page.getByRole("tab", { name: "Media", exact: true }).click();
  await page.getByRole("button", { name: "Load sample", exact: true }).click();
  await page.locator(".edit-source video").waitFor();
  await range(0, 10); await page.locator(".edit-range-drag").click();
  await clips().first().click();
  await page.getByRole("tab", { name: "Blocks", exact: true }).click();
  const applyCaptions = page.locator(".edit-block").filter({ hasText: "Pop captions" }).getByRole("button", { name: "Apply to selected clip", exact: true });
  await applyCaptions.click();
  await page.getByRole("tab", { name: "Media", exact: true }).click();
  await range(18, 26); await page.locator(".edit-range-drag").click();
  await clips().nth(1).click();
  await page.getByRole("tab", { name: "Blocks", exact: true }).click(); await applyCaptions.click();
  await clips().first().click(); await page.getByRole("button", { name: "Duplicate", exact: true }).click(); await saved();
  const previewGraph = await graph(), previewClips = previewGraph.tracks.flatMap(track => track.clips);
  assert.deepEqual(previewClips.map(clip => [clip.startFrame, clip.sourceInFrame, clip.durationFrames]), [[0, 0, 300], [300, 0, 300], [600, 540, 240]]);
  assert.equal(new Set(previewClips.map(clip => clip.assetId)).size, 1);
  await assertPreviewBoundaries(previewGraph);
  await assertPreviewAt(previewGraph, 30);
  const retainedVideo = await page.locator(`[data-preview-clip-id="${previewClips[0].id}"] video`).elementHandle(); assert.ok(retainedVideo);
  await assertPreviewAt(previewGraph, 31);
  assert.equal(await retainedVideo.evaluate((node, id) => node.isConnected && node === document.querySelector(`[data-preview-clip-id="${id}"] video`), previewClips[0].id), true, "in-clip seeking retains the real native media node");

  // A source trim replaces graph references while retaining the same clip ID.
  // Undo/redo and a real saved reopen must refresh both interval and cue lookup.
  await page.locator(`[data-clip-id="${previewClips[0].id}"]`).click();
  await page.getByLabel("Clip source in seconds", { exact: true }).fill("1"); await saved();
  const editedPreviewGraph = await graph();
  assert.equal(editedPreviewGraph.tracks[0].clips[0].sourceInFrame, 30);
  assert.deepEqual(editedPreviewGraph.assets, previewGraph.assets, "source trimming preserves original asset and caption metadata");
  await assertPreviewBoundaries(editedPreviewGraph);
  await page.getByRole("button", { name: "Undo", exact: true }).click(); await saved();
  const undonePreviewGraph = await graph(); assert.deepEqual(timings(undonePreviewGraph), timings(previewGraph));
  await assertPreviewBoundaries(undonePreviewGraph);
  await page.getByRole("button", { name: "Redo", exact: true }).click(); await saved();
  const reopenedPreviewGraph = await graph(); assert.deepEqual(timings(reopenedPreviewGraph), timings(editedPreviewGraph));
  await page.reload(); await saved(); assert.deepEqual(await graph(), reopenedPreviewGraph);
  await assertPreviewBoundaries(reopenedPreviewGraph);
  await assertPreviewAt(reopenedPreviewGraph, 840); // Existing transport holds the last supported frame at end.

  // Import real overlapping SRT cues through the ordinary caption input. Read
  // persisted cue order back; the parser, not this test, owns that source order.
  await page.getByRole("tab", { name: "Media", exact: true }).click();
  const captionResponse = page.waitForResponse(response => response.request().method() === "POST" && response.url().includes(`/assets/${previewGraph.assets[0].id}/captions`));
  await page.getByLabel("Caption file", { exact: true }).setInputFiles({
    name: "overlapping-captions.srt", mimeType: "application/x-subrip",
    buffer: Buffer.from("1\n00:00:01,000 --> 00:00:03,000\nFirst overlapping cue\n\n2\n00:00:00,000 --> 00:00:04,000\nSecond overlapping cue\n\n3\n00:00:01,000 --> 00:00:02,000\nTied overlapping cue\n"),
  });
  assert.equal((await captionResponse).status(), 200);
  await page.getByRole("status").filter({ hasText: "Captions imported. Drop the Animated captions block onto a video clip." }).waitFor();
  await saved();
  const overlappingGraph = await graph();
  assert.equal(overlappingGraph.assets[0].captions.length, 3);
  await assertPreviewBoundaries(overlappingGraph);
  await page.reload(); await saved();
  assert.deepEqual((await graph()).assets, overlappingGraph.assets);
  await assertPreviewBoundaries(overlappingGraph);

  // Build a long project through ordinary UI commands; do not inject a graph.
  // Repeating a ~two-minute source 32 times tests distant viewport navigation
  // without requiring an hour-long media fixture or exporting an hour of video.
  await page.getByRole("tab", { name: "Projects", exact: true }).click();
  await page.getByRole("button", { name: "New project" }).click(); await saved();
  await page.getByLabel("Project name", { exact: true }).fill("Long timeline viewport acceptance");
  await page.getByRole("tab", { name: "Media", exact: true }).click();
  await page.getByRole("button", { name: "Load sample", exact: true }).click();
  await page.locator(".edit-source video").waitFor();
  const longAsset = (await graph()).assets.find(asset => asset.kind === "video"); assert.ok(longAsset);
  await range(0, longAsset.durationFrames / 30);
  await page.locator(".edit-range-drag").click();
  await clips().first().click();
  for (let repeat = 1; repeat < 32; repeat++) await page.getByRole("button", { name: "Duplicate", exact: true }).click();
  await saved();
  const longGraph = await graph(), longClips = longGraph.tracks.flatMap(track => track.clips).sort((a, b) => a.startFrame - b.startFrame);
  assert.equal(longClips.length, 32);
  const longDuration = longClips.at(-1).startFrame + longClips.at(-1).durationFrames;
  assert.ok(longDuration > 30 * 60 * 30, "normal UI creates more than thirty minutes of timeline footage");
  const scroller = page.locator(".edit-timeline-scroll"), ruler = page.locator("[data-ruler-frame]");
  const firstLongId = longClips[0].id, lastLongId = longClips.at(-1).id;
  assert.equal(await page.locator(`[data-clip-id="${lastLongId}"]`).count(), 0, "distant unselected clip is culled");
  assert.ok(await clips().count() < longClips.length, "DOM contains the viewport instead of every clip");
  assert.ok(await ruler.count() < 40, "ruler tick count follows desktop viewport size");

  await page.getByRole("button", { name: "Go to end", exact: true }).click();
  await page.locator(`[data-clip-id="${lastLongId}"]`).waitFor();
  assert.equal(await page.locator(`[data-clip-id="${firstLongId}"]`).count(), 1, "selected clip stays mounted outside the viewport");
  await page.waitForFunction(() => Number(document.querySelector(".edit-timeline-scroll").dataset.visibleStartFrame) > 10000);
  assert.ok(await ruler.count() < 40);
  const pinnedFocus = await page.locator(`[data-clip-id="${lastLongId}"]`).elementHandle(); assert.ok(pinnedFocus);
  await pinnedFocus.focus();
  await scroller.evaluate(node => { node.scrollLeft = 0; });
  await page.waitForFunction(() => document.querySelector(".edit-timeline-scroll").dataset.visibleStartFrame === "0");
  assert.equal(await pinnedFocus.evaluate(node => node.isConnected && node === document.activeElement), true, "scroll preserves an offscreen focused clip node");
  await page.getByRole("button", { name: "Go to start", exact: true }).click();
  await page.waitForFunction(id => !document.querySelector(`[data-clip-id="${id}"]`), lastLongId);

  await page.getByRole("button", { name: "Go to end", exact: true }).click();
  await scroller.evaluate(node => { node.scrollLeft = 0; });
  await page.waitForFunction(() => document.querySelector(".edit-timeline-scroll").dataset.visibleStartFrame === "0");
  await page.getByRole("button", { name: "Show playhead", exact: true }).focus(); await page.keyboard.press("Space");
  assert.equal(await page.getByRole("button", { name: "Play timeline", exact: true }).count(), 1, "Space activates the focused Show playhead button without starting playback");
  await page.locator(`[data-clip-id="${lastLongId}"]`).waitFor();
  const revealed = await scroller.evaluate(node => {
    const playhead = node.querySelector(".edit-ruler .edit-playhead").getBoundingClientRect(), rect = node.getBoundingClientRect();
    return playhead.left >= rect.left + 150 && playhead.left <= rect.right;
  });
  assert.equal(revealed, true, "Show playhead exposes the distant current frame");

  await scroller.evaluate(node => { node.scrollLeft = (node.scrollWidth - node.clientWidth) / 2; });
  await page.waitForTimeout(40);
  const beforeZoom = await scroller.evaluate(node => ({ scrollLeft: node.scrollLeft, width: node.clientWidth }));
  const oldZoom = Number(await page.getByLabel("Timeline zoom", { exact: true }).inputValue());
  const centerSeconds = (beforeZoom.scrollLeft + (beforeZoom.width - 150) / 2) / oldZoom;
  await page.getByLabel("Timeline zoom", { exact: true }).focus(); await page.keyboard.press("Home");
  await page.waitForFunction(() => document.querySelector('[aria-label="Timeline zoom"]').value === "8");
  const afterZoom = await scroller.evaluate(node => ({ scrollLeft: node.scrollLeft, width: node.clientWidth }));
  assert.ok(Math.abs((afterZoom.scrollLeft + (afterZoom.width - 150) / 2) / 8 - centerSeconds) <= 1 / 8, "zoom preserves time at the viewport center within one pixel");
  assert.ok(await ruler.count() < 40);

  // Keep the genuine native drag source alive while its source time scrolls out.
  await page.getByRole("button", { name: "Go to end", exact: true }).click();
  const dragged = await page.locator(`[data-clip-id="${lastLongId}"]`).elementHandle(); assert.ok(dragged);
  const dragScrollerBox = await scroller.boundingBox(), dragClipBox = await dragged.boundingBox(); assert.ok(dragScrollerBox && dragClipBox);
  const dragX = Math.min(Math.max(dragScrollerBox.x + 190, dragClipBox.x + 30), dragScrollerBox.x + dragScrollerBox.width - 50, dragClipBox.x + dragClipBox.width - 30), dragY = dragClipBox.y + dragClipBox.height / 2;
  await page.mouse.move(dragX, dragY); await page.mouse.down(); await page.mouse.move(dragX + 20, dragY, { steps: 5 });
  await scroller.evaluate(node => { node.scrollLeft = 0; });
  await page.waitForFunction(() => document.querySelector(".edit-timeline-scroll").dataset.visibleStartFrame === "0");
  assert.equal(await dragged.evaluate(node => node.isConnected), true, "active native drag source survives viewport culling");
  await page.keyboard.press("Escape"); await page.mouse.up();
  await page.getByRole("button", { name: "Go to start", exact: true }).click();
  await page.waitForFunction(id => !document.querySelector(`[data-clip-id="${id}"]`), lastLongId);
  assert.deepEqual(await graph(), longGraph, "scroll, zoom, reveal and cancelled drag never change the saved project graph");
  assert.deepEqual(errors, []);
  console.log("Editor acceptance passed: normal UI sample import, source-range drag/reorder/reuse, pointer/keyboard trim and cancellation, lock/compatibility feedback, duration ghosts, malformed drop rejection, autoscroll cleanup, caption and zoom blocks, music, repeated-drop isolation, canvas move/resize, undo/redo, save/reopen, conflict/offline recovery, exclusive playback, MP4 export, workspace isolation, indexed source/caption preview boundaries across edit/undo/reopen, retained native media nodes, long timeline culling, bounded ruler, distant reveal, center-preserving zoom, focus/selection/drag pinning and graph immutability during viewport navigation.");
} finally { await browser.close(); }
