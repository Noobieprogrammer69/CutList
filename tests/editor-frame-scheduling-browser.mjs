// WIP regression: actual React editor with a simulated waiting event.
// The event hook exists only in a disposable copy of the workspace.
// This does not test native byte starvation; see editor-active-buffering-diagnostic.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const temp=await mkdtemp(path.join(os.tmpdir(),'cutlist-active-buffer-')),root=path.join(temp,'app'),children=[];
let browser;
async function port(){const s=net.createServer();await new Promise((resolve,reject)=>{s.once('error',reject);s.listen(0,'127.0.0.1',resolve)});const n=s.address().port;await new Promise((resolve,reject)=>s.close(e=>e?reject(e):resolve()));return n}
function launch(command,args,env){const child=spawn(command,args,{cwd:root,env:{...process.env,...env},stdio:['ignore','pipe','pipe']});child.log='';child.on('error',error=>{child.spawnError=error});for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>{child.log=(child.log+chunk).slice(-12000)});children.push(child);return child}
async function ready(url,child){let last='No response';for(let i=0;i<300;i++){if(child.spawnError)throw child.spawnError;if(child.exitCode!==null||child.signalCode!==null)throw Error(`Server exited: ${child.log}`);let response;try{response=await fetch(url,{signal:AbortSignal.timeout(1500)})}catch(error){last=String(error)}if(response?.ok)return;if(response){last=`HTTP ${response.status}`;if(response.status>=500)throw Error(`${last}: ${(await response.text()).slice(0,1000)}\n${child.log}`)}await delay(200)}throw Error(`Server not ready: ${last}\n${child.log}`)}
async function stop(child){if(child.spawnError||child.exitCode!==null||child.signalCode!==null)return;const exited=new Promise(resolve=>child.once('exit',resolve));child.kill('SIGTERM');await Promise.race([exited,delay(5000)]);if(child.exitCode===null&&child.signalCode===null){child.kill('SIGKILL');await exited}}
function musicWav(){const rate=16000,count=rate*20,out=Buffer.alloc(44+count*2);out.write('RIFF',0);out.writeUInt32LE(out.length-8,4);out.write('WAVEfmt ',8);out.writeUInt32LE(16,16);out.writeUInt16LE(1,20);out.writeUInt16LE(1,22);out.writeUInt32LE(rate,24);out.writeUInt32LE(rate*2,28);out.writeUInt16LE(2,32);out.writeUInt16LE(16,34);out.write('data',36);out.writeUInt32LE(count*2,40);for(let i=0;i<count;i++)out.writeInt16LE(Math.round(6000*Math.sin(2*Math.PI*220*i/rate)),44+2*i);return out}
try{
  await mkdir(root,{recursive:true});for(const name of ['app','worker','public','package.json','package-lock.json','tsconfig.json','next.config.ts','next-env.d.ts'])await cp(path.resolve(name),path.join(root,name),{recursive:true});await symlink(path.resolve('node_modules'),path.join(root,'node_modules'));await symlink(path.resolve('.venv'),path.join(root,'.venv'));
  // Instrument only the disposable copy: dispatch a controlled event at the
  // exact point an ordinary React playback tick is about to publish its frame.
  const workspaceFile=path.join(root,'app/editor/editor-workspace.tsx');let sourceText=await readFile(workspaceFile,'utf8');
  const marker='const setClockFrame = (next: number) => { if (!waitingRef.current && clockGeneration.current === generation) frameStore.set(next); };';
  assert.ok(sourceText.includes(marker),'fixture requires the current clock scheduling path');
  sourceText=sourceText.replace(marker,'const setClockFrame = (next: number) => { (window as any).__beforeClockFrame?.(next); if (!waitingRef.current && clockGeneration.current === generation) { frameStore.set(next); (window as any).__afterClockFrame?.(); } };');
  if(process.env.CUTLIST_RACE_NEGATIVE==='1')sourceText=sourceText.replace('clockGeneration.current++; frameStore.set(frozenFrame.current);','clockGeneration.current++; /* negative control: retain pending frame */');
  await writeFile(workspaceFile,sourceText);
  // Generate longer media from the repository's synthetic moving-ball source.
  // The installed FFmpeg Skill loops and verifies it; no private footage is used.
  const source=path.resolve('worker/tests/fixtures/synthetic-delayed-audio.mp4'),videoPath=path.join(temp,'synthetic-long.mp4');
  const skill=process.env.CUTLIST_FFMPEG_SKILL||path.join(os.homedir(),'.agents/skills/ffmpeg-skill');
  execFileSync('python3',[path.join(skill,'scripts/loop.py'),source,'--duration','20','-o',videoPath,'--json-brief','--timeout','180'],{timeout:190000,maxBuffer:1024*1024});
  const video=await readFile(videoPath),music=musicWav();assert.ok(video.length>262144,'long synthetic video must exceed the relay cutoff');assert.ok(video.indexOf(Buffer.from('moov'))<video.indexOf(Buffer.from('mdat')),'fixture has fast-start metadata');
  const wp=await port();let np=await port();while(np===wp)np=await port();const base=`http://127.0.0.1:${np}`,workerBase=`http://127.0.0.1:${wp}`,env={CUTLIST_DATA:path.join(temp,'data'),CUTLIST_ACCESS_KEY:'',CUTLIST_ORIGINS:base,CUTLIST_WORKER_URL:workerBase,NEXT_TELEMETRY_DISABLED:'1'};
  const worker=launch(path.resolve('.venv/bin/python'),['-m','uvicorn','worker.main:app','--host','127.0.0.1','--port',String(wp)],env);await ready(`${workerBase}/api/health`,worker);const web=launch(process.execPath,['node_modules/next/dist/bin/next','dev','--webpack','--hostname','127.0.0.1','--port',String(np)],env);await ready(`${base}/editor`,web);
  const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined);browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});const setup=await browser.newContext({viewport:{width:1600,height:1100}}),page=await setup.newPage(),saved=()=>page.getByRole('status').filter({hasText:'All changes saved'}).waitFor({timeout:30000});
  await page.goto(`${base}/editor`);await saved();await page.getByRole('tab',{name:'Projects',exact:true}).click();await page.getByRole('button',{name:'New project'}).click();await saved();await page.getByRole('tab',{name:'Media',exact:true}).click();
  await page.getByLabel('Import media file',{exact:true}).setInputFiles(videoPath);await page.locator('.edit-asset.is-selected').filter({hasText:'synthetic-long.mp4'}).waitFor({timeout:30000});await saved();await page.getByLabel('Source out seconds',{exact:true}).fill('18');await page.locator('.edit-range-drag').click();await saved();
  await page.getByLabel('Import media file',{exact:true}).setInputFiles({name:'synthetic-music.wav',mimeType:'audio/wav',buffer:music});await page.locator('.edit-asset.is-selected').filter({hasText:'synthetic-music.wav'}).waitFor({timeout:30000});await saved();await page.getByLabel('Source out seconds',{exact:true}).fill('18');await page.locator('.edit-range-drag').click();await saved();
  const id=new URL(page.url()).searchParams.get('project'),res=await page.request.get(`${base}/api/editor/projects/${id}`);assert.equal(res.status(),200);const graph=await res.json(),vid=graph.assets.find(a=>a.kind==='video'),aud=graph.assets.find(a=>a.kind==='audio');assert.ok(vid&&aud);const videoClip=graph.tracks.find(t=>t.kind==='video').clips[0],audioClip=graph.tracks.find(t=>t.kind==='audio').clips[0];assert.deepEqual([videoClip.startFrame,videoClip.durationFrames,audioClip.startFrame,audioClip.durationFrames],[0,540,0,540]);
  const cookies=(await setup.storageState()).cookies;await setup.close();
  const context=await browser.newContext({storageState:{cookies,origins:[]},viewport:{width:1600,height:1100}});
  try {
    const page=await context.newPage();await page.goto(`${base}/editor?project=${id}`);
    await page.getByRole('status').filter({hasText:'All changes saved'}).waitFor({timeout:30000});
    await page.waitForFunction(()=>[...document.querySelectorAll('.edit-preview video, .edit-preview audio')].length>0 || document.querySelector('[data-preview-clip-id] video'),{},{timeout:15000});
    await page.evaluate(()=>{
      window.__race={armed:true,observed:null};
      window.__beforeClockFrame=next=>{if(window.__race.armed){window.__race.before=Number(document.querySelector('[aria-label="Preview seek"]').value);window.__race.next=next}};
      window.__afterClockFrame=()=>{
        if(!window.__race.armed || window.__race.before<3 || window.__race.next<=window.__race.before)return;
        window.__race.armed=false;
        const beforeDispatch=Number(document.querySelector('[aria-label="Preview seek"]').value);
        if(beforeDispatch!==window.__race.before){window.__race.observed={before:window.__race.before,afterDispatch:beforeDispatch,inconclusive:true};return}
        const audio=document.querySelector('[data-preview-clip-id] audio');
        Object.defineProperty(audio,'readyState',{configurable:true,get:()=>2});
        audio.dispatchEvent(new Event('waiting'));
        window.__race.observed={before:window.__race.before,afterDispatch:Number(document.querySelector('[aria-label="Preview seek"]').value)};
        // React may commit the external-store change after the dispatch stack.
        // Sample at the next paint so the negative control can prove the stale
        // pending frame escaped the same-batch wait event.
        requestAnimationFrame(()=>{window.__race.committed=Number(document.querySelector('[aria-label="Preview seek"]').value);window.__race.status=[...document.querySelectorAll('[role="status"]')].map(node=>node.textContent).find(text=>text.includes('playback'))||''});
      };
    });
    await page.getByRole('button',{name:'Play timeline'}).click();
    await page.waitForFunction(()=>window.__race?.observed,{},{timeout:10000});
    const result=await page.evaluate(()=>window.__race.observed);
    assert.ok(!result.inconclusive,'INCONCLUSIVE: React committed before the simulated waiting event');
    await page.waitForFunction(()=>window.__race?.committed!==undefined,{},{timeout:5000});
    await delay(300);
    const final=await page.evaluate(()=>({frame:Number(document.querySelector('[aria-label="Preview seek"]').value),status:[...document.querySelectorAll('[role="status"]')].map(node=>node.textContent).find(text=>text.includes('playback'))||''}));
    const negative=process.env.CUTLIST_RACE_NEGATIVE==='1';
    console.log('simulated queued-tick/native-event race',JSON.stringify({...result,committed:await page.evaluate(()=>window.__race.committed),final}));
    assert.equal(result.afterDispatch,result.before,'the wait event must be injected before React commits the queued frame');
    if(negative){assert.ok(await page.evaluate(()=>window.__race.committed)>result.before,'negative control must demonstrate the queued frame escaping without the freeze');}
    else {assert.equal(await page.evaluate(()=>window.__race.committed),result.before,'a queued React playback update must not pass the last committed frame after waiting');assert.equal(final.frame,result.before,'playhead must remain frozen after the waiting event');assert.match(final.status,/Buffering playback/,'playback should report buffering while the injected media wait is active');}
  } finally {await context.close()}

}finally{try{await browser?.close()}finally{for(const child of children.reverse())await stop(child);await rm(temp,{recursive:true,force:true})}}
