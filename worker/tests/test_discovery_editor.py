"""Synthetic, local-only tests for the unexposed discovery handoff primitive."""
import asyncio
import errno
import os
import subprocess
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx
from fastapi import FastAPI, HTTPException
from worker.discovery_editor import import_original, install
from worker.editor_api import EditorService
from worker.store import Store

ROOT = Path(__file__).resolve().parents[2]


class DiscoveryEditorImport(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.data = Path(self.temp.name).resolve()
        self.store = Store(self.data)
        self.service = EditorService(self.store, self.data, ROOT, 1024 * 1024 * 100)
        self.owner, self.job, self.project = 'alice', 'a' * 32, 'b' * 32
        directory = self.data / self.job
        directory.mkdir()
        self.source = directory / 'source.mp4'
        subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=red:s=160x90:r=30:d=1',
                        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(self.source)], check=True)
        self.original = self.source.read_bytes()
        self.state = {'id': self.job, 'owner': self.owner, 'status': 'complete', 'expires': time.time() + 600,
                      'source': str(self.source), 'source_name': 'original.mp4', 'result': {'duration': 1}}
        self.store.save(self.state)
        self.jobs = {self.job: self.state}
        self.guard = threading.RLock()
        self.service.put({'id': self.project, 'name': 'Editor', 'assets': [], 'tracks': [], 'createdAt': time.time()}, self.owner)

    def tearDown(self):
        self.service.shutdown()
        self.temp.cleanup()

    def transfer(self, owner='alice', job=None, project=None):
        return import_original(self.service, self.store, self.jobs, self.guard, self.data, ROOT,
                               job or self.job, project or self.project, owner)['project']

    def test_durable_asset_survives_discovery_deletion(self):
        graph = self.transfer()
        self.assertEqual(len(graph['assets']), 1)
        public = graph['assets'][0]
        self.assertNotIn('path', public)
        private = self.service.assets(self.project)[public['id']]
        path = Path(private['path'])
        self.assertTrue(path.is_relative_to(self.service.directory / self.project / 'assets'))
        self.assertNotEqual((path.stat().st_dev, path.stat().st_ino), (self.source.stat().st_dev, self.source.stat().st_ino))
        self.source.write_bytes(b'changed independently after import')
        self.assertEqual(path.read_bytes(), self.original)
        self.source.unlink()
        self.store.delete(self.job)
        self.assertEqual(path.read_bytes(), self.original)
        self.assertEqual(self.service.owned(self.project, self.owner)['assets'][0]['id'], public['id'])
        self.assertEqual(self.service.recovery.inventory(self.project)['artifacts'], [])

    def test_deleted_source_during_copy_uses_open_descriptor(self):
        def disappeared(*args):
            self.source.unlink()
            raise OSError(errno.EOPNOTSUPP, 'simulate copy fallback after retention cleanup')
        with patch('worker.discovery_editor.fcntl.ioctl', side_effect=disappeared):
            graph = self.transfer()
        private = self.service.assets(self.project)[graph['assets'][0]['id']]
        self.assertEqual(Path(private['path']).read_bytes(), self.original)

    def test_replaced_source_during_copy_uses_open_descriptor(self):
        def replaced(*args):
            self.source.unlink()
            self.source.write_bytes(b'not the authorized open recording')
            raise OSError(errno.EOPNOTSUPP, 'simulate copy fallback after replacement')
        with patch('worker.discovery_editor.fcntl.ioctl', side_effect=replaced):
            graph = self.transfer()
        private = self.service.assets(self.project)[graph['assets'][0]['id']]
        self.assertEqual(Path(private['path']).read_bytes(), self.original)

    def test_returned_asset_id_survives_concurrent_project_asset_addition(self):
        original_inspect = self.service.inspect
        inserted = []
        def inspect_with_other_addition(path, name):
            asset = original_inspect(path, name)
            other_path = self.service.directory / self.project / 'assets' / ('e' * 32)
            other_path.write_bytes(self.original)
            other = {**asset, 'name':'Other recording', 'path':str(other_path)}
            self.service.add_asset(self.project, self.owner, other)
            inserted.append(other['id'])
            return asset
        with patch.object(self.service, 'inspect', side_effect=inspect_with_other_addition):
            result = import_original(self.service, self.store, self.jobs, self.guard, self.data, ROOT,
                                     self.job, self.project, self.owner)
        ids = {asset['id'] for asset in result['project']['assets']}
        self.assertEqual(len(ids), 2)
        self.assertIn(result['assetId'], ids)
        self.assertNotEqual(result['assetId'], inserted[0])
        self.assertEqual(Path(self.service.assets(self.project)[result['assetId']]['path']).read_bytes(), self.original)

    def test_cross_owner_expired_and_incomplete_are_rejected(self):
        for owner, job, expected in [('bob', self.job, 404), ('alice', 'c' * 32, 404)]:
            with self.subTest(owner=owner, job=job), self.assertRaises(HTTPException) as error:
                self.transfer(owner=owner, job=job)
            self.assertEqual(error.exception.status_code, expected)
        bob_project = 'd' * 32
        self.service.put({'id': bob_project, 'name': 'Bob', 'assets': [], 'tracks': [], 'createdAt': time.time()}, 'bob')
        with self.assertRaises(HTTPException) as error:
            self.transfer(owner='bob', project=bob_project)
        self.assertEqual(error.exception.status_code, 404, 'owning the destination must not grant access to another owner’s discovery job')
        self.assertFalse(self.service.assets(bob_project))
        self.state['expires'] = time.time() - 1
        self.store.save(self.state)
        with self.assertRaises(HTTPException) as error:
            self.transfer()
        self.assertEqual(error.exception.status_code, 404)
        self.state.update(expires=time.time() + 600, status='running')
        self.store.save(self.state)
        with self.assertRaises(HTTPException) as error:
            self.transfer()
        self.assertEqual(error.exception.status_code, 409)
        self.assertFalse(self.service.assets(self.project))
        self.assertFalse(self.service.uploads)

    def test_deleted_before_open_leaves_no_asset(self):
        self.source.unlink()
        with self.assertRaises(HTTPException) as error:
            self.transfer()
        self.assertEqual(error.exception.status_code, 409)
        self.assertFalse(self.service.assets(self.project))
        self.assertFalse(self.service.uploads)

    def test_untrusted_or_symlink_source_cannot_escape_job_directory(self):
        other = self.data / 'elsewhere.mp4'
        other.write_bytes(self.original)
        self.state['source'] = str(other)
        self.store.save(self.state)
        with self.assertRaises(HTTPException) as error:
            self.transfer()
        self.assertEqual(error.exception.status_code, 409)
        self.source.unlink()
        self.source.symlink_to(other)
        self.state['source'] = str(self.source)
        self.store.save(self.state)
        with self.assertRaises(HTTPException) as error:
            self.transfer()
        self.assertEqual(error.exception.status_code, 409)
        self.assertFalse(self.service.assets(self.project))

    def test_fifo_source_without_writer_is_rejected_without_blocking(self):
        self.source.unlink()
        os.mkfifo(self.source)
        errors = []
        def run_import():
            try:
                self.transfer()
            except Exception as error:
                errors.append(error)
        worker = threading.Thread(target=run_import, daemon=True)
        worker.start()
        worker.join(1)
        if worker.is_alive():
            # Unblock a broken blocking-open implementation before failing.
            try:
                writer = os.open(self.source, os.O_WRONLY | os.O_NONBLOCK)
                os.close(writer)
            finally:
                worker.join(2)
            self.fail('FIFO open blocked with no writer')
        self.assertEqual(len(errors), 1)
        self.assertIsInstance(errors[0], HTTPException)
        self.assertEqual(errors[0].status_code, 409)
        self.assertFalse(self.service.assets(self.project))
        self.assertFalse(self.service.uploads)

    def test_failed_probe_cleans_uncommitted_destination(self):
        with patch.object(self.service, 'inspect', side_effect=ValueError('unsupported')):
            with self.assertRaises(ValueError):
                self.transfer()
        self.assertFalse(self.service.assets(self.project))
        self.assertEqual(self.service.recovery.inventory(self.project)['artifacts'], [])
        self.assertEqual(list((self.service.directory / self.project / 'assets').iterdir()), [])
        self.assertFalse(self.service.uploads)

    def test_cancelled_copy_cleans_artifact_and_does_not_commit(self):
        calls = 0
        def check():
            nonlocal calls
            calls += 1
            if calls >= 2:
                raise HTTPException(409, 'Import cancelled.')
        with patch('worker.discovery_editor.fcntl.ioctl', side_effect=OSError(errno.EOPNOTSUPP, 'fallback')):
            with self.assertRaises(HTTPException) as error:
                import_original(self.service, self.store, self.jobs, self.guard, self.data, ROOT,
                                self.job, self.project, self.owner, check)
        self.assertEqual(error.exception.status_code, 409)
        self.assertFalse(self.service.assets(self.project))
        self.assertEqual(self.service.recovery.inventory(self.project)['artifacts'], [])
        self.assertFalse(self.service.uploads)

    def test_source_mutation_during_copy_is_rejected(self):
        def mutate(*args):
            with self.source.open('ab') as output:
                output.write(b'changed')
            raise OSError(errno.EOPNOTSUPP, 'fallback')
        with patch('worker.discovery_editor.fcntl.ioctl', side_effect=mutate):
            with self.assertRaises(HTTPException) as error:
                self.transfer()
        self.assertEqual(error.exception.status_code, 409)
        self.assertFalse(self.service.assets(self.project))
        self.assertEqual(self.service.recovery.inventory(self.project)['artifacts'], [])

    def test_size_limit_and_concurrent_import_are_enforced(self):
        self.service.maximum = len(self.original) - 1
        with self.assertRaises(HTTPException) as error:
            self.transfer()
        self.assertEqual(error.exception.status_code, 413)
        self.assertFalse(self.service.assets(self.project))
        self.assertFalse(self.service.uploads)
        self.service.uploads.add(self.project)
        with self.assertRaises(HTTPException) as error:
            self.transfer()
        self.assertEqual(error.exception.status_code, 409)

    def test_real_endpoint_checks_both_owners_and_returns_durable_asset(self):
        app = FastAPI()
        @app.middleware('http')
        async def owners(request, call_next):
            request.state.owner = request.headers.get('x-owner', 'alice')
            return await call_next(request)
        install(app, self.service, self.store, self.jobs, self.guard, self.data, ROOT)
        bob_project = 'd' * 32
        self.service.put({'id': bob_project, 'name': 'Bob', 'assets': [], 'tracks': [], 'createdAt': time.time()}, 'bob')
        async def exercise():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://test') as client:
                endpoint = f'/api/editor/projects/{bob_project}/discovery/{self.job}/asset'
                self.assertEqual((await client.post(endpoint, headers={'x-owner':'bob'})).status_code, 404)
                endpoint = f'/api/editor/projects/{self.project}/discovery/{self.job}/asset'
                self.assertEqual((await client.post(endpoint, headers={'x-owner':'bob'})).status_code, 404)
                response = await client.post(endpoint)
                self.assertEqual(response.status_code, 201, response.text)
                return response.json()
        response = asyncio.run(exercise())
        self.assertEqual(set(response), {'project', 'assetId'})
        graph = response['project']
        self.assertEqual(len(graph['assets']), 1)
        self.assertEqual(response['assetId'], graph['assets'][0]['id'])
        self.assertNotIn('path', graph['assets'][0])
        private = self.service.assets(self.project)[graph['assets'][0]['id']]
        self.source.write_bytes(b'discovery source rewritten after import')
        self.assertEqual(Path(private['path']).read_bytes(), self.original)

    def test_endpoint_reports_decode_failure_and_releases_import_lease(self):
        app = FastAPI()
        @app.middleware('http')
        async def owner(request, call_next):
            request.state.owner = 'alice'
            return await call_next(request)
        install(app, self.service, self.store, self.jobs, self.guard, self.data, ROOT)
        async def exercise():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://test') as client:
                return await client.post(f'/api/editor/projects/{self.project}/discovery/{self.job}/asset')
        with patch.object(self.service, 'inspect', side_effect=ValueError('Unsupported synthetic media')):
            response = asyncio.run(exercise())
        self.assertEqual(response.status_code, 422, response.text)
        self.assertIn('Unsupported synthetic media', response.text)
        self.assertFalse(self.service.assets(self.project))
        self.assertFalse(self.service.uploads)

    def test_endpoint_rejects_excess_concurrent_imports(self):
        app = FastAPI()
        @app.middleware('http')
        async def owner(request, call_next):
            request.state.owner = 'alice'
            return await call_next(request)
        install(app, self.service, self.store, self.jobs, self.guard, self.data, ROOT)
        async def exercise():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://test') as client:
                return await client.post(f'/api/editor/projects/{self.project}/discovery/{self.job}/asset')
        self.assertTrue(self.service.discovery_slots.acquire(blocking=False))
        self.assertTrue(self.service.discovery_slots.acquire(blocking=False))
        try:
            response = asyncio.run(exercise())
        finally:
            self.service.discovery_slots.release()
            self.service.discovery_slots.release()
        self.assertEqual(response.status_code, 429)
        self.assertFalse(self.service.assets(self.project))

    def test_cancelled_endpoint_does_not_commit_or_leave_import_lease(self):
        app = FastAPI()
        install(app, self.service, self.store, self.jobs, self.guard, self.data, ROOT)
        entered, release = threading.Event(), threading.Event()
        def blocked_probe(*args):
            entered.set()
            if not release.wait(5):
                raise RuntimeError('test did not release probe')
            return {'kind': 'video', 'name': 'source', 'captions': []}
        async def exercise():
            path = f'/api/editor/projects/{self.project}/discovery/{self.job}/asset'
            scope = {'type':'http', 'asgi':{'version':'3.0'}, 'http_version':'1.1', 'method':'POST',
                     'scheme':'http', 'path':path, 'raw_path':path.encode(), 'query_string':b'', 'headers':[],
                     'client':('127.0.0.1', 1234), 'server':('test', 80), 'state':{'owner':'alice'}}
            async def receive():
                await asyncio.Event().wait()
            async def send(_message):
                pass
            task = asyncio.create_task(app(scope, receive, send))
            try:
                for _ in range(500):
                    if entered.is_set(): break
                    await asyncio.sleep(.01)
                self.assertTrue(entered.is_set(), 'import never reached probe')
                task.cancel()
                await asyncio.sleep(.05)
                release.set()
                with self.assertRaises(asyncio.CancelledError):
                    await asyncio.wait_for(task, 3)
            finally:
                release.set()
        with patch.object(self.service, 'inspect', side_effect=blocked_probe):
            asyncio.run(exercise())
        self.assertFalse(self.service.assets(self.project))
        self.assertFalse(self.service.uploads)
        self.assertEqual(self.service.recovery.inventory(self.project)['artifacts'], [])

    def test_observed_disconnect_cancels_before_commit(self):
        app = FastAPI()
        install(app, self.service, self.store, self.jobs, self.guard, self.data, ROOT)
        entered, release = threading.Event(), threading.Event()
        def blocked_probe(*args):
            entered.set()
            if not release.wait(5):
                raise RuntimeError('test did not release probe')
            return {'kind': 'video', 'name': 'source', 'captions': []}
        async def exercise():
            path = f'/api/editor/projects/{self.project}/discovery/{self.job}/asset'
            scope = {'type':'http', 'asgi':{'version':'3.0'}, 'http_version':'1.1', 'method':'POST',
                     'scheme':'http', 'path':path, 'raw_path':path.encode(), 'query_string':b'', 'headers':[],
                     'client':('127.0.0.1', 1234), 'server':('test', 80), 'state':{'owner':'alice'}}
            disconnected = asyncio.Event(); messages = []
            async def receive():
                await disconnected.wait()
                return {'type':'http.disconnect'}
            async def send(message):
                messages.append(message)
            task = asyncio.create_task(app(scope, receive, send))
            try:
                for _ in range(500):
                    if entered.is_set(): break
                    await asyncio.sleep(.01)
                self.assertTrue(entered.is_set())
                disconnected.set()
                await asyncio.sleep(.3)
                release.set()
                await asyncio.wait_for(task, 3)
                return messages
            finally:
                release.set()
        try:
            with patch.object(self.service, 'inspect', side_effect=blocked_probe):
                messages = asyncio.run(exercise())
        finally:
            release.set()
        self.assertEqual(next(message['status'] for message in messages if message['type']=='http.response.start'), 409)
        self.assertFalse(self.service.assets(self.project))
        self.assertFalse(self.service.uploads)

    def test_repeated_request_cancellation_keeps_slot_until_worker_finishes(self):
        app = FastAPI()
        install(app, self.service, self.store, self.jobs, self.guard, self.data, ROOT)
        entered, release = threading.Event(), threading.Event()
        def blocked_probe(*args):
            entered.set()
            if not release.wait(5):
                raise RuntimeError('test did not release probe')
            return {'kind': 'video', 'name': 'source', 'captions': []}
        async def exercise():
            path = f'/api/editor/projects/{self.project}/discovery/{self.job}/asset'
            scope = {'type':'http', 'asgi':{'version':'3.0'}, 'http_version':'1.1', 'method':'POST',
                     'scheme':'http', 'path':path, 'raw_path':path.encode(), 'query_string':b'', 'headers':[],
                     'client':('127.0.0.1', 1234), 'server':('test', 80), 'state':{'owner':'alice'}}
            async def receive(): await asyncio.Event().wait()
            async def send(_message): pass
            task = asyncio.create_task(app(scope, receive, send))
            try:
                for _ in range(500):
                    if entered.is_set(): break
                    await asyncio.sleep(.01)
                self.assertTrue(entered.is_set())
                task.cancel()
                await asyncio.sleep(.05)
                task.cancel()
                with self.assertRaises(asyncio.CancelledError): await asyncio.wait_for(task, 3)
                self.assertEqual(self.service.discovery_imports, 1, 'worker must still be in the blocked probe')
                self.assertTrue(self.service.discovery_slots.acquire(blocking=False))
                try:
                    self.assertFalse(self.service.discovery_slots.acquire(blocking=False), 'running worker must still hold its slot')
                finally:
                    self.service.discovery_slots.release()
                release.set()
                for _ in range(500):
                    if self.service.discovery_imports == 0: break
                    await asyncio.sleep(.01)
                self.assertEqual(self.service.discovery_imports, 0)
                for _ in range(500):
                    first = self.service.discovery_slots.acquire(blocking=False)
                    second = first and self.service.discovery_slots.acquire(blocking=False)
                    if first: self.service.discovery_slots.release()
                    if second: self.service.discovery_slots.release()
                    if second: break
                    await asyncio.sleep(.01)
                self.assertTrue(second, 'worker completion must release its slot')
            finally:
                release.set()
        with patch.object(self.service, 'inspect', side_effect=blocked_probe):
            asyncio.run(exercise())
        self.assertFalse(self.service.assets(self.project))
        self.assertFalse(self.service.uploads)
        self.assertEqual(self.service.recovery.inventory(self.project)['artifacts'], [])

    def test_shutdown_waits_for_active_probe_and_import_cleanup(self):
        entered, release, stopped = threading.Event(), threading.Event(), threading.Event()
        errors = []
        def blocked_probe(*args):
            entered.set()
            if not release.wait(5):
                raise RuntimeError('test did not release probe')
            return {'kind': 'video', 'name': 'source', 'captions': []}
        def run_import():
            try:
                self.transfer()
            except Exception as error:
                errors.append(error)
        def shutdown():
            self.service.shutdown()
            stopped.set()
        with patch.object(self.service, 'inspect', side_effect=blocked_probe):
            worker = threading.Thread(target=run_import)
            stopper = threading.Thread(target=shutdown)
            worker.start()
            try:
                self.assertTrue(entered.wait(5))
                stopper.start()
                self.assertFalse(stopped.wait(.1), 'shutdown returned while import still held an artifact')
            finally:
                release.set()
                worker.join(5)
                if stopper.ident is not None:
                    stopper.join(5)
        self.assertFalse(worker.is_alive())
        self.assertFalse(stopper.is_alive())
        self.assertTrue(stopped.is_set())
        self.assertEqual(len(errors), 1)
        self.assertIsInstance(errors[0], HTTPException)
        self.assertEqual(errors[0].status_code, 409)
        self.assertFalse(self.service.assets(self.project))
        self.assertEqual(self.service.recovery.inventory(self.project)['artifacts'], [])

    def test_disconnect_after_commit_begins_may_leave_a_saved_asset(self):
        started, release, cancelled = threading.Event(), threading.Event(), threading.Event()
        errors, results = [], []
        real_add = self.service.add_asset
        def held_add(*args):
            started.set()
            if not release.wait(5):
                raise RuntimeError('test did not release commit')
            return real_add(*args)
        def check():
            if cancelled.is_set():
                raise HTTPException(409, 'Import cancelled.')
        def run_import():
            try:
                results.append(import_original(self.service, self.store, self.jobs, self.guard, self.data, ROOT,
                                               self.job, self.project, self.owner, check))
            except Exception as error:
                errors.append(error)
        with patch.object(self.service, 'add_asset', side_effect=held_add):
            worker = threading.Thread(target=run_import)
            worker.start()
            try:
                self.assertTrue(started.wait(5))
                cancelled.set()
            finally:
                release.set()
                worker.join(5)
        self.assertFalse(worker.is_alive())
        self.assertEqual(errors, [])
        self.assertEqual(len(results), 1)
        self.assertEqual(len(self.service.owned(self.project, self.owner)['assets']), 1)


if __name__ == '__main__':
    unittest.main()
