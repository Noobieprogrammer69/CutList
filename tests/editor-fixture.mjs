// Cross-language contract fixture: consume the server's real asset metadata and
// produce the exact graph used by the client reducer, without a mock renderer.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({resolve(specifier, context, next) { try { return next(specifier, context); } catch(error) { if(error.code==='ERR_MODULE_NOT_FOUND' && specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) return next(`${specifier}.ts`,context); throw error; } }});
const {createHistory,commit,undo,redo,projectDuration,validateProject} = await import('../app/editor/model.ts');
const {createPreviewIndex,previewItemsAt,captionAtFrame} = await import('../app/editor/playback.ts');
const source = JSON.parse(readFileSync(0,'utf8'));
const video = source.assets.find(asset=>asset.kind==='video');
const music = source.assets.find(asset=>asset.kind==='audio');
let history=createHistory(source);
const edit = operation => { history=commit(history,operation); };
edit({type:'set-project',patch:{width:640,height:360,name:'Contract milestone'}});
edit({type:'insert',assetId:video.id,sourceInFrame:0,durationFrames:90,id:'scene-1'});
edit({type:'insert',assetId:video.id,sourceInFrame:120,durationFrames:60,id:'scene-2'});
const track = history.present.tracks.find(t=>t.clips.some(c=>c.id==='scene-2'));
edit({type:'reorder',trackId:track.id,clipId:'scene-2',toIndex:0});
edit({type:'apply-block',clipId:'scene-1',blockId:'caption-pop'});
edit({type:'apply-block',clipId:'scene-2',blockId:'punch-in'});
if(music) {
 edit({type:'insert',assetId:music.id,sourceInFrame:0,durationFrames:projectDuration(history.present),id:'music-1'});
 edit({type:'set-clip',clipId:'music-1',patch:{volume:.2}});
 edit({type:'apply-block',clipId:'music-1',blockId:'audio-fade'});
}
edit({type:'insert-text',id:'title-1',text:'Made in Cutlist',durationFrames:150});
edit({type:'set-transform',clipId:'title-1',transform:{x:.35,y:.25}});
const expected=JSON.stringify(history.present);
history=redo(undo(history));
// Undo/redo revisions advance while artistic state must be identical.
const actual=JSON.stringify({...history.present,revision:JSON.parse(expected).revision});
if(actual!==expected) throw Error('History lost creative state');
// The actual sample's first spoken caption starts one source second in.
// Reordering places source 0 at project frame60; project frame30 is source150.
const previewIndex=createPreviewIndex(history.present);
const sceneAt=frame=>previewItemsAt(previewIndex,frame).find(item=>item.track.kind==='video');
const videoAsset=history.present.assets.find(asset=>asset.id===video.id);
assert.equal(sceneAt(30).clip.id,'scene-2');
assert.equal(sceneAt(30).clip.sourceInFrame+30-sceneAt(30).clip.startFrame,150);
assert.equal(sceneAt(60).clip.id,'scene-1');
assert.equal(sceneAt(89).clip.sourceInFrame+89-sceneAt(89).clip.startFrame,29);
assert.equal(captionAtFrame(videoAsset.captions,29),undefined);
assert.equal(captionAtFrame(videoAsset.captions,30),videoAsset.captions[0]);
assert.equal(sceneAt(90).clip.sourceInFrame+90-sceneAt(90).clip.startFrame,30);
assert.equal(previewItemsAt(previewIndex,149).length,music?3:2);
assert.deepEqual(previewItemsAt(previewIndex,150),[]);
assert.equal(JSON.stringify(history.present),JSON.stringify({...JSON.parse(expected),revision:history.present.revision}));
validateProject(history.present);
process.stdout.write(JSON.stringify({...history.present,revision:source.revision}));
