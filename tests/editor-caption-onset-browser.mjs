// Caption-pop onset parity regression for a generated VFR WebM fixture.
// Run: node tests/editor-caption-onset-browser.mjs in an isolated worktree.
// Requires Chromium, FFmpeg and OpenCV (cv2) in .venv. No network or private
// media is used. Fixture provenance: worker/tests/fixtures/README.md. This
// verifies a centered ASCII caption and does not prove general text parity.
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const temp = await mkdtemp(path.join(os.tmpdir(), "cutlist-caption-onset-"));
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
  const source = await readFile("worker/tests/fixtures/synthetic-variable-fps.webm");
  const workerPort = await freePort(); let webPort = await freePort();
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
    assert.ok(response.ok(), `${route}: ${response.status()} ${await response.text()}`); return response.json();
  }
  async function previewBox(screenshot) {
    return page.evaluate(async data => {
      const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode();
      const canvas = document.createElement("canvas"); canvas.width = 1280; canvas.height = 720;
      const context = canvas.getContext("2d", {willReadFrequently:true}); context.drawImage(image, 0, 0, 1280, 720);
      const pixels = context.getImageData(0, 0, 1280, 720).data; let l=1280,r=-1,top=720,bottom=-1,count=0,blue=0;
      for (let y=240;y<480;y++) for (let x=250;x<1030;x++) { const i=(y*1280+x)*4, [red,green,b]=pixels.subarray(i,i+3);
        if (red>180 && green>180 && b<100) { l=Math.min(l,x);r=Math.max(r,x);top=Math.min(top,y);bottom=Math.max(bottom,y);count++; }
        if (red<80 && green<80 && b>180) blue++;
      }
      return { l,r,top,bottom,count,blue };
    }, screenshot.toString("base64"));
  }
  for (const scenario of ["normal", "trimmed", "section"]) {
    let project = await post("/api/editor/projects", { name: `Caption onset ${scenario}` });
    project = await post(`/api/editor/projects/${project.id}/assets?name=synthetic.webm`, source, {"Content-Type":"application/octet-stream"});
    const assetId = project.assets[0].id;
    project = await post(`/api/editor/projects/${project.id}/assets/${assetId}/captions`, "WEBVTT\n\n00:00:00.600 --> 00:00:01.500\nMOMENT\n", {"Content-Type":"text/vtt"});
    const clip = {id:"clip",assetId,startFrame:0,sourceInFrame:scenario === "trimmed" ? 20 : 0,durationFrames:45,volume:0,
      transform:{x:.5,y:.5,scale:1},blocks:[{id:"caption",blockId:"caption-pop",version:1,parameters:{color:"#ffff00",size:120,x:.5,y:.5}}]};
    // A one-frame black title splits rendering at frames 20 and 21, without
    // contributing yellow pixels to the central caption region.
    const title={id:"boundary-title",text:"edge",textSize:20,textColor:"#000000",startFrame:20,sourceInFrame:0,durationFrames:1,
      volume:0,transform:{x:.1,y:.1,scale:1},blocks:[]};
    const track=(id,kind,clips)=>({id,name:id,kind,locked:false,hidden:false,muted:false,clips});
    project.tracks=[track("video","video",[clip]),track("text","text",scenario === "section" ? [title] : [])];
    let response=await page.request.put(`${base}/api/editor/projects/${project.id}`,{data:project});
    assert.ok(response.ok(), `save: ${response.status()} ${await response.text()}`); project=await response.json();
    await page.goto(`${base}/editor?project=${project.id}`); await saved();
    const frames=scenario === "trimmed" ? [0,1,2,3,4] : [17,18,19,20,21,22], preview={};
    for (const frame of frames) {
      const slider=page.getByLabel("Preview seek"); await slider.focus(); await slider.press("Home");
      for(let i=0;i<frame;i++) await slider.press("ArrowRight");
      assert.equal(await slider.inputValue(), String(frame));
      await page.waitForFunction(seconds=>{const v=document.querySelector(".edit-canvas video"); return v && v.readyState>=2 && !v.seeking && Math.abs(v.currentTime-seconds)<.02;}, (frame+clip.sourceInFrame)/30);
      if (frame !== 17 || scenario === "trimmed") await page.locator(".edit-caption-preview").waitFor();
      else await page.locator(".edit-caption-preview").waitFor({state:"hidden"});
      await delay(120); preview[frame]=await previewBox(await page.getByTestId("editor-canvas").screenshot());
    }
    const job=await post(`/api/editor/projects/${project.id}/exports`,{revision:project.revision}); let state;
    for(let i=0;i<150;i++){await delay(200); const r=await page.request.get(`${base}/api/editor/projects/${project.id}/exports/${job.id}`); assert.equal(r.status(),200); state=await r.json(); if(["completed","error","cancelled"].includes(state.status)) break;}
    assert.equal(state?.status,"completed",JSON.stringify(state));
    const download=await page.request.get(`${base}${state.url}`); assert.equal(download.status(),200);
    const output=path.join(temp,`${scenario}.mp4`); await writeFile(output,await download.body());
    // Sequential decode avoids Chromium returning stale frames after paused seeks
    // across adjacent render sections; the helper checks FPS and decode order.
    const decoded=JSON.parse(execFileSync(path.resolve(".venv/bin/python"),["tests/editor-caption-onset-decode.py",output,...frames.map(String)],{encoding:"utf8"}));
    for(const frame of frames){const actual=decoded[String(frame)], expected=preview[frame];
      assert.ok(expected.blue>10000 && actual.blue>10000,`${scenario} frame ${frame}: expected synthetic blue background`);
      if(frame===17 && scenario!=="trimmed") {assert.equal(expected.count,0);assert.equal(actual.count,0);continue;}
      assert.ok(expected.count>500 && actual.count>500,`${scenario} frame ${frame}: missing yellow caption`);
      // At 1280x720, 8px is 2px normalized to the 320x180 QA reference.
      for(const edge of ["l","r","top","bottom"]) assert.ok(Math.abs(expected[edge]-actual[edge])<=8,`${scenario} frame ${frame} ${edge}: ${JSON.stringify({expected,actual})}`);
    }
    console.log(`${scenario}: frames ${frames.join(", ")} agree within 2px at 320x180`);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close(); for(const child of children.reverse()) await stop(child);
  await rm(temp,{recursive:true,force:true});
}
