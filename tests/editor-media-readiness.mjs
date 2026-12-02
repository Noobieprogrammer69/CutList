import assert from 'node:assert/strict';
import test from 'node:test';
import { MediaReadiness } from '../app/editor/media-readiness.ts';

test('independent media holds resume only when each current hold releases', () => {
  const barrier = new MediaReadiness();
  const video = barrier.hold('video'), music = barrier.hold('music');
  assert.equal(barrier.waiting, true);
  assert.equal(barrier.release(music), true);
  assert.equal(barrier.waiting, true);
  assert.equal(barrier.release(video), true);
  assert.equal(barrier.waiting, false);
  assert.equal(barrier.release(video), false);
});

test('replacement, seek and project changes invalidate older callbacks', () => {
  const barrier = new MediaReadiness();
  const old = barrier.hold('video'), newer = barrier.hold('video');
  assert.equal(barrier.release(old), false);
  assert.equal(barrier.waiting, true);
  barrier.reset();
  const fresh = barrier.hold('video');
  assert.equal(barrier.release(newer), false);
  assert.equal(barrier.waiting, true);
  assert.equal(barrier.release(fresh), true);
  assert.equal(barrier.waiting, false);
});

const { MediaReadinessCoordinator } = await import('../app/editor/media-readiness.ts');
test('coordinator retains incoming lease across a seam and releases removed nodes', () => {
  const coordinator = new MediaReadinessCoordinator();
  const [a,b,music] = coordinator.reconcile([{id:'a',nodeKey:'a-node'},{id:'b',nodeKey:'b-node'},{id:'music',nodeKey:'music-node'}]);
  assert.equal(coordinator.ready(music),true);
  assert.deepEqual(coordinator.reconcile([{id:'b',nodeKey:'b-node'},{id:'music',nodeKey:'music-node'}]),[b]);
  assert.equal(coordinator.ready(a),false);
  assert.equal(coordinator.waiting,true);
  assert.equal(coordinator.ready(b),true);
  assert.equal(coordinator.waiting,false);
});

test('coordinator invalidates old node, seek and repeated stall callbacks', () => {
  const coordinator = new MediaReadinessCoordinator();
  const [first] = coordinator.reconcile([{id:'b',nodeKey:'old-node'}]);
  const [replacement] = coordinator.reconcile([{id:'b',nodeKey:'new-node'}]);
  assert.equal(coordinator.ready(first),false);
  assert.equal(coordinator.ready(replacement),true);
  const stalled=coordinator.stall('b','new-node'),newer=coordinator.stall('b','new-node');
  assert.equal(coordinator.ready(stalled),false);
  assert.equal(coordinator.stall('b','old-node'),undefined);
  const [afterSeek]=coordinator.reset([{id:'b',nodeKey:'new-node'}]);
  assert.equal(coordinator.ready(newer),false);
  assert.equal(coordinator.ready(afterSeek),true);
  assert.equal(coordinator.waiting,false);
});

test('invalid duplicate participant input leaves current leases intact', () => {
  const coordinator = new MediaReadinessCoordinator();
  const [token] = coordinator.reconcile([{id:'a',nodeKey:'a-node'}]);
  assert.throws(()=>coordinator.reconcile([{id:'a',nodeKey:'a-node'},{id:'a',nodeKey:'other'}]));
  assert.throws(()=>coordinator.reset([{id:'a',nodeKey:''}]));
  assert.throws(()=>coordinator.reconcile([{id:'a',nodeKey:'a-node'},{id:'b',nodeKey:'a-node'}]));
  assert.equal(coordinator.waiting,true);
  assert.equal(coordinator.ready(token),true);
});
