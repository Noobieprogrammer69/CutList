import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
registerHooks({ resolve(specifier, context, nextResolve) {
  try { return nextResolve(specifier, context); }
  catch (error) {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) return nextResolve(`${specifier}.ts`, context);
    throw error;
  }
} });
const { createProject, createAsset, applyCommand, createHistory, commit, undo, redo, copyClip, parseProject, serializeProject, validateProject } = await import('../app/editor/model.ts');

function fixture(kind = 'video') {
  let p = createProject('Dissolve test', 'project');
  for (const [id, type] of [['a', 'video'], ['b', kind]]) {
    p = applyCommand(p, { type: 'add-asset', asset: createAsset({ id, name: id, kind: type, duration: 20, hasAudio: false, url: `/api/editor/assets/${id}/media`, captions: [] }) });
  }
  p = applyCommand(p, { type: 'insert', assetId: 'a', sourceInFrame: 15, durationFrames: 30, id: 'first' });
  p = applyCommand(p, { type: 'insert', assetId: 'b', sourceInFrame: kind === 'video' ? 20 : 0, durationFrames: 30, id: 'second' });
  return p;
}
const command = (project, extra = {}) => ({ type: 'add-transition', trackId: project.tracks[0].id, fromClipId: 'first', toClipId: 'second', durationFrames: 9, id: 'dissolve', ...extra });
const transitions = project => project.tracks[0].transitions;

test('legacy projects load unchanged and add, update, remove, undo and redo are atomic', () => {
  const legacy = fixture(); assert.equal(transitions(parseProject(serializeProject(legacy))), undefined);
  let history = commit(createHistory(legacy), command(legacy));
  assert.equal(history.past.length, 1); assert.deepEqual(parseProject(serializeProject(history.present)), history.present);
  assert.deepEqual(transitions(history.present), [{ id:'dissolve', kind:'cross-dissolve', version:1, fromClipId:'first', toClipId:'second', durationFrames:9 }]);
  history = commit(history, { type:'set-transition', trackId:legacy.tracks[0].id, transitionId:'dissolve', durationFrames:12 });
  assert.equal(transitions(history.present)[0].durationFrames, 12);
  history = undo(history); assert.equal(transitions(history.present)[0].durationFrames, 9);
  history = redo(history); assert.equal(transitions(history.present)[0].durationFrames, 12);
  history = commit(history, { type:'remove-transition', trackId:legacy.tracks[0].id, transitionId:'dissolve' });
  assert.deepEqual(transitions(history.present), []);
  assert.deepEqual(parseProject(serializeProject(history.present)), history.present);
  history = undo(history); assert.equal(transitions(history.present)[0].durationFrames, 12);
  assert.equal(transitions(legacy), undefined);
});

test('valid handles include one frame and still images hold without preroll', () => {
  for (const durationFrames of [1, 20]) { const p = fixture(); assert.equal(transitions(applyCommand(p, command(p, { durationFrames })))[0].durationFrames, durationFrames); }
  const image = fixture('image'); assert.equal(transitions(applyCommand(image, command(image, { durationFrames:30 })))[0].durationFrames, 30);
});

test('invalid references, lengths, settings and duplicate seams are rejected', () => {
  const p = fixture(); const before = serializeProject(p);
  for (const patch of [{fromClipId:'missing'}, {toClipId:'missing'}, {fromClipId:'second',toClipId:'first'}, {durationFrames:0}, {durationFrames:301}, {durationFrames:1.5}, {durationFrames:true}, {durationFrames:21}, {durationFrames:Infinity}, {id:'first'}, {id:'a'}, {id:'😀'}, {id:'x'.repeat(101)}, {id:'has space'}]) {
    assert.throws(() => applyCommand(p, command(p, patch))); assert.equal(serializeProject(p), before);
  }
  const withTransition = applyCommand(p, command(p));
  let later = applyCommand(p,{type:'add-track',track:{id:'later',name:'Later',kind:'video',locked:false,hidden:false,muted:false,clips:[]}});
  later = applyCommand(later,{type:'insert',trackId:'later',assetId:'a',sourceInFrame:0,durationFrames:1,id:'later-clip'});
  assert.throws(() => applyCommand(later,command(later,{id:'later-clip'})), /Duplicate/);
  assert.throws(() => applyCommand(withTransition, command(p, { id:'another' })), /one dissolve/);
  for (const patch of [{kind:'evil'}, {version:2}, {code:'x'}, {toClipId:'first'}, {durationFrames:31}]) {
    const tampered = structuredClone(withTransition); Object.assign(transitions(tampered)[0], patch); assert.throws(() => validateProject(tampered));
  }
  const audioTrack = structuredClone(withTransition); audioTrack.tracks[0].kind = 'audio';
  assert.throws(() => validateProject(audioTrack));
});

test('changes breaking handles or adjacency fail without mutating graph or history', () => {
  const p = fixture(); const start = applyCommand(p, command(p)); const before = serializeProject(start); const trackId = start.tracks[0].id;
  for (const op of [
    {type:'move',clipId:'second',startFrame:31}, {type:'trim',clipId:'first',sourceInFrame:15,durationFrames:8},
    {type:'trim',clipId:'second',sourceInFrame:1,durationFrames:30}, {type:'split',clipId:'first',atFrame:20,id:'part'},
    {type:'delete',clipId:'first'}, {type:'delete',clipId:'second',ripple:true},
    {type:'reorder',trackId,clipId:'second',toIndex:0}, {type:'duplicate',clipId:'first',id:'copy'},
    {type:'apply-block',clipId:'second',blockId:'visual-fade'}
  ]) { assert.throws(() => applyCommand(start, op)); assert.equal(serializeProject(start), before); }
  const h = createHistory(start); assert.throws(() => commit(h, {type:'delete',clipId:'first'})); assert.equal(h.past.length,0); assert.equal(serializeProject(h.present),before);
  const unlocked = applyCommand(start,{type:'remove-transition',trackId,transitionId:'dissolve'});
  assert.doesNotThrow(() => applyCommand(unlocked,{type:'delete',clipId:'first'}));
});

test('lower visible video overlap is rejected, including unhide and later insertion', () => {
  let p = fixture(); const upper = p.tracks[0];
  p = { ...p, tracks:[{id:'lower',name:'Lower',kind:'video',locked:false,hidden:false,muted:false,clips:[]}, upper] };
  p = applyCommand(p,{type:'insert',trackId:'lower',assetId:'a',sourceInFrame:0,durationFrames:20,startFrame:10,id:'lower-clip'});
  assert.throws(() => applyCommand(p, command(p, {trackId:upper.id})), /lower video/);
  p = applyCommand(p,{type:'set-track',trackId:'lower',patch:{hidden:true}});
  p = applyCommand(p,command(p,{trackId:upper.id}));
  assert.throws(() => applyCommand(p,{type:'set-track',trackId:'lower',patch:{hidden:false}}), /lower video/);
  p = applyCommand(p,{type:'set-track',trackId:upper.id,patch:{hidden:true}});
  p = applyCommand(p,{type:'set-track',trackId:'lower',patch:{hidden:false}});
  assert.throws(() => applyCommand(p,{type:'set-track',trackId:upper.id,patch:{hidden:false}}), /lower video/);
  p = applyCommand(p,{type:'delete',clipId:'lower-clip'});
  p = applyCommand(p,{type:'set-track',trackId:upper.id,patch:{hidden:false}});
  assert.throws(() => applyCommand(p,{type:'insert',trackId:'lower',assetId:'a',sourceInFrame:0,durationFrames:1,startFrame:25,id:'again'}), /lower video/);
  assert.doesNotThrow(() => applyCommand(p,{type:'insert',trackId:'lower',assetId:'a',sourceInFrame:0,durationFrames:1,startFrame:30,id:'outside'}));
});

test('locked tracks reject transition operations and clipboard cannot carry relation references', () => {
  const p = fixture(); const locked = applyCommand(p,{type:'set-track',trackId:p.tracks[0].id,patch:{locked:true}});
  assert.throws(() => applyCommand(locked, command(locked)), /Unlock/);
  const withTransition = applyCommand(p,command(p));
  const snapshot = copyClip(withTransition, 'first');
  assert.equal(Object.hasOwn(snapshot.clip,'transitions'),false);
  const pasted = applyCommand(withTransition,{type:'paste',clipboard:snapshot,startFrame:60,id:'pasted'});
  assert.equal(transitions(pasted).length,1);
  const duplicated = applyCommand(withTransition,{type:'duplicate',clipId:'second',id:'copy'});
  assert.equal(transitions(duplicated).length,1);
});
