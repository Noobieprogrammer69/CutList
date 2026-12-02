import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
registerHooks({resolve(specifier,context,nextResolve){try{return nextResolve(specifier,context)}catch(error){if(error.code==='ERR_MODULE_NOT_FOUND'&&specifier.startsWith('.')&&!/\.[a-z]+$/i.test(specifier))return nextResolve(`${specifier}.ts`,context);throw error}}});
const {createProject,createAsset,applyCommand}=await import('../app/editor/model.ts');
const {createPreviewIndex,firstMediaEntryBetween}=await import('../app/editor/playback.ts');
test('entry lookup visits brief audible/visible media and ignores muted audio',()=>{
 let p=createProject('entry','entry');for(const [id,kind] of [['v','video'],['a','audio']])p=applyCommand(p,{type:'add-asset',asset:createAsset({id,name:id,kind,duration:20,hasAudio:true,url:'/api/media',captions:[]})});
 p=applyCommand(p,{type:'insert',assetId:'v',id:'video',sourceInFrame:0,durationFrames:1,startFrame:20});p=applyCommand(p,{type:'insert',assetId:'a',id:'audio',sourceInFrame:0,durationFrames:1,startFrame:10});
 assert.equal(firstMediaEntryBetween(createPreviewIndex(p),0,40),10);assert.equal(firstMediaEntryBetween(createPreviewIndex(p),10,40),20);
 const track=p.tracks.find(t=>t.kind==='audio');p=applyCommand(p,{type:'set-track',trackId:track.id,patch:{muted:true}});assert.equal(firstMediaEntryBetween(createPreviewIndex(p),0,40),20);
});
test('frame updates queued before a wait cannot advance during or after recovery',async()=>{
 const {guardedClockFrame}=await import('../app/editor/playback.ts');
 assert.equal(guardedClockFrame(246,250,3,4,true),246);
 assert.equal(guardedClockFrame(246,250,3,4,false),246);
 assert.equal(guardedClockFrame(246,247,4,4,false),247);
});
