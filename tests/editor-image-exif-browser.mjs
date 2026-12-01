// Isolated full-editor EXIF parity for generated images; requires Node, Playwright,
// Chromium, the local Python environment, FFmpeg and FFprobe.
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

try {
  const workerPort=await port();let webPort=await port();while(webPort===workerPort)webPort=await port();
  const base=`http://127.0.0.1:${webPort}`,workerBase=`http://127.0.0.1:${workerPort}`;
  const data=path.join(temp,'data');
  const env={CUTLIST_DATA:data,CUTLIST_ACCESS_KEY:'',CUTLIST_ORIGINS:base,CUTLIST_WORKER_URL:workerBase,NEXT_TELEMETRY_DISABLED:'1'};
  const worker=launch(path.resolve('.venv/bin/python'),['-m','uvicorn','worker.main:app','--host','127.0.0.1','--port',String(workerPort)],env);
  await ready(`${workerBase}/api/health`,worker);
  const web=launch(process.execPath,['node_modules/next/dist/bin/next','dev','--webpack','--hostname','127.0.0.1','--port',String(webPort)],env);
  await ready(`${base}/editor`,web);
  const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined);
  browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:1600,height:1100}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const saved=()=>page.getByRole('status').filter({hasText:'All changes saved'}).waitFor({timeout:30000});
  const graph=async()=>{const id=new URL(page.url()).searchParams.get('project');assert.ok(id);const r=await page.request.get(`${base}/api/editor/projects/${id}`);assert.equal(r.status(),200);return r.json();};
  await page.goto(`${base}/editor`);await saved();
  for(const orientation of [6,5]) {
    if(orientation!==6){await page.getByRole('tab',{name:'Projects',exact:true}).click();await page.getByRole('button',{name:'New project'}).click();await saved();await page.getByRole('tab',{name:'Media',exact:true}).click();}
    const imagePath=path.join(temp,`synthetic-${orientation}.jpg`);
    execFileSync(path.resolve('.venv/bin/python'),['-c','from worker.tests.test_editor_image_orientation import jpeg_with_orientation; import sys; from pathlib import Path; jpeg_with_orientation(Path(sys.argv[1]),int(sys.argv[2]))',imagePath,String(orientation)]);
    const source=await readFile(imagePath);
    await page.getByLabel('Import media file',{exact:true}).setInputFiles({name:`synthetic-${orientation}.jpg`,mimeType:'image/jpeg',buffer:source});
    await page.locator('.edit-asset.is-selected').filter({hasText:`synthetic-${orientation}.jpg`}).waitFor({timeout:30000});await saved();
    let project=await graph();const asset=project.assets.find(a=>a.name===`synthetic-${orientation}.jpg`);assert.ok(asset);
    assert.deepEqual([asset.width,asset.height],[80,120],'new imports use displayed image dimensions');
    await page.getByLabel('Source out seconds',{exact:true}).fill('0.3');
    await page.locator('.edit-range-drag').dragTo(page.getByTestId('timeline-empty-drop'));
    const clip=page.locator('.edit-timeline-clip.video').first();await clip.click();
    if(orientation===6){await page.getByRole('tab',{name:'Blocks',exact:true}).click();await page.locator('.edit-block').filter({hasText:'Black & white'}).dragTo(clip);}
    await page.keyboard.press('Escape');await page.getByLabel('Canvas background',{exact:true}).fill('#00ffff');await saved();
    project=await graph();const projectId=project.id;
    // Simulate pre-fix stored metadata solely inside this isolated test DB.
    // Update both public project metadata and its server-owned asset record;
    // the export must correct geometry in memory without changing either.
    const seed=`import json,sqlite3,sys\ndb=sqlite3.connect(sys.argv[1]);pid,aid=sys.argv[2:]\nr=db.execute('select data from editor_assets where id=? and project=?',(aid,pid)).fetchone();assert r\na=json.loads(r[0]);a['width'],a['height']=120,80\ndb.execute('update editor_assets set data=? where id=? and project=?',(json.dumps(a),aid,pid))\nr=db.execute('select data from editor_projects where id=?',(pid,)).fetchone();assert r\np=json.loads(r[0]);items=[x for x in p['assets'] if x['id']==aid];assert len(items)==1;items[0]['width'],items[0]['height']=120,80\ndb.execute('update editor_projects set data=? where id=?',(json.dumps(p),pid));db.commit();db.close()`;
    execFileSync(path.resolve('.venv/bin/python'),['-c',seed,path.join(data,'cutlist.sqlite3'),projectId,asset.id]);
    const assetRow=()=>execFileSync(path.resolve('.venv/bin/python'),['-c',"import sqlite3,sys; db=sqlite3.connect(sys.argv[1]); r=db.execute('select data from editor_assets where id=? and project=?',(sys.argv[2],sys.argv[3])).fetchone(); assert r; print(r[0])",path.join(data,'cutlist.sqlite3'),asset.id,projectId],{encoding:'utf8'});
    const savedAssetRow=assetRow();
    await page.reload();await saved();project=await graph();assert.deepEqual([project.assets[0].width,project.assets[0].height],[120,80]);
    const img=page.locator('.edit-visual-layer img').first();await img.waitFor();
    await page.waitForFunction(()=>{const i=document.querySelector('.edit-visual-layer img');return i&&i.complete&&i.naturalWidth===80&&i.naturalHeight===120;});
    await delay(150);
    const screenshot=await page.getByTestId('editor-canvas').screenshot();
    const points=[[50,50],[130,45],[190,45],[130,135],[190,135]];
    const shown=await page.evaluate(async ({encoded,points})=>{const image=new Image();image.src=`data:image/png;base64,${encoded}`;await image.decode();const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0,320,180);return points.map(([x,y])=>[...ctx.getImageData(x,y,1,1).data].slice(0,3));},{encoded:screenshot.toString('base64'),points});
    const before=await page.request.get(`${base}${asset.url}`);assert.equal(before.status(),200);assert.deepEqual(await before.body(),source);
    await page.getByRole('button',{name:'Export video',exact:false}).click();const link=page.getByRole('link',{name:'Download MP4',exact:true});await link.waitFor({timeout:180000});
    const pending=page.waitForEvent('download');await link.click();const download=await pending;const output=path.join(temp,`${orientation}.mp4`);await download.saveAs(output);
    const raw=execFileSync('ffmpeg',['-v','error','-i',output,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1'],{maxBuffer:4*1024*1024});
    assert.equal(raw.length,1280*720*3);const exported=points.map(([x,y])=>[...raw.subarray(((y*4)*1280+x*4)*3,((y*4)*1280+x*4)*3+3)]);
    assert.ok(shown[0][0]<20&&shown[0][1]>230&&shown[0][2]>230,'portrait matte is visible');
    const expected=orientation===6?[[18,18,18],[54,54,54],[236,236,236],[182,182,182]]:[[254,0,0],[0,0,254],[0,255,0],[254,255,0]];
    for(let i=1;i<5;i++)for(let channel=0;channel<3;channel++)assert.ok(Math.abs(shown[i][channel]-expected[i-1][channel])<=20,`orientation ${orientation}: incorrect displayed corner ${i} ${shown[i]}`);
    for(let i=0;i<points.length;i++)for(let channel=0;channel<3;channel++)assert.ok(Math.abs(shown[i][channel]-exported[i][channel])<=25,`orientation ${orientation}: ${JSON.stringify({shown,exported})}`);
    assert.deepEqual(await graph(),project,'export must not rewrite the saved project or stale metadata');
    assert.equal(assetRow(),savedAssetRow,'export must not rewrite the server-owned asset record');
    const after=await page.request.get(`${base}${asset.url}`);assert.equal(after.status(),200);assert.deepEqual(await after.body(),source,'original JPEG must stay unchanged');
    console.log(`EXIF ${orientation} editor preview/export matches:`,JSON.stringify({shown,exported}));
  }
  assert.deepEqual(errors,[]);
} finally {
  await browser?.close();for(const child of children.reverse())await stop(child);await rm(temp,{recursive:true,force:true});
}
