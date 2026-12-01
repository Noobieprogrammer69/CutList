"""Real gesture-planner -> owned API -> FFmpeg timing/source verification.

This does not substitute for ordinary browser pointer/drag acceptance.
"""
import asyncio
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
import unittest
from unittest.mock import patch

import httpx
import numpy as np
from fastapi import FastAPI
from worker import main
from worker.editor_api import install
from worker.store import Store

ROOT = Path(__file__).resolve().parents[2]


class TimelineGestureContractTest(unittest.IsolatedAsyncioTestCase):
    async def test_gesture_ranges_reopen_render_order_gaps_audio_and_immutable_source(self):
        async def heartbeat():
            while True:
                await asyncio.sleep(.025)
        pulse = asyncio.create_task(heartbeat())
        try:
            await asyncio.wait_for(self.exercise_gesture_graph(), timeout=75)
        finally:
            pulse.cancel()
            try:
                await pulse
            except asyncio.CancelledError:
                pass

    async def exercise_gesture_graph(self):
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            recording = folder / 'four-colors.mp4'
            inputs = []
            for color in ['red', 'green', 'blue', 'yellow']:
                inputs += ['-f', 'lavfi', '-i', f'color={color}:s=320x180:r=30:d=1']
            subprocess.run(['ffmpeg', '-hide_banner', '-v', 'error', '-nostdin', '-y', '-threads', '1', *inputs,
                            '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=4',
                            '-filter_complex_threads', '1', '-filter_complex', '[0:v][1:v][2:v][3:v]concat=n=4:v=1:a=0[v]',
                            '-map', '[v]', '-map', '4:a', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', str(recording)],
                           check=True, capture_output=True, timeout=20)
            original = recording.read_bytes()
            digest = hashlib.sha256(original).hexdigest()
            store = Store(directory)
            with patch.object(main, 'store', store), patch.dict(os.environ, {'CUTLIST_ACCESS_KEY': '', 'CUTLIST_SECURE_COOKIE': 'false'}):
                app = FastAPI()
                app.middleware('http')(main.private_workspace)
                service = install(app, store, folder, ROOT)
                try:
                    transport = httpx.ASGITransport(app=app)
                    async with httpx.AsyncClient(transport=transport, base_url='http://localhost:3000') as client:
                        response = await client.post('/api/editor/projects', json={'name': 'Timeline gesture contract'})
                        self.assertEqual(response.status_code, 201, response.text)
                        base = '/api/editor/projects/' + response.json()['id']
                        response = await client.post(base + '/assets?name=four-colors.mp4', content=original, headers={'content-type': 'video/mp4'})
                        self.assertEqual(response.status_code, 201, response.text)
                        project = response.json()
                        process = subprocess.run(['node', str(ROOT / 'tests/editor-timeline-fixture.mjs')], input=json.dumps(project), text=True,
                                                 capture_output=True, cwd=ROOT, timeout=20)
                        self.assertEqual(process.returncode, 0, process.stderr)
                        graph = json.loads(process.stdout)
                        expected = [[15, 75, 30], [60, 0, 30], [120, 90, 30]]
                        self.assertEqual([[c['startFrame'], c['sourceInFrame'], c['durationFrames']] for c in graph['tracks'][0]['clips']], expected)
                        response = await client.put(base, json=graph)
                        self.assertEqual(response.status_code, 200, response.text)
                        saved = response.json()
                        reopened = (await client.get(base)).json()
                        self.assertEqual(reopened['tracks'], graph['tracks'])
                        self.assertEqual(reopened['revision'], saved['revision'])
                        self.assertTrue(client.cookies.get('cutlist_session'))
                        async with httpx.AsyncClient(transport=transport, base_url='http://localhost:3000') as outsider:
                            self.assertEqual((await outsider.get(base)).status_code, 404)
                            self.assertEqual((await outsider.get(saved['assets'][0]['url'])).status_code, 404)
                        response = await client.post(base + '/exports', json={'revision': saved['revision']})
                        self.assertEqual(response.status_code, 202, response.text)
                        job = response.json()
                        deadline = time.monotonic() + 60
                        while job['status'] in {'queued', 'running'} and time.monotonic() < deadline:
                            await asyncio.sleep(.03)
                            response = await client.get(base + '/exports/' + job['id'])
                            self.assertEqual(response.status_code, 200, response.text)
                            job = response.json()
                        self.assertEqual(job['status'], 'completed', job)
                        response = await client.get(job['url'])
                        self.assertEqual(response.status_code, 200, response.text)
                        target = folder / 'gesture-output.mp4'
                        target.write_bytes(response.content)
                        metadata = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', str(target)], timeout=10))
                        video = next(stream for stream in metadata['streams'] if stream['codec_type'] == 'video')
                        self.assertEqual((video['width'], video['height'], int(video['nb_frames'])), (320, 180, 150))
                        self.assertAlmostEqual(float(metadata['format']['duration']), 5, delta=1 / 30 + .002)
                        pixels = subprocess.check_output(['ffmpeg', '-v', 'error', '-threads', '1', '-i', str(target), '-filter_threads', '1',
                                                          '-vf', 'crop=2:2:158:88,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], timeout=15)
                        rgb = np.frombuffer(pixels, dtype=np.uint8).reshape(-1, 3)
                        self.assertEqual(len(rgb), 150)
                        for start, end in [(0, 14), (46, 59), (91, 119)]:
                            self.assertLess(int(rgb[start:end + 1].max()), 50, 'timeline gaps must stay empty')
                        self.assertTrue(np.all(rgb[16:30, 2] > 200), 'trimmed source first shows blue')
                        self.assertTrue(np.all(rgb[16:30, 0] < 70))
                        self.assertTrue(np.all(rgb[31:45, :2] > 200), 'trimmed source then shows yellow')
                        self.assertTrue(np.all(rgb[61:90, 0] > 200), 'reordered earlier footage stays red')
                        self.assertTrue(np.all(rgb[61:90, 1:] < 70))
                        self.assertTrue(np.all(rgb[121:150, :2] > 200), 'reused source after free move stays yellow')
                        audio = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', str(target), '-f', 'f32le', '-ac', '1', '-ar', '48000', '-'], timeout=15)
                        samples = np.frombuffer(audio, dtype='<f4')
                        self.assertGreater(float(np.std(samples[28000:65000])), .02)
                        self.assertLess(float(np.std(samples[150000:180000])), .002, 'silent timeline gaps retain no footage audio')
                        source = await client.get(saved['assets'][0]['url'])
                        self.assertEqual(source.status_code, 200)
                        self.assertEqual(hashlib.sha256(source.content).hexdigest(), digest)
                        self.assertEqual(hashlib.sha256(recording.read_bytes()).hexdigest(), digest)
                finally:
                    service.shutdown()
