import assert from 'node:assert/strict';
import test from 'node:test';
import { createFrameStore } from '../app/editor/frame-store.ts';

test('synchronous snapshots replace pending playback frames and notify only on change', () => {
  const store = createFrameStore(246); const seen = [];
  const unsubscribe = store.subscribe(() => seen.push(store.getSnapshot()));
  store.set(250); store.set(246); store.set(246);
  assert.equal(store.getSnapshot(), 246);
  assert.deepEqual(seen, [250, 246]);
  store.set(value => value + 1); unsubscribe(); store.set(300);
  assert.deepEqual(seen, [250, 246, 247]);
});
