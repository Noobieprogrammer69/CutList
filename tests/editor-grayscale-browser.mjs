// Isolated grayscale preview/export regression. Run with Node, Playwright,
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

const temp = await mkdtemp(path.join(os.tmpdir(), 'cutlist-gray-'));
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
function assertGray({background, yellow}, label) {
  assert.ok(Math.max(...background) - Math.min(...background) <= 8, `${label} background is not gray: ${background}`);
  assert.ok(background[0] > 10 && background[0] < 240, `${label} has an implausible brightness: ${background}`);
  assert.ok(yellow > 100, `${label} must retain yellow caption, saw ${yellow} pixels`);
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
  await page.getByLabel('Caption file', {exact:true}).setInputFiles({name:'captions.vtt',mimeType:'text/vtt',buffer:Buffer.from('WEBVTT\n\n00:00:00.000 --> 00:00:01.400\nCOLOR CAPTION\n')});
  await page.getByRole('status').filter({hasText:'Captions imported.'}).waitFor(); await saved();
  await page.getByLabel('Source out seconds', {exact:true}).fill('1.5');
  await page.locator('.edit-range-drag').dragTo(page.getByTestId('timeline-empty-drop'));
  await clip().click(); await page.getByRole('tab',{name:'Blocks',exact:true}).click();
  await page.locator('.edit-block').filter({hasText:'Pop captions'}).dragTo(clip()); await saved();
  // The properties UI currently has no block parameter editor. Seed a yellow
  // caption through the validated project API so grayscale leakage is visible.
  let project = await graph(); const video = project.tracks.find(track => track.kind === 'video');
  const caption = video.clips[0].blocks.find(block => block.blockId === 'caption-pop'); assert.ok(caption);
  caption.parameters.color = '#FFFF00'; caption.parameters.size = 100;
  const update = await page.request.put(`${base}/api/editor/projects/${project.id}`, {data:project}); assert.equal(update.status(),200);
  await page.reload(); await saved();
  const slider = page.getByLabel('Preview seek',{exact:true}); await slider.focus(); await slider.press('Home');
  for (let i=0;i<20;i++) await slider.press('ArrowRight'); assert.equal(await slider.inputValue(),'20');
  await page.waitForFunction(() => { const v=document.querySelector('.edit-canvas video'); return v && v.readyState>=2 && !v.seeking && Math.abs(v.currentTime-20/30)<.02; });
  await page.locator('.edit-caption-preview').waitFor();
  async function preview() {
    await delay(150);
    const screenshot = await page.getByTestId('editor-canvas').screenshot();
    const raw = await page.evaluate(async base64 => {
      const image = new Image(); image.src = `data:image/png;base64,${base64}`; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width=1280; canvas.height=720;
      const ctx=canvas.getContext('2d',{willReadFrequently:true}); ctx.drawImage(image,0,0,1280,720);
      const rgba=ctx.getImageData(0,0,1280,720).data, rgb=new Uint8Array(1280*720*3);
      for(let i=0,j=0;i<rgba.length;i+=4) { rgb[j++]=rgba[i];rgb[j++]=rgba[i+1];rgb[j++]=rgba[i+2]; }
      let binary=''; for(let i=0;i<rgb.length;i+=32768) binary+=String.fromCharCode(...rgb.subarray(i,i+32768));
      return btoa(binary);
    },screenshot.toString('base64'));
    return measure(Buffer.from(raw,'base64'));
  }
  await page.keyboard.press('Escape'); let before=await preview();
  assert.ok(before.background[2] - before.background[0] > 70, `fixture must be blue before effect: ${before.background}`); assert.ok(before.yellow>100);
  await page.getByRole('tab',{name:'Blocks',exact:true}).click();
  await page.locator('.edit-block').filter({hasText:'Black & white'}).dragTo(clip());
  await page.keyboard.press('Escape'); assertGray(await preview(),'applied preview');
  await page.getByRole('button',{name:'Undo',exact:true}).click(); before=await preview();
  assert.ok(before.background[2] - before.background[0] > 70, `undo must restore blue: ${before.background}`); assert.ok(before.yellow>100);
  await page.getByRole('button',{name:'Redo',exact:true}).click(); await page.keyboard.press('Escape'); assertGray(await preview(),'redo preview'); await saved();
  project = await graph(); assert.ok(project.tracks.find(track=>track.kind==='video').clips[0].blocks.some(block=>block.blockId==='grayscale'));
  const id=project.id; await page.close(); page=await context.newPage(); watch(); await page.goto(`${base}/editor?project=${encodeURIComponent(id)}`); await saved();
  assert.deepEqual(await graph(),project); const seek=page.getByLabel('Preview seek',{exact:true}); await seek.focus(); await seek.press('Home'); for(let i=0;i<20;i++) await seek.press('ArrowRight');
  await page.waitForFunction(() => { const v=document.querySelector('.edit-canvas video');return v&&v.readyState>=2&&!v.seeking&&Math.abs(v.currentTime-20/30)<.02; });
  assertGray(await preview(),'reopened preview');
  await page.getByRole('button',{name:'Export video',exact:false}).click();
  const link=page.getByRole('link',{name:'Download MP4',exact:true}); await link.waitFor({timeout:180000});
  const pending=page.waitForEvent('download'); await link.click(); const download=await pending; const output=path.join(temp,'export.mp4'); await download.saveAs(output);
  const fps=execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=r_frame_rate','-of','default=nw=1:nk=1',output],{encoding:'utf8'}).trim(); assert.equal(fps,'30/1');
  const raw=execFileSync('ffmpeg',['-v','error','-i',output,'-vf',String.raw`select=eq(n\,20)`,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1'],{maxBuffer:4*1024*1024});
  const exported=measure(raw); assertGray(exported,'export');
  const reopened=await preview(); for(let i=0;i<3;i++) assert.ok(Math.abs(reopened.background[i]-exported.background[i])<=25,`preview/export gray differ: ${JSON.stringify({reopened,exported})}`);
  assert.deepEqual(errors,[]); console.log('Grayscale browser/export regression passed:',JSON.stringify({reopened,exported}));
} finally {
  await browser?.close(); for (const child of children.reverse()) await stop(child); await rm(temp,{recursive:true,force:true});
}
