// Real API/browser acceptance. Requires local .venv, node_modules, FFmpeg and Chromium.
// Uses only synthetic bundled sample media and a private temporary data directory.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const temp = await mkdtemp(path.join(os.tmpdir(), 'cutlist-discovery-handoff-'));
const children = []; let browser;
async function freePort() {
  const socket = net.createServer();
  await new Promise((resolve, reject) => { socket.once('error', reject); socket.listen(0, '127.0.0.1', resolve); });
  const port = socket.address().port;
  await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve())); return port;
}
function launch(command, args, env) {
  const child = spawn(command, args, { cwd: process.cwd(), env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.log = ''; child.on('error', error => { child.spawnError = error; });
  for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { child.log = (child.log + data).slice(-16000); });
  children.push(child); return child;
}
async function waitReady(url, child) {
  for (let attempt = 0; attempt < 300; attempt++) {
    if (child.spawnError || child.exitCode !== null || child.signalCode !== null) throw new Error(`Server stopped: ${child.spawnError || child.log}`);
    try { if ((await fetch(url, { signal: AbortSignal.timeout(2000) })).ok) return; } catch { /* Server starting. */ }
    await delay(200);
  }
  throw new Error(`Server did not become ready: ${child.log}`);
}
async function stop(child) {
  if (!child || child.spawnError || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise(resolve => child.once('exit', resolve)); child.kill('SIGTERM');
  await Promise.race([exited, delay(5000)]);
  if (child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await exited; }
}
try {
  const workerPort = await freePort(); let webPort = await freePort(); while (workerPort === webPort) webPort = await freePort();
  const base = `http://127.0.0.1:${webPort}`, workerBase = `http://127.0.0.1:${workerPort}`;
  const env = { CUTLIST_DATA: path.join(temp, 'data'), CUTLIST_ACCESS_KEY: '', CUTLIST_ORIGINS: base, CUTLIST_WORKER_URL: workerBase, NEXT_PUBLIC_WORKER_URL: '', NEXT_TELEMETRY_DISABLED: '1' };
  const worker = launch(path.resolve('.venv/bin/python'), ['-m', 'uvicorn', 'worker.main:app', '--host', '127.0.0.1', '--port', String(workerPort)], env);
  await waitReady(`${workerBase}/api/health`, worker);
  const web = launch(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--webpack', '--hostname', '127.0.0.1', '--port', String(webPort)], env);
  await waitReady(`${base}/editor`, web);
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage(); const errors = []; page.on('pageerror', error => errors.push(error.message));
  // Create a real editor project through the normal interface first.
  await page.goto(`${base}/editor`);
  await page.getByRole('status').filter({ hasText: 'All changes saved' }).waitFor({ timeout: 30000 });
  const projectId = new URL(page.url()).searchParams.get('project'); assert.match(projectId, /^[a-f0-9]{32}$/);
  const readGraph = async () => { const response = await context.request.get(`${base}/api/editor/projects/${projectId}`); assert.equal(response.status(), 200); return response.json(); };
  const initial = await readGraph(); assert.equal(initial.assets.length, 0);
  const source = await readFile('public/sample/studio-notes.mp4');
  await page.goto(base);
  const handoff = page.getByRole('region', { name: 'Import recording into editor' });
  assert.equal(await handoff.count(), 0, 'handoff is hidden before completed video analysis');
  await page.getByRole('checkbox', { name: /Propose clips, then run a final editorial check/ }).uncheck();
  await page.getByRole('button', { name: 'Load sample', exact: true }).click();
  const completed = page.waitForResponse(async response => {
    if (!/\/api\/jobs\/[a-f0-9]{32}(?:\?compact=true(?:&since_sections=-?\d+)?)?$/.test(response.url()) || response.status() !== 200) return false;
    try { return (await response.json()).status === 'complete'; } catch { return false; }
  }, { timeout: 180000 });
  await page.getByRole('button', { name: /^Find clips/ }).click();
  const job = await (await completed).json();
  assert.equal(job.result.media_kind, 'video'); assert.equal(job.result.provisional, false);
  await handoff.waitFor({ timeout: 10000 });
  assert.match(await handoff.textContent(), /Suggested clips and captions are not transferred yet/);
  await handoff.getByLabel('Editing project').selectOption(projectId);
  const imported = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === `/api/editor/projects/${projectId}/discovery/${job.id}/asset`, { timeout: 90000 });
  await handoff.getByRole('button', { name: 'Import recording', exact: true }).click();
  const response = await imported; assert.equal(response.status(), 201, await response.text());
  const value = await response.json(); assert.equal(value.project.id, projectId);
  const open = handoff.getByRole('link', { name: 'Open project', exact: true });
  await open.waitFor({ timeout: 10000 }); assert.equal(await open.getAttribute('href'), `/editor?project=${projectId}`);
  const graph = await readGraph();
  assert.equal(graph.assets.length, 1); assert.equal(graph.assets[0].id, value.assetId); assert.equal(graph.assets[0].kind, 'video');
  assert.deepEqual(graph.assets[0].captions, []); assert.deepEqual(graph.tracks, initial.tracks, 'no suggestions or captions silently added');
  const media = await context.request.get(`${base}${graph.assets[0].url}`); assert.equal(media.status(), 200);
  assert.deepEqual(await media.body(), source, 'transferred recording matches original bytes');
  assert.deepEqual(await readFile('public/sample/studio-notes.mp4'), source, 'sample source stays unchanged');
  await open.click();
  await page.getByRole('status').filter({ hasText: 'All changes saved' }).waitFor({ timeout: 30000 });
  assert.equal(new URL(page.url()).searchParams.get('project'), projectId);
  const preview = page.getByLabel('Source preview'); await preview.waitFor();
  await page.waitForFunction(() => document.querySelector('.edit-source video')?.readyState >= 2, null, { timeout: 30000 });
  assert.deepEqual((await readGraph()).assets.map(asset => asset.id), [value.assetId]);
  assert.deepEqual(errors, []);
  console.log('PASS: completed sample analysis imports original bytes into an owned project and opens the editor; captions and suggestions remain untouched.');
} finally {
  await browser?.close(); for (const child of children.reverse()) await stop(child);
  await rm(temp, { recursive: true, force: true });
}
