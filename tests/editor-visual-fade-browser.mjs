// Isolated visual-fade preview/export regression. Run with Node, Playwright,
// Chromium, local .venv dependencies, FFmpeg and FFprobe installed. Uses only
// the generated fixture documented in worker/tests/fixtures/README.md.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const temp = await mkdtemp(path.join(os.tmpdir(), 'cutlist-visual-fade-'));
const children = [];
let browser;
async function port() {
  const socket = net.createServer();
  await new Promise((resolve, reject) => { socket.once('error', reject); socket.listen(0, '127.0.0.1', resolve); });
  const result = socket.address().port;
  await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
  return result;
}
function launch(command, args, env) {
  const child = spawn(command, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.log = ''; child.on('error', error => { child.spawnError = error; });
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { child.log = (child.log + chunk).slice(-12000); });
  children.push(child); return child;
}
async function ready(url, child) {
  for (let i = 0; i < 300; i++) {
    if (child.spawnError) throw child.spawnError;
    if (child.exitCode !== null || child.signalCode !== null) throw Error(`Test server exited: ${child.log}`);
    try { if ((await fetch(url)).ok) return; } catch { /* Starting. */ }
    await delay(200);
  }
  throw Error(`Test server did not start: ${child.log}`);
}
async function stop(child) {
  if (child.spawnError || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise(resolve => child.once('exit', resolve));
  child.kill('SIGTERM'); await Promise.race([exited, delay(5000)]);
  if (child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await exited; }
}
function measure(rgb) {
  assert.equal(rgb.length, 1280 * 720 * 3);
  const at = (x,y) => [...rgb.subarray((y * 1280 + x) * 3, (y * 1280 + x) * 3 + 3)];
  let yellow = 0;
  for (let y = 535; y < 700; y++) for (let x = 200; x < 1080; x++) {
    const [r,g,b] = at(x,y); if (r > 180 && g > 180 && b < 100) yellow++;
  }
  return { background: at(160, 180), yellow };
}

try {
  const workerPort = await port(); let webPort = await port(); while (workerPort === webPort) webPort = await port();
  const base = `http://127.0.0.1:${webPort}`, workerBase = `http://127.0.0.1:${workerPort}`;
  const env = { CUTLIST_DATA: path.join(temp, 'data'), CUTLIST_ACCESS_KEY: '', CUTLIST_ORIGINS: base, CUTLIST_WORKER_URL: workerBase, NEXT_TELEMETRY_DISABLED: '1' };
  const worker = launch(path.resolve('.venv/bin/python'), ['-m','uvicorn','worker.main:app','--host','127.0.0.1','--port',String(workerPort)], env);
  await ready(`${workerBase}/api/health`, worker);
  const web = launch(process.execPath, ['node_modules/next/dist/bin/next','dev','--webpack','--hostname','127.0.0.1','--port',String(webPort)], env);
  await ready(`${base}/editor`, web);
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox','--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1100 } });
  let page = await context.newPage(); const errors = [];
  const watch = () => page.on('pageerror', error => errors.push(error.message)); watch();
  const saved = () => page.getByRole('status').filter({hasText:'All changes saved'}).waitFor({timeout:30000});
  const graph = async () => { const id = new URL(page.url()).searchParams.get('project'); assert.ok(id); const r = await page.request.get(`${base}/api/editor/projects/${id}`); assert.equal(r.status(),200); return r.json(); };
  const clip = () => page.locator('.edit-timeline-clip').first();
  await page.goto(`${base}/editor`); await saved();
  const source = await readFile('worker/tests/fixtures/synthetic-variable-fps.webm');
  await page.getByLabel('Import media file', {exact:true}).setInputFiles({name:'synthetic.webm',mimeType:'video/webm',buffer:source});
  await page.locator('.edit-asset.is-selected').filter({hasText:'synthetic.webm'}).waitFor({timeout:30000}); await saved();
  await page.getByLabel('Caption file', {exact:true}).setInputFiles({name:'captions.vtt',mimeType:'text/vtt',buffer:Buffer.from('WEBVTT\n\n00:00:00.000 --> 00:00:03.000\nCOLOR CAPTION\n')});
  await page.getByRole('status').filter({hasText:'Captions imported.'}).waitFor(); await saved();
  await page.getByLabel('Source in seconds', {exact:true}).fill('0.6');
  await page.getByLabel('Source out seconds', {exact:true}).fill('1.6');
  await page.locator('.edit-range-drag').dragTo(page.getByTestId('timeline-empty-drop'));
  await clip().click(); await page.getByRole('tab',{name:'Blocks',exact:true}).click();
  await page.locator('.edit-block').filter({hasText:'Pop captions'}).dragTo(clip()); await saved();
  let project=await graph(); const topClip=project.tracks.find(t=>t.kind==='video').clips[0]; const topId=topClip.id;
  // Generate a solid red image in the browser; this is the actual lower layer.
  const red=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=160;c.height=90;const x=c.getContext('2d');x.fillStyle='#ff0000';x.fillRect(0,0,160,90);return c.toDataURL('image/png').split(',')[1]});
  const redResponse=await page.request.post(`${base}/api/editor/projects/${project.id}/assets?name=red.png`,{data:Buffer.from(red,'base64'),headers:{'Content-Type':'application/octet-stream'}});
  assert.ok(redResponse.ok(),await redResponse.text());project=await redResponse.json();
  const redAsset=project.assets.find(a=>a.name==='red.png');assert.ok(redAsset);
  const video=project.tracks.find(t=>t.kind==='video'), top=video.clips.find(c=>c.id===topId);
  top.durationFrames=30; top.sourceInFrame=18;
  const caption=top.blocks.find(b=>b.blockId==='caption-pop');assert.ok(caption);caption.parameters.color='#FFFF00';caption.parameters.size=100;
  const lower={id:'red-clip',assetId:redAsset.id,startFrame:0,sourceInFrame:0,durationFrames:30,volume:0,transform:{x:.5,y:.5,scale:1},blocks:[]};
  const track=(id,kind,clips)=>({id,name:id,kind,locked:false,hidden:false,muted:false,clips});
  const boundary=(id,start)=>({id,text:'x',textColor:'#000000',textSize:12,startFrame:start,sourceInFrame:0,durationFrames:1,volume:0,transform:{x:.98,y:.02,scale:1},blocks:[]});
  // Boundaries at 10/11 and 22/23 are inside the 15-frame fade ramps.
  project.tracks.unshift(track('lower-video','video',[lower]));project.tracks.push(track('boundaries','text',[boundary('a',10),boundary('b',22)]));
  let update=await page.request.put(`${base}/api/editor/projects/${project.id}`,{data:project});assert.ok(update.ok(),await update.text());
  await page.reload();await saved();
  const topLocator=()=>page.locator(`[data-clip-id="${topId}"]`);
  await topLocator().click();await page.getByRole('tab',{name:'Blocks',exact:true}).click();
  await page.locator('.edit-block').filter({hasText:'Visual fade'}).dragTo(topLocator());await saved();
  const input=page.getByLabel('Fade length (frames)',{exact:true});assert.equal(await input.inputValue(),'9');
  await input.fill('15');await input.press('Enter');await saved();assert.equal(await input.inputValue(),'15');
  await page.getByRole('button',{name:'Undo',exact:true}).click();assert.equal(await input.inputValue(),'9');
  await page.getByRole('button',{name:'Redo',exact:true}).click();assert.equal(await input.inputValue(),'15');await saved();
  project=await graph();assert.equal(project.tracks.find(t=>t.id===video.id).clips[0].blocks.find(b=>b.blockId==='visual-fade').parameters.frames,15);
  const id=project.id;await page.close();page=await context.newPage();watch();await page.goto(`${base}/editor?project=${encodeURIComponent(id)}`);await saved();
  assert.deepEqual(await graph(),project);
  async function preview(frame) {
    const slider=page.getByLabel('Preview seek',{exact:true});await slider.focus();await slider.press('Home');
    for(let i=0;i<frame;i++)await slider.press('ArrowRight');assert.equal(await slider.inputValue(),String(frame));
    await page.waitForFunction(seconds=>{const v=document.querySelector('.edit-canvas video');return v&&v.readyState>=2&&!v.seeking&&Math.abs(v.currentTime-seconds)<.02},(18+frame)/30);
    await page.locator('.edit-caption-preview').waitFor();await page.keyboard.press('Escape');await delay(150);
    const screenshot=await page.getByTestId('editor-canvas').screenshot();
    const raw=await page.evaluate(async base64=>{const image=new Image();image.src=`data:image/png;base64,${base64}`;await image.decode();
      const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=720;const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0,1280,720);
      const rgba=ctx.getImageData(0,0,1280,720).data,rgb=new Uint8Array(1280*720*3);for(let i=0,j=0;i<rgba.length;i+=4){rgb[j++]=rgba[i];rgb[j++]=rgba[i+1];rgb[j++]=rgba[i+2];}
      let binary='';for(let i=0;i<rgb.length;i+=32768)binary+=String.fromCharCode(...rgb.subarray(i,i+32768));return btoa(binary);
    },screenshot.toString('base64'));return measure(Buffer.from(raw,'base64'));
  }
  const frames=[0,1,9,10,11,14,15,21,22,23,28,29],previews={};
  for(const frame of frames) previews[frame]=await preview(frame);
  await page.getByRole('button',{name:'Export video',exact:false}).click();
  const link=page.getByRole('link',{name:'Download MP4',exact:true});await link.waitFor({timeout:180000});
  const pending=page.waitForEvent('download');await link.click();const download=await pending;const output=path.join(temp,'export.mp4');await download.saveAs(output);
  const fps=execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=r_frame_rate','-of','default=nw=1:nk=1',output],{encoding:'utf8'}).trim();assert.equal(fps,'30/1');
  // Decode in order instead of paused browser seeks (which can return stale
  // pictures at adjacent section boundaries). Select pixels at 1280x720.
  const timestamps=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_frames','-show_entries','frame=best_effort_timestamp_time','-of','json',output],{encoding:'utf8'})).frames;
  assert.equal(timestamps.length,30);timestamps.forEach((frame,index)=>assert.ok(Math.abs(Number(frame.best_effort_timestamp_time)-index/30)<.00002,`Unexpected frame ${index} PTS: ${frame.best_effort_timestamp_time}`));
  const raw=execFileSync('ffmpeg',['-v','error','-i',output,'-map','0:v:0','-fps_mode','passthrough','-f','rawvideo' ,'-pix_fmt','rgb24','pipe:1'],{maxBuffer:1280*720*3*35});
  const frameBytes=1280*720*3;assert.equal(raw.length,30*frameBytes);
  for(const frame of frames){const exported=measure(raw.subarray(frame*frameBytes,(frame+1)*frameBytes)),shown=previews[frame];
    const opacity=Math.min(1,(frame+.5)/15,(30-frame-.5)/15),expected=[255*(1-opacity),0,255*opacity];
    for(const [name,result] of [['preview',shown],['export',exported]]){
      assert.ok(result.yellow>100,`${name} frame ${frame} should retain yellow captions`);
      for(let channel=0;channel<3;channel++) assert.ok(Math.abs(result.background[channel]-expected[channel])<=30,`${name} frame ${frame}: ${result.background} vs ${expected}`);
    }
    for(let channel=0;channel<3;channel++)assert.ok(Math.abs(shown.background[channel]-exported.background[channel])<=25,`frame ${frame}: ${JSON.stringify({shown,exported})}`);
  }
  assert.deepEqual(errors,[]);console.log('Visual fade browser/export regression passed:',JSON.stringify({frames,first:previews[0],middle:previews[14],last:previews[29]}));
} finally {
  await browser?.close();for(const child of children.reverse())await stop(child);await rm(temp,{recursive:true,force:true});
}
