"""Opt-in handoff lifecycle, using synthetic local FFmpeg media and ASGI."""
import asyncio
import json
import subprocess
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx
from fastapi import FastAPI
from worker import editor_api
from worker.discovery_editor import install as install_handoff
from worker.discovery_editor_snapshot import SnapshotStore
from worker.store import Store

ROOT = Path(__file__).resolve().parents[2]


class SnapshotIntegration(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.data = Path(self.temp.name).resolve()
        self.store = Store(self.data)
        self.app = FastAPI()
        @self.app.middleware('http')
        async def owner(request, call_next):
            request.state.owner = request.headers.get('x-owner', 'alice')
            return await call_next(request)
        self.service = editor_api.install(self.app, self.store, self.data, ROOT, 100 * 1024 * 1024)
        self.project, self.job = 'c' * 32, 'a' * 32
        self.service.put({'id': self.project, 'name': 'Editor', 'assets': [], 'tracks': [], 'createdAt': time.time()}, 'alice')
        folder = self.data / self.job
        folder.mkdir()
        self.source = folder / 'source.mp4'
        subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=red:s=160x90:r=30:d=1',
                        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(self.source)], check=True)
        self.state = {'id': self.job, 'owner': 'alice', 'status': 'complete', 'expires': time.time() + 600,
                      'source': str(self.source), 'source_name': 'source.mp4', 'result': {
                          'duration': 1, 'caption_source': 'automatic', 'cues': [{'start': 0, 'end': 1, 'text': 'original'}],
                          'clips': [{'id': 1, 'start': 0, 'end': 1, 'revision': 1, 'captions': [],
                                     'crop': {'format': 'vertical'}, 'burn_captions': True}]}}
        self.store.save(self.state)
        self.jobs = {self.job: self.state}
        self.guard = threading.RLock()
        install_handoff(self.app, self.service, self.store, self.jobs, self.guard, self.data, ROOT)
        self.url = f'/api/editor/projects/{self.project}/discovery/{self.job}/asset'

    def tearDown(self):
        self.service.shutdown()
        self.temp.cleanup()

    def request(self, method, url, **kwargs):
        async def run():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url='http://test') as client:
                task = asyncio.create_task(client.request(method, url, **kwargs))
                # Periodic wakeup works around this sandbox's lost cross-thread
                # event-loop wakeups for Starlette's synchronous delete routes.
                deadline = asyncio.get_running_loop().time() + 30
                while not task.done():
                    if asyncio.get_running_loop().time() >= deadline:
                        task.cancel()
                        await asyncio.gather(task, return_exceptions=True)
                        raise TimeoutError('ASGI request did not finish within 30 seconds')
                    await asyncio.sleep(.02)
                return await task
        # In this sandbox asyncio.run hangs while shutting down its default
        # executor after Starlette sync routes; close the completed loop directly.
        loop = asyncio.new_event_loop()
        try:
            return loop.run_until_complete(run())
        finally:
            loop.close()

    def test_default_is_media_only_opt_in_snapshot_is_bound_to_captured_asset(self):
        default = self.request('POST', self.url)
        self.assertEqual(default.status_code, 201, default.text)
        default_id = default.json()['assetId']
        self.assertIsNone(self.service.discovery_snapshots.read(self.project, 'alice', default_id))
        original_inspect = self.service.inspect
        def change_during_copy(path, name):
            with self.guard:
                self.state['result']['cues'][0]['text'] = 'later edit'
            return original_inspect(path, name)
        with patch.object(self.service, 'inspect', side_effect=change_during_copy):
            response = self.request('POST', self.url + '?includeSnapshot=true')
        self.assertEqual(response.status_code, 201, response.text)
        asset = response.json()['assetId']
        self.assertNotEqual(asset, default_id)
        self.assertEqual(self.service.assets(self.project)[asset]['captions'], [], 'snapshot must not overwrite asset captions')
        payload, _ = self.service.discovery_snapshots.read(self.project, 'alice', asset)
        snapshot = json.loads(payload)
        self.assertEqual(snapshot['jobId'], self.job)
        self.assertEqual(snapshot['result']['cues'][0]['text'], 'original')
        self.assertEqual(snapshot['result']['clips'][0]['captions'], [])
        self.assertTrue(snapshot['result']['clips'][0]['burn_captions'])
        self.assertIsNone(self.service.discovery_snapshots.read(self.project, 'bob', asset))
        self.store.delete(self.job)
        self.assertIsNotNone(SnapshotStore(Store(self.data)).read(self.project, 'alice', asset))

    def test_wrong_owner_and_snapshot_limits_leave_no_partial_import(self):
        denied = self.request('POST', self.url + '?includeSnapshot=true', headers={'x-owner': 'bob'})
        self.assertEqual(denied.status_code, 404)
        bob_project = 'b' * 32
        self.service.put({'id': bob_project, 'name': 'Bob', 'assets': [], 'tracks': [], 'createdAt': time.time()}, 'bob')
        bob_url = f'/api/editor/projects/{bob_project}/discovery/{self.job}/asset?includeSnapshot=true'
        self.assertEqual(self.request('POST', bob_url, headers={'x-owner': 'bob'}).status_code, 404)
        self.assertFalse(self.service.assets(bob_project))
        self.assertEqual(self.request('POST', self.url + '?includeSnapshot=invalid').status_code, 422)
        with patch('worker.discovery_editor_snapshot.MAX_SNAPSHOT_BYTES', 64):
            refused = self.request('POST', self.url + '?includeSnapshot=true')
        self.assertEqual(refused.status_code, 422, refused.text)
        self.assertIn('snapshot exceeds', refused.text)
        with patch('worker.discovery_editor_snapshot.MAX_PROJECT_SNAPSHOT_BYTES', 1):
            refused = self.request('POST', self.url + '?includeSnapshot=true')
        self.assertEqual(refused.status_code, 422, refused.text)
        self.assertIn('snapshot limit', refused.text)
        self.assertFalse(self.service.assets(self.project))
        self.assertEqual(self.service.recovery.inventory(self.project)['artifacts'], [])
        assets = self.service.directory / self.project / 'assets'
        self.assertFalse(assets.exists() and list(assets.iterdir()))
        # Explicit media-only still succeeds when a snapshot would exceed limits.
        with patch('worker.discovery_editor_snapshot.MAX_SNAPSHOT_BYTES', 64):
            self.assertEqual(self.request('POST', self.url).status_code, 201)

    def test_persisted_complete_provisional_result_is_rejected_only_for_snapshot(self):
        self.state['result']['provisional'] = True
        self.store.save(self.state)
        # Force the endpoint to resolve the completed job from its durable store.
        self.jobs.pop(self.job)
        persisted = self.store.get(self.job)
        self.assertEqual(persisted['status'], 'complete')
        self.assertIs(persisted['result']['provisional'], True)

        refused = self.request('POST', self.url + '?includeSnapshot=true')
        self.assertEqual(refused.status_code, 409, refused.text)
        self.assertIn('final analysis', refused.text)
        self.assertFalse(self.service.assets(self.project))
        self.assertEqual(self.service.recovery.inventory(self.project)['artifacts'], [])
        assets = self.service.directory / self.project / 'assets'
        self.assertFalse(assets.exists() and list(assets.iterdir()))

        # Existing media-only behavior remains available for the same recording.
        imported = self.request('POST', self.url)
        self.assertEqual(imported.status_code, 201, imported.text)
        asset = imported.json()['assetId']
        self.assertIsNone(self.service.discovery_snapshots.read(self.project, 'alice', asset))
        self.assertEqual(self.service.recovery.inventory(self.project)['artifacts'], [])

    def test_snapshot_write_failure_rolls_back_asset_snapshot_and_artifact(self):
        real_insert = self.service.discovery_snapshots.insert
        def fail_after_insert(db, project, owner, asset, payload, digest):
            real_insert(db, project, owner, asset, payload, digest)
            raise ValueError('simulated post-insert failure')
        with patch.object(self.service.discovery_snapshots, 'insert', side_effect=fail_after_insert):
            response = self.request('POST', self.url + '?includeSnapshot=true')
        self.assertEqual(response.status_code, 422)
        self.assertIn('simulated post-insert failure', response.text)
        self.assertFalse(self.service.assets(self.project))
        self.assertEqual(self.service.recovery.inventory(self.project)['artifacts'], [])
        with self.store.connection() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM editor_discovery_snapshots').fetchone()[0], 0)
        assets = self.service.directory / self.project / 'assets'
        self.assertFalse(assets.exists() and list(assets.iterdir()))

    def test_real_asset_and_project_deletion_remove_snapshots(self):
        first = self.request('POST', self.url + '?includeSnapshot=true')
        self.assertEqual(first.status_code, 201, first.text)
        asset = first.json()['assetId']
        endpoint = f'/api/editor/projects/{self.project}/assets/{asset}'
        self.assertEqual(self.request('DELETE', endpoint, headers={'x-owner': 'bob'}).status_code, 404)
        self.assertIsNotNone(self.service.discovery_snapshots.read(self.project, 'alice', asset))
        self.assertEqual(self.request('DELETE', endpoint).status_code, 200)
        with self.store.connection() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM editor_discovery_snapshots').fetchone()[0], 0)
        second = self.request('POST', self.url + '?includeSnapshot=true')
        self.assertEqual(second.status_code, 201, second.text)
        self.assertEqual(self.request('DELETE', f'/api/editor/projects/{self.project}').status_code, 200)
        with self.store.connection() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM editor_discovery_snapshots').fetchone()[0], 0)

    def test_cleanup_failure_rolls_back_asset_deletion(self):
        response = self.request('POST', self.url + '?includeSnapshot=true')
        self.assertEqual(response.status_code, 201, response.text)
        asset = response.json()['assetId']
        real_remove = self.service.discovery_snapshots.remove_asset
        def fail_after_remove(db, project, asset_id):
            real_remove(db, project, asset_id)
            raise RuntimeError('simulated cleanup failure')
        with patch.object(self.service.discovery_snapshots, 'remove_asset', side_effect=fail_after_remove):
            with self.assertRaises(Exception):
                self.request('DELETE', f'/api/editor/projects/{self.project}/assets/{asset}')
        self.assertIn(asset, self.service.assets(self.project))
        self.assertIsNotNone(self.service.discovery_snapshots.read(self.project, 'alice', asset))
        self.assertTrue(Path(self.service.assets(self.project)[asset]['path']).is_file())


if __name__ == '__main__':
    unittest.main()
