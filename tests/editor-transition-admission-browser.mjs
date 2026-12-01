// Isolated regression: an unsupported transition graph must never enter preview.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
const temp=await mkdtemp(path.join(os.tmpdir(),'cutlist-transition-gate-')), children=[];
let browser;
async function port(){const s=net.createServer();await new Promise((resolve,reject)=>{s.once('error',reject);s.listen(0,'127.0.0.1',resolve)});const n=s.address().port;await new Promise((resolve,reject)=>s.close(e=>e?reject(e):resolve()));return n;}
function launch(command,args,env){const child=spawn(command,args,{env:{...process.env,...env},stdio:['ignore','pipe','pipe']});child.log='';child.on('error',e=>{child.spawnError=e});for(const stream of [child.stdout,child.stderr])stream.on('data',c=>{child.log=(child.log+c).slice(-12000)});children.push(child);return child;}
async function ready(url,child){for(let i=0;i<300;i++){if(child.spawnError)throw child.spawnError;if(child.exitCode!==null||child.signalCode!==null)throw Error(`Server exited: ${child.log}`);try{if((await fetch(url)).ok)return}catch{}await delay(200)}throw Error(`Server not ready: ${child.log}`)}
async function stop(child){if(child.spawnError||child.exitCode!==null||child.signalCode!==null)return;const exited=new Promise(resolve=>child.once('exit',resolve));child.kill('SIGTERM');await Promise.race([exited,delay(5000)]);if(child.exitCode===null&&child.signalCode===null){child.kill('SIGKILL');await exited}}
try{
  const wp=await port();let np=await port();while(np===wp)np=await port();
  const base=`http://127.0.0.1:${np}`,workerBase=`http://127.0.0.1:${wp}`;
  const env={CUTLIST_DATA:path.join(temp,'data'),CUTLIST_ACCESS_KEY:'',CUTLIST_ORIGINS:base,CUTLIST_WORKER_URL:workerBase,NEXT_TELEMETRY_DISABLED:'1'};
  const worker=launch(path.resolve('.venv/bin/python'),['-m','uvicorn','worker.main:app','--host','127.0.0.1','--port',String(wp)],env);await ready(`${workerBase}/api/health`,worker);
  const web=launch(process.execPath,['node_modules/next/dist/bin/next','dev','--webpack','--hostname','127.0.0.1','--port',String(np)],env);await ready(`${base}/editor`,web);
  const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined);
  browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:1600,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  const saved=()=>page.getByRole('status').filter({hasText:'All changes saved'}).waitFor({timeout:30000});
  await page.goto(`${base}/editor`);await saved();await page.getByRole('button',{name:'Load sample',exact:true}).click();await page.locator('.edit-asset.is-selected').waitFor({timeout:30000});await saved();
  const id=new URL(page.url()).searchParams.get('project');assert.ok(id);
  const endpoint=`${base}/api/editor/projects/${id}`;
  const response=await page.request.get(endpoint);assert.equal(response.status(),200);const original=await response.json();
  const unsupported=structuredClone(original),asset=unsupported.assets.find(a=>a.kind==='video');assert.ok(asset&&asset.durationFrames>=90);
  const track=unsupported.tracks.find(t=>t.kind==='video');assert.ok(track);
  const clip=(id,start,source)=>({id,assetId:asset.id,startFrame:start,sourceInFrame:source,durationFrames:30,volume:1,transform:{x:.5,y:.5,scale:1},blocks:[]});
  track.clips=[clip('gate-first',0,0),clip('gate-second',30,30)];
  track.transitions=[{id:'gate-transition',kind:'cross-dissolve',version:1,fromClipId:'gate-first',toClipId:'gate-second',durationFrames:9}];
  // Recovery stays pending, downloadable and byte-for-byte intact after refusal.
  await page.evaluate(({id,unsupported})=>localStorage.setItem(`cutlist.editor.draft.${id}`,JSON.stringify({project:unsupported,baseRevision:unsupported.revision})),{id,unsupported});
  await page.reload();await saved();await page.getByRole('button',{name:'Recover draft'}).click();
  await page.getByRole('alert').filter({hasText:'cannot preview yet'}).waitFor();
  assert.equal(await page.locator('[data-preview-clip-id="gate-first"]').count(),0);
  assert.deepEqual(await (await page.request.get(endpoint)).json(),original);
  assert.deepEqual(JSON.parse(await page.evaluate(id=>localStorage.getItem(`cutlist.editor.draft.${id}`),id)).project,unsupported);
  const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Download draft',exact:true}).click();const download=await pending;const file=path.join(temp,'draft.json');await download.saveAs(file);assert.deepEqual(JSON.parse(await readFile(file,'utf8')),unsupported);
  await page.getByRole('button',{name:'Keep saved version'}).click();
  // Initial project load refuses a valid but unsupported server graph before preview.
  const projectRoute=`**/api/editor/projects/${id}`;
  await page.route(projectRoute,async route=>{if(route.request().method()==='GET')await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(unsupported)});else await route.continue()});
  await page.reload();await page.getByRole('alert').filter({hasText:'cannot preview yet'}).waitFor();
  assert.equal(await page.locator('[data-preview-clip-id="gate-first"]').count(),0);
  assert.equal(await page.getByRole('button',{name:'Export video'}).isEnabled(),false);
  assert.equal(await page.getByRole('button',{name:'Project JSON',exact:true}).isEnabled(),false,'cannot download the default empty graph when the saved project failed to open');
  await page.unroute(projectRoute);await page.reload();await saved();
  assert.equal(await page.getByRole('button',{name:'Project JSON',exact:true}).isEnabled(),true,'project download is restored after a supported project opens');
  // Switching projects also rejects the graph and leaves the open project intact.
  await page.getByRole('tab',{name:'Projects',exact:true}).click();
  await page.getByRole('button',{name:/New project/}).click();
  await page.waitForFunction(id=>new URL(location.href).searchParams.get('project')!==id,id);await saved();
  const currentId=new URL(page.url()).searchParams.get('project');assert.notEqual(currentId,id);
  await page.route(projectRoute,async route=>{if(route.request().method()==='GET')await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(unsupported)});else await route.continue()});
  const originalButton=page.locator('.edit-project-list button').filter({hasText:'1 assets'});await originalButton.click();
  await page.getByRole('alert').filter({hasText:'cannot preview yet'}).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('project'),currentId);
  assert.equal(await page.locator('[data-preview-clip-id="gate-first"]').count(),0);
  await page.unroute(projectRoute);await originalButton.click();await page.waitForFunction(id=>new URL(location.href).searchParams.get('project')===id,id);await saved();
  await page.getByRole('tab',{name:'Media',exact:true}).click();
  // Existing project must not be replaced by an unsupported media-operation response.
  await page.route(`**/api/editor/projects/${id}/sample`,async route=>{const res=await route.fetch();const value=await res.json();const src=value.assets.find(a=>a.id===asset.id);assert.ok(src);const altered=structuredClone(unsupported);altered.revision=value.revision;altered.assets=value.assets;await route.fulfill({response:res,json:altered})});
  await page.getByRole('button',{name:'Load sample',exact:true}).click();await page.getByRole('alert').filter({hasText:'cannot preview yet'}).waitFor();
  assert.equal(await page.locator('[data-preview-clip-id="gate-first"]').count(),0);
  assert.deepEqual(errors,[]);console.log('Unsupported transition rejected on initial load, project switch, browser recovery and media response; recovery downloaded intact.');
}finally{try{await browser?.close()}finally{for(const child of children.reverse())await stop(child);await rm(temp,{recursive:true,force:true})}}
