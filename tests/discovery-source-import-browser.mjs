// Isolated component test. Requires installed Next/Playwright and Chromium.
// The API is intercepted: ownership enforcement is tested by the worker suite.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

async function waitUntil(predicate, label) {
  const deadline = Date.now() + 5000;
  while (!predicate()) { if (Date.now() >= deadline) throw new Error(`Timed out waiting for ${label}`); await delay(10); }
}
const temp = await mkdtemp(path.join(os.tmpdir(), 'cutlist-source-control-'));
let web, browser;
try {
  await cp('app', path.join(temp, 'app'), { recursive: true });
  for (const file of ['package.json', 'tsconfig.json', 'next.config.ts', 'next-env.d.ts']) if (existsSync(file)) await cp(file, path.join(temp, file));
  await symlink(path.resolve('node_modules'), path.join(temp, 'node_modules'), 'dir');
  await mkdir(path.join(temp, 'app', 'import-test'));
  await writeFile(path.join(temp, 'app', 'import-test', 'page.tsx'), `"use client";
import { useState } from "react";
import DiscoverySourceImport from "../discovery-source-import";
export default function Test() {
  const [job, setJob] = useState("job-a");
  const [received, setReceived] = useState("");
  const [visible, setVisible] = useState(true);
  return <><button onClick={() => setJob("job-b")}>Recording B</button><button onClick={() => setJob("job-c")}>Recording C</button><button onClick={() => setJob("job-d")}>Recording D</button><button onClick={() => setVisible(false)}>Unmount control</button>{visible && <DiscoverySourceImport jobId={job} onImported={value => setReceived(value.project.id + ":" + value.assetId)} />}<output aria-label="import result">{received}</output></>;
}`);
  const reservation = net.createServer();
  await new Promise((resolve, reject) => { reservation.once('error', reject); reservation.listen(0, '127.0.0.1', resolve); });
  const port = reservation.address().port;
  await new Promise((resolve, reject) => reservation.close(error => error ? reject(error) : resolve()));
  const base = `http://127.0.0.1:${port}`;
  web = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--webpack', '--hostname', '127.0.0.1', '--port', String(port)], { cwd: temp, env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1', NEXT_PUBLIC_WORKER_URL: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; let spawnError; web.on('error', error => { spawnError = error; });
  for (const stream of [web.stdout, web.stderr]) stream.on('data', chunk => { log = (log + chunk).slice(-12000); });
  let ready = false;
  for (let n = 0; n < 200; n++) {
    if (spawnError || web.exitCode !== null) throw new Error(`Next failed: ${spawnError || log}`);
    try { const response = await fetch(`${base}/import-test`, { signal: AbortSignal.timeout(2000) }); if (response.ok) { ready = true; break; } } catch { /* starting */ }
    await delay(200);
  }
  assert.ok(ready, `Next did not become ready: ${log}`);
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext();
  await context.addCookies([{ name: 'scope-test', value: 'present', url: base }]);
  const page = await context.newPage(); const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let listing = 0, posts = 0, release, releaseList; let mode = 'deny', listMode = 'normal', listDenied = true;
  await page.route('**/api/editor/projects?summary=true', async route => {
    listing++;
    assert.match((await route.request().allHeaders()).cookie || '', /scope-test=present/);
    if (listDenied) return route.fulfill({ status: 401, json: { detail: 'Unlock this workspace.' } });
    if (listMode === 'hold') { listMode = 'normal'; await new Promise(resolve => { releaseList = resolve; }); return route.fulfill({ json: [{ id: 'stale', name: 'Stale project' }] }).catch(() => {}); }
    return route.fulfill({ json: [{ id: 'owned-1', name: 'My project' }, { id: 'owned-2', name: 'My project' }] });
  });
  await page.route('**/api/editor/projects/*/discovery/*/asset', async route => {
    posts++;
    assert.match((await route.request().allHeaders()).cookie || '', /scope-test=present/);
    assert.equal(route.request().method(), 'POST');
    assert.match(route.request().url(), /\/owned-1\/discovery\/job-[abcd]\/asset$/);
    if (mode === 'deny') return route.fulfill({ status: 404, json: { detail: 'Project or recording not found.' } });
    if (mode === 'disconnect') return route.abort('failed');
    await new Promise(resolve => { release = resolve; });
    const assetId = posts === 3 ? 'new-asset' : `unexpected-${posts}`;
    return route.fulfill({ status: 201, json: { project: { id: 'owned-1', assets: [{ id: assetId }] }, assetId } });
  });
  await page.goto(`${base}/import-test`);
  const section = page.getByRole('region', { name: 'Import recording into editor' });
  try { await section.getByRole('alert').filter({ hasText: 'Unlock this workspace.' }).waitFor({ timeout: 7000 }); }
  catch (error) { throw new Error(`Expected workspace error; lists=${listing}, url=${page.url()}, body=${await page.locator('body').innerText()}, pageErrors=${JSON.stringify(errors)}: ${error.message}`); }
  listDenied = false;
  await section.getByRole('button', { name: 'Retry loading projects' }).click();
  await section.getByLabel('Editing project').waitFor();
  assert.equal(await section.getByRole('option').count(), 3);
  assert.equal(await section.getByRole('option', { name: 'My project · owned-1', exact: true }).count(), 1);
  assert.equal(await section.getByRole('option', { name: 'My project · owned-2', exact: true }).count(), 1);
  assert.ok(await section.getByText(/Suggested clips and captions are not transferred yet/).isVisible());
  const button = section.getByRole('button', { name: 'Import recording', exact: true });
  assert.ok(await button.isDisabled());
  await section.getByLabel('Editing project').selectOption('owned-1');
  await button.focus(); await page.keyboard.press('Enter');
  await section.getByRole('alert').filter({ hasText: 'Project or recording not found.' }).waitFor();
  assert.equal(await page.getByLabel('import result').textContent(), '');
  mode = 'disconnect'; await button.click();
  await section.getByRole('alert').filter({ hasText: /Check the project before trying again/ }).waitFor();
  mode = 'success'; await button.click();
  await section.getByRole('button', { name: 'Importing recording…' }).waitFor();
  assert.ok(await section.getByRole('button', { name: 'Importing recording…' }).isDisabled());
  assert.ok(await section.getByRole('status').filter({ hasText: 'If you leave this analysis, the import may still finish. Check your project before trying again.' }).isVisible());
  assert.ok(await section.getByLabel('Editing project').isDisabled());
  await waitUntil(() => posts >= 3 && !!release, 'first pending import');
  await section.getByRole('button', { name: 'Importing recording…' }).dispatchEvent('click'); await delay(100); assert.equal(posts, 3, 'duplicate click must not issue a second POST');
  release(); await section.getByRole('status').filter({ hasText: 'Recording imported.' }).waitFor();
  assert.equal(await section.getByRole('link', { name: 'Open project', exact: true }).getAttribute('href'), '/editor?project=owned-1');
  assert.equal(await page.getByLabel('import result').textContent(), 'owned-1:new-asset');
  assert.ok(await section.getByRole('button', { name: 'Recording imported' }).isDisabled());
  // A pending import may complete after the selected recording changes. Its
  // result must not call the current recording's parent callback.
  await page.getByRole('button', { name: 'Recording B' }).click();
  await section.getByLabel('Editing project').waitFor();
  assert.equal(await section.getByLabel('Editing project').inputValue(), '');
  await section.getByLabel('Editing project').selectOption('owned-1');
  await section.getByRole('button', { name: 'Import recording', exact: true }).click();
  await section.getByRole('button', { name: 'Importing recording…' }).waitFor();
  await waitUntil(() => posts >= 4, 'second pending import');
  const releaseB = release;
  await page.getByRole('button', { name: 'Recording C' }).click();
  await section.getByLabel('Editing project').waitFor();
  assert.ok(await section.getByLabel('Editing project').isDisabled());
  releaseB();
  await page.waitForFunction(() => !document.querySelector('select[disabled]'));
  assert.equal(await page.getByLabel('import result').textContent(), 'owned-1:new-asset');
  assert.equal(await section.getByRole('status').count(), 0);
  // An older list response cannot replace the new recording's projects.
  listMode = 'hold';
  await page.getByRole('button', { name: 'Recording D' }).click();
  await page.waitForFunction(() => document.querySelector('[role=status]')?.textContent?.includes('Loading'));
  await waitUntil(() => !!releaseList, 'held project list');
  await page.getByRole('button', { name: 'Recording B' }).click();
  await section.getByLabel('Editing project').waitFor(); releaseList(); await delay(100);
  assert.equal(await section.getByRole('option', { name: 'Stale project' }).count(), 0);
  // Unmounting during a POST must not invoke a stale callback.
  await section.getByLabel('Editing project').selectOption('owned-1');
  await section.getByRole('button', { name: 'Import recording', exact: true }).click();
  await section.getByRole('button', { name: 'Importing recording…' }).waitFor();
  await waitUntil(() => posts >= 5, 'unmounted pending import');
  const releaseUnmounted = release;
  await page.getByRole('button', { name: 'Unmount control' }).click(); releaseUnmounted(); await delay(150);
  assert.equal(await page.getByLabel('import result').textContent(), 'owned-1:new-asset');
  assert.deepEqual(errors, []);
  console.log('PASS: source import selection, accessible state, errors, duplicate clicks and callback');
} finally {
  await browser?.close();
  if (web && web.exitCode === null && web.signalCode === null) {
    const exited = new Promise(resolve => web.once('exit', resolve)); web.kill('SIGTERM');
    await Promise.race([exited, delay(5000)]);
    if (web.exitCode === null && web.signalCode === null) { web.kill('SIGKILL'); await exited; }
  }
  await rm(temp, { recursive: true, force: true });
}
