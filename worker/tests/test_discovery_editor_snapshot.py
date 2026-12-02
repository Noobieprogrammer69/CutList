"""Bounded snapshot contract tests: no actual media or public endpoint."""
import hashlib
import json
import unittest
from unittest.mock import patch

from worker.discovery_editor_snapshot import MAX_SNAPSHOT_BYTES, freeze_result


class DiscoveryEditorSnapshotTest(unittest.TestCase):
    def test_lossless_snapshot_is_frozen_and_reports_capture_time(self):
        result = {'caption_source': 'automatic', 'cues': [{'start': 0, 'end': 1, 'text': 'setup'}],
                  'clips': [{'id': 1, 'revision': 1, 'start': 0, 'end': 1,
                             'captions': [], 'crop': {'format': 'vertical', 'x': .5, 'y': .5},
                             'caption_style': {'size': 28}, 'burn_captions': True,
                             'evidence': ['Caption signal'], 'segments': [{'start': 0, 'end': 1}]}]}
        frozen, digest = freeze_result('a' * 32, result, captured_at=123.5)
        result['cues'][0]['text'] = 'later edit'
        result['clips'][0]['captions'].append({'text': 'later'})
        snapshot = json.loads(frozen)
        self.assertEqual((snapshot['schemaVersion'], snapshot['jobId'], snapshot['capturedAt']), (1, 'a' * 32, 123.5))
        self.assertEqual(snapshot['result']['cues'][0]['text'], 'setup')
        self.assertEqual(snapshot['result']['clips'][0]['captions'], [])
        self.assertTrue(snapshot['result']['clips'][0]['burn_captions'])
        self.assertEqual(snapshot['result']['caption_source'], 'automatic')
        self.assertEqual(digest, hashlib.sha256(frozen).hexdigest())

    def test_capture_clock_and_malformed_values(self):
        with patch('worker.discovery_editor_snapshot.time.time', return_value=44.25):
            self.assertEqual(json.loads(freeze_result('a' * 32, {})[0])['capturedAt'], 44.25)
        for job, result, timestamp in [('', {}, 1), ('a' * 32, [], 1), ('a' * 32, {}, True),
                                        ('a' * 32, {}, float('nan')), ('a' * 32, {}, 10**1000),
                                        ('a' * 32, {'score': float('nan')}, 1),
                                        ('a' * 32, {'value': object()}, 1), ('a' * 32, {1: 'coerced key'}, 1),
                                        ('a' * 32, {'value': (1, 2)}, 1), ('a' * 32, {'value': 2**53}, 1)]:
            with self.subTest(job=job, timestamp=str(timestamp)[:12]), self.assertRaises(ValueError):
                freeze_result(job, result, captured_at=timestamp)

    def test_size_bound_and_cycles_reject_without_partial_result(self):
        with self.assertRaisesRegex(ValueError, '8 MiB'):
            freeze_result('a' * 32, {'text': 'x' * MAX_SNAPSHOT_BYTES}, captured_at=1)
        # DEL is escaped by ensure_ascii; preflight must reject before the
        # encoder can allocate an over-limit escaped string chunk.
        with patch('worker.discovery_editor_snapshot.MAX_SNAPSHOT_BYTES', 512), \
             patch('json.JSONEncoder.iterencode', side_effect=AssertionError('encoding ran before size precheck')):
            with self.assertRaisesRegex(ValueError, '8 MiB'):
                freeze_result('a' * 32, {'text': '\x7f' * 86}, captured_at=1)
        cycle = {}; cycle['self'] = cycle
        with self.assertRaises(ValueError):
            freeze_result('a' * 32, cycle, captured_at=1)


class AuthorizedSnapshotTest(unittest.TestCase):
    def setUp(self):
        import tempfile
        import threading
        from pathlib import Path
        from worker.store import Store
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name).resolve()
        self.job = 'b' * 32
        folder = self.root / self.job
        folder.mkdir()
        self.source = folder / 'source.mp4'
        self.source.write_bytes(b'synthetic original bytes')
        self.store = Store(self.root)
        self.state = {'id': self.job, 'owner': 'alice', 'status': 'complete', 'expires': 200,
                      'source': str(self.source), 'source_name': '../sample.mp4',
                      'result': {'caption_source': 'uploaded', 'cues': [{'text': 'before'}], 'clips': []}}
        self.store.save(self.state)
        self.jobs = {self.job: self.state}
        self.guard = threading.RLock()

    def tearDown(self):
        self.temp.cleanup()

    def capture(self, owner='alice', maximum=1024):
        from worker.discovery_editor_snapshot import open_authorized_snapshot
        with patch('worker.discovery_editor_snapshot.time.time', return_value=100):
            return open_authorized_snapshot(self.store, self.jobs, self.guard, self.root, self.root,
                                            self.job, owner, maximum)

    def test_snapshot_and_open_file_survive_later_edits_and_unlink(self):
        import os
        fd, info, name, frozen, digest = self.capture()
        try:
            with self.guard:
                self.state['result']['cues'][0]['text'] = 'after'
                self.source.unlink()
                self.source.write_bytes(b'replacement')
            self.assertEqual(os.read(fd, info.st_size), b'synthetic original bytes')
            self.assertEqual(json.loads(frozen)['result']['cues'][0]['text'], 'before')
            self.assertEqual(name, 'sample.mp4')
            self.assertEqual(digest, hashlib.sha256(frozen).hexdigest())
        finally:
            os.close(fd)

    def test_job_guard_serializes_concurrent_edits_with_capture(self):
        import os
        import threading
        from concurrent.futures import ThreadPoolExecutor
        from worker import discovery_editor_snapshot as module
        entered, release, edited = threading.Event(), threading.Event(), threading.Event()
        original = module.freeze_result
        def delayed(*args, **kwargs):
            entered.set()
            if not release.wait(2):
                raise RuntimeError('snapshot test timed out')
            return original(*args, **kwargs)
        def edit():
            with self.guard:
                self.state['result']['cues'][0]['text'] = 'concurrent edit'
                edited.set()
        with ThreadPoolExecutor(max_workers=2) as pool:
            with patch.object(module, 'freeze_result', side_effect=delayed):
                capture = pool.submit(self.capture)
                try:
                    self.assertTrue(entered.wait(1))
                    editing = pool.submit(edit)
                    self.assertFalse(edited.wait(.05), 'edit must wait for the snapshot guard')
                finally:
                    release.set()
                fd, _, _, frozen, _ = capture.result(timeout=2)
                os.close(fd)
                editing.result(timeout=2)
        self.assertEqual(json.loads(frozen)['result']['cues'][0]['text'], 'before')
        self.assertEqual(self.state['result']['cues'][0]['text'], 'concurrent edit')

    def test_owner_expiry_status_and_size_are_checked(self):
        from fastapi import HTTPException
        with self.assertRaises(HTTPException) as error:
            self.capture(owner='bob')
        self.assertEqual(error.exception.status_code, 404)
        with self.assertRaises(HTTPException) as error:
            self.capture(maximum=1)
        self.assertEqual(error.exception.status_code, 413)
        self.state['status'] = 'running'
        with self.assertRaises(HTTPException) as error:
            self.capture()
        self.assertEqual(error.exception.status_code, 409)
        self.state['status'], self.state['expires'] = 'complete', 99
        with self.assertRaises(HTTPException) as error:
            self.capture()
        self.assertEqual(error.exception.status_code, 404)

    def test_snapshot_failure_closes_open_source(self):
        import os
        from worker import discovery_editor
        original = discovery_editor._open_original
        opened = []
        def spy(*args):
            value = original(*args)
            opened.append(value[0])
            return value
        self.state['result']['bad'] = float('nan')
        with patch('worker.discovery_editor._open_original', side_effect=spy):
            with self.assertRaises(ValueError):
                self.capture()
        with self.assertRaises(OSError):
            os.fstat(opened[0])


class SnapshotStorageContractTest(unittest.TestCase):
    def setUp(self):
        import tempfile
        from pathlib import Path
        from worker.editor_api import EditorService
        from worker.store import Store
        from worker.discovery_editor_snapshot import SnapshotStore
        self.temp = tempfile.TemporaryDirectory()
        self.store = Store(Path(self.temp.name))
        self.service = EditorService(self.store, self.temp.name, Path(self.temp.name), 1024)
        self.snapshots = SnapshotStore(self.store)
        self.project, self.asset = 'c' * 32, 'd' * 32
        self.service.put({'id': self.project, 'name': 'Project', 'assets': [], 'tracks': [], 'createdAt': 0}, 'alice')
        self.payload, self.digest = freeze_result('a' * 32, {'cues': [{'text': 'private'}]}, captured_at=1)

    def tearDown(self):
        self.service.shutdown()
        self.temp.cleanup()

    def test_atomic_asset_snapshot_and_owner_scoped_reads(self):
        with self.store.connection() as db:
            db.execute('INSERT INTO editor_assets VALUES (?,?,?)', (self.asset, self.project, '{}'))
            self.snapshots.insert(db, self.project, 'alice', self.asset, self.payload, self.digest)
        self.assertEqual(self.snapshots.read(self.project, 'alice', self.asset), (self.payload, self.digest))
        self.assertIsNone(self.snapshots.read(self.project, 'bob', self.asset))
        self.assertIsNone(self.snapshots.read('e' * 32, 'alice', self.asset))
        # Deleting a discovery job does not affect the editor-owned snapshot.
        self.store.delete('a' * 32)
        self.assertEqual(self.snapshots.read(self.project, 'alice', self.asset)[0], self.payload)

    def test_project_snapshot_quota_and_release_are_transactional(self):
        other = 'e' * 32
        with patch('worker.discovery_editor_snapshot.MAX_PROJECT_SNAPSHOT_BYTES', len(self.payload)):
            with self.store.connection() as db:
                db.execute('INSERT INTO editor_assets VALUES (?,?,?)', (self.asset, self.project, '{}'))
                db.execute('INSERT INTO editor_assets VALUES (?,?,?)', (other, self.project, '{}'))
                self.snapshots.insert(db, self.project, 'alice', self.asset, self.payload, self.digest)
                with self.assertRaisesRegex(ValueError, 'snapshot limit'):
                    self.snapshots.insert(db, self.project, 'alice', other, self.payload, self.digest)
                self.snapshots.remove_asset(db, self.project, self.asset)
                self.snapshots.insert(db, self.project, 'alice', other, self.payload, self.digest)
        self.assertIsNone(self.snapshots.read(self.project, 'alice', self.asset))
        self.assertEqual(self.snapshots.read(self.project, 'alice', other)[0], self.payload)

    def test_failure_rolls_back_asset_and_snapshot_together(self):
        with self.assertRaisesRegex(RuntimeError, 'rollback'):
            with self.store.connection() as db:
                db.execute('INSERT INTO editor_assets VALUES (?,?,?)', (self.asset, self.project, '{}'))
                self.snapshots.insert(db, self.project, 'alice', self.asset, self.payload, self.digest)
                raise RuntimeError('rollback')
        with self.store.connection() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM editor_assets').fetchone()[0], 0)
            self.assertEqual(db.execute('SELECT count(*) FROM editor_discovery_snapshots').fetchone()[0], 0)

    def test_wrong_owner_unbound_asset_and_tampering_rejected(self):
        with self.store.connection() as db:
            db.execute('INSERT INTO editor_assets VALUES (?,?,?)', (self.asset, self.project, '{}'))
            for project, owner, asset, digest in [
                (self.project, 'bob', self.asset, self.digest),
                ('e' * 32, 'alice', self.asset, self.digest),
                (self.project, 'alice', 'f' * 32, self.digest),
                (self.project, 'alice', self.asset, '0' * 64),
            ]:
                with self.subTest(project=project, owner=owner, asset=asset), self.assertRaises(ValueError):
                    self.snapshots.insert(db, project, owner, asset, self.payload, digest)
            self.snapshots.insert(db, self.project, 'alice', self.asset, self.payload, self.digest)
            db.execute('UPDATE editor_discovery_snapshots SET payload=?', (b'changed',))
        with self.assertRaisesRegex(ValueError, 'integrity'):
            self.snapshots.read(self.project, 'alice', self.asset)

    def test_snapshot_survives_store_restart_and_orphan_is_not_readable(self):
        from worker.discovery_editor_snapshot import SnapshotStore
        from worker.store import Store
        with self.store.connection() as db:
            db.execute('INSERT INTO editor_assets VALUES (?,?,?)', (self.asset, self.project, '{}'))
            self.snapshots.insert(db, self.project, 'alice', self.asset, self.payload, self.digest)
        reopened = SnapshotStore(Store(self.temp.name))
        self.assertEqual(reopened.read(self.project, 'alice', self.asset), (self.payload, self.digest))
        # Defense in depth for an erroneously bypassed cleanup: the orphan row
        # cannot be read as an owned asset, even before explicit cleanup.
        with self.store.connection() as db:
            db.execute('DELETE FROM editor_assets WHERE id=?', (self.asset,))
        self.assertIsNone(reopened.read(self.project, 'alice', self.asset))
        with self.store.connection() as db:
            self.snapshots.remove_asset(db, self.project, self.asset)
            self.assertEqual(db.execute('SELECT count(*) FROM editor_discovery_snapshots').fetchone()[0], 0)

    def test_cleanup_shares_caller_transaction_and_orphans_are_inaccessible(self):
        with self.store.connection() as db:
            db.execute('INSERT INTO editor_assets VALUES (?,?,?)', (self.asset, self.project, '{}'))
            self.snapshots.insert(db, self.project, 'alice', self.asset, self.payload, self.digest)
        with self.assertRaises(RuntimeError):
            with self.store.connection() as db:
                self.snapshots.remove_asset(db, self.project, self.asset)
                db.execute('DELETE FROM editor_assets WHERE id=?', (self.asset,))
                raise RuntimeError('rollback')
        self.assertIsNotNone(self.snapshots.read(self.project, 'alice', self.asset))
        with self.store.connection() as db:
            self.snapshots.remove_project(db, self.project)
            db.execute('DELETE FROM editor_assets WHERE id=?', (self.asset,))
            db.execute('DELETE FROM editor_projects WHERE id=?', (self.project,))
        self.assertIsNone(self.snapshots.read(self.project, 'alice', self.asset))
        with self.store.connection() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM editor_discovery_snapshots').fetchone()[0], 0)


if __name__ == '__main__':
    unittest.main()
