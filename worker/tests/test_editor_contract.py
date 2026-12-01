"""Client reducer -> real cookie-scoped API -> FFmpeg contract verification."""
import asyncio
import io
import json
import math
import os
from pathlib import Path
import subprocess
import tempfile
import time
import unittest
from unittest.mock import patch
import wave

import httpx
from fastapi import FastAPI
from worker.store import Store
from worker import main
from worker.editor_api import install

ROOT = Path(__file__).resolve().parents[2]


class ClientGraphContractTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        # Keep in-process transport responsive in restricted event-loop runners.
        async def heartbeat():
            while True:
                await asyncio.sleep(.025)
        self.heartbeat = asyncio.create_task(heartbeat())

    async def asyncTearDown(self):
        self.heartbeat.cancel()
        try:
            await self.heartbeat
        except asyncio.CancelledError:
            pass

    async def test_client_commands_save_reopen_and_export_under_real_workspace_cookie(self):
        await asyncio.wait_for(self.exercise_client_graph(), timeout=75)

    async def exercise_client_graph(self):
        with tempfile.TemporaryDirectory() as directory:
            store = Store(directory)
            with patch.object(main, 'store', store), patch.dict(os.environ, {'CUTLIST_ACCESS_KEY':'', 'CUTLIST_SECURE_COOKIE':'false'}):
                app = FastAPI()
                app.middleware('http')(main.private_workspace)
                service = install(app, store, Path(directory), ROOT)
                try:
                    transport = httpx.ASGITransport(app=app)
                    async with httpx.AsyncClient(transport=transport, base_url='http://localhost:3000') as client:
                        result = await client.post('/api/editor/projects', json={'name':'Client milestone'})
                        self.assertEqual(result.status_code, 201, result.text)
                        project = result.json()
                        base = '/api/editor/projects/' + project['id']
                        result = await client.post(base + '/sample')
                        self.assertEqual(result.status_code, 200, result.text)
                        project = result.json()
                        # Real, local music asset; no fixture result or renderer substitution.
                        raw = io.BytesIO()
                        with wave.open(raw, 'wb') as output:
                            output.setnchannels(1); output.setsampwidth(2); output.setframerate(8000)
                            import array
                            samples = array.array('h', (int(2000*math.sin(2*math.pi*330*i/8000)) for i in range(8000*6)))
                            output.writeframes(samples.tobytes())
                        result = await client.post(base + '/assets?name=music.wav', content=raw.getvalue(), headers={'content-type':'audio/wav'})
                        self.assertEqual(result.status_code, 201, result.text)
                        project = result.json()
                        process = subprocess.run(['node', str(ROOT/'tests/editor-fixture.mjs')], input=json.dumps(project), capture_output=True, text=True, cwd=ROOT, timeout=20)
                        self.assertEqual(process.returncode, 0, process.stderr)
                        graph = json.loads(process.stdout)
                        self.assertEqual([c['sourceInFrame'] for c in graph['tracks'][0]['clips']], [120,0])
                        result = await client.put(base, json=graph)
                        self.assertEqual(result.status_code, 200, result.text)
                        saved = result.json()
                        self.assertEqual(saved['tracks'], graph['tracks'])
                        reopened = (await client.get(base)).json()
                        self.assertEqual(reopened['tracks'], graph['tracks'])
                        # Actual cookie middleware, not a synthetic x-owner header.
                        self.assertTrue(client.cookies.get('cutlist_session'))
                        async with httpx.AsyncClient(transport=transport, base_url='http://localhost:3000') as outsider:
                            self.assertEqual((await outsider.get(base)).status_code,404)
                            self.assertEqual((await outsider.get(saved['assets'][0]['url'])).status_code,404)
                        denied = await client.put(base, json=saved, headers={'origin':'https://untrusted.invalid'})
                        self.assertEqual(denied.status_code,403)
                        result = await client.post(base+'/exports', json={'revision':saved['revision']})
                        self.assertEqual(result.status_code,202,result.text)
                        job = result.json()
                        deadline=time.monotonic()+60
                        while job['status'] in {'queued','running'} and time.monotonic()<deadline:
                            await asyncio.sleep(.03)
                            job=(await client.get(base+'/exports/'+job['id'])).json()
                        self.assertEqual(job['status'],'completed',job)
                        download=await client.get(job['url'])
                        self.assertEqual(download.status_code,200)
                        target=Path(directory)/'verified.mp4';target.write_bytes(download.content)
                        metadata=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(target)]))
                        video=next(s for s in metadata['streams'] if s['codec_type']=='video')
                        self.assertEqual(int(video['nb_frames']),150)
                        self.assertEqual((video['width'],video['height']),(640,360))
                        self.assertAlmostEqual(float(metadata['format']['duration']),5,delta=1/30+.002)
                        self.assertTrue(any(s['codec_type']=='audio' for s in metadata['streams']))
                finally:
                    service.shutdown()
