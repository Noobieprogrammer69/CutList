"""Real sample discovery -> opt-in snapshot, isolated in its own process.

This exercises the actual ASGI worker and bundled sample (not a fabricated
result). It uses no cloud model or paid service. The child gets a disposable
CUTLIST_DATA directory so test discovery cannot change a developer workspace.
"""
import asyncio
import copy
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest

ROOT = Path(__file__).resolve().parents[2]


class RealSampleSnapshotTest(unittest.TestCase):
    def test_real_completed_sample_snapshot(self):
        with tempfile.TemporaryDirectory(prefix='cutlist-snapshot-sample-') as data:
            env = {**os.environ, 'CUTLIST_DATA': data, 'CUTLIST_ACCESS_KEY': '',
                   'PYTHONPATH': str(ROOT), 'PYTHONUNBUFFERED': '1'}
            child = subprocess.run([sys.executable, str(Path(__file__).resolve()), '--child'], cwd=ROOT,
                                   env=env, capture_output=True, text=True, timeout=150)
            self.assertEqual(child.returncode, 0, f'Child failed ({child.returncode}):\n{child.stdout}\n{child.stderr}')
            self.assertIn('PASS real sample snapshot', child.stdout)


async def real_sample_child():
    import httpx
    from worker import main as worker
    from worker.discovery_editor_ranges import prepare_discovery_frames

    async def heartbeat():
        while True:
            await asyncio.sleep(.025)

    beat = asyncio.create_task(heartbeat())
    try:
        transport = httpx.ASGITransport(app=worker.app)
        async with httpx.AsyncClient(transport=transport, base_url='http://test') as alice, \
                   httpx.AsyncClient(transport=transport, base_url='http://test') as bob:
            # Each isolated client receives its own real local workspace cookie.
            response = await alice.post('/api/editor/projects', json={'name': 'Sample editor'})
            assert response.status_code == 201, response.text
            project = response.json()['id']
            other = await bob.post('/api/editor/projects', json={'name': 'Other workspace'})
            assert other.status_code == 201, other.text
            other_project = other.json()['id']
            assert project != other_project
            response = await alice.post('/api/jobs', data={
                'sample': 'true', 'sample_captions': 'true', 'sample_replays': 'false',
                'auto_transcribe': 'false', 'content_review': 'false', 'maximum': '30'})
            assert response.status_code == 202, response.text
            job = response.json()['id']
            deadline = time.monotonic() + 90
            while time.monotonic() < deadline:
                response = await alice.get(f'/api/jobs/{job}')
                assert response.status_code == 200, response.text
                state = response.json()
                if state['status'] == 'complete':
                    break
                assert state['status'] not in {'error', 'cancelled'}, state
                await asyncio.sleep(.05)
            else:
                raise AssertionError('Sample analysis did not finish within 90 seconds')
            result = state['result']
            assert result['media_kind'] == 'video' and result['caption_source'] == 'sample'
            assert result['cues'] and result['clips'] and not result['provisional']
            clip = result['clips'][0]
            # Exercise actual clip edits: deliberately empty captions must stay empty.
            edited = await alice.patch(f'/api/jobs/{job}/clips/{clip["id"]}',
                                       json={'revision': clip['revision'], 'title': 'Edited sample', 'captions': []})
            assert edited.status_code == 200, edited.text
            assert edited.json()['captions'] == [] and edited.json()['revision'] == clip['revision'] + 1
            with worker.guard:
                # Check live, not a response JSON round-trip: unexpected tuple,
                # NumPy scalar, non-string key or nonfinite value must be visible.
                before = copy.deepcopy(worker.jobs[job]['result'])
            persisted = worker.store.get(job)
            assert persisted['status'] == 'complete' and persisted['result']['provisional'] is False
            assert persisted['result'] == before, 'Completed sample results must be durably saved'
            # The snapshot request below must resolve the durable completed job.
            worker.jobs.pop(job)
            endpoint = f'/api/editor/projects/{project}/discovery/{job}/asset?includeSnapshot=true'
            assert (await bob.post(endpoint)).status_code == 404
            other_endpoint = f'/api/editor/projects/{other_project}/discovery/{job}/asset?includeSnapshot=true'
            assert (await bob.post(other_endpoint)).status_code == 404
            start = time.time()
            imported = await alice.post(endpoint)
            finished = time.time()
            assert imported.status_code == 201, imported.text
            body = imported.json()
            asset_id = body['assetId']
            asset = next(a for a in body['project']['assets'] if a['id'] == asset_id)
            assert asset['captions'] == []
            owner = worker.store.get(job)['owner']
            payload, digest = worker.editor_service.discovery_snapshots.read(project, owner, asset_id)
            snapshot = json.loads(payload)
            assert digest == hashlib.sha256(payload).hexdigest()
            assert snapshot['jobId'] == job and start <= snapshot['capturedAt'] <= finished
            assert snapshot['result'] == before, 'Full live result must survive without silent coercion or loss'
            saved_clip = next(c for c in snapshot['result']['clips'] if c['id'] == clip['id'])
            assert saved_clip['title'] == 'Edited sample' and saved_clip['captions'] == []
            converted = prepare_discovery_frames(snapshot['result'], asset['durationFrames'])
            assert converted['captions'] and converted['captionSource'] == 'sample'
            candidate = next(c for c in converted['clips'] if c['id'] == clip['id'])
            assert candidate['clipEdited'] and candidate['clipCaptionsEmpty']
            media = await alice.get(asset['url'])
            assert media.status_code == 200, media.text
            expected = (ROOT / 'public/sample/studio-notes.mp4').read_bytes()
            assert hashlib.sha256(media.content).digest() == hashlib.sha256(expected).digest()
            assert (await bob.get(asset['url'])).status_code == 404
            assert worker.editor_service.discovery_snapshots.read(project, worker.store.get(job)['owner'] + '-stranger', asset_id) is None
            print(f'PASS real sample snapshot: {len(result["cues"])} cues, {len(result["clips"])} clips; owner checks and original bytes verified')
    finally:
        beat.cancel()
        await asyncio.gather(beat, return_exceptions=True)
        worker.editor_service.shutdown()
        worker.pool.shutdown(wait=True, cancel_futures=True)
        worker.export_pool.shutdown(wait=True, cancel_futures=True)
        worker.workspace_pool.shutdown(wait=True, cancel_futures=True)


if __name__ == '__main__':
    if '--child' in sys.argv:
        asyncio.run(real_sample_child())
    else:
        unittest.main()
