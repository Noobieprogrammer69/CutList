import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
registerHooks({resolve(specifier,context,nextResolve){try{return nextResolve(specifier,context)}catch(error){if(error.code==='ERR_MODULE_NOT_FOUND'&&specifier.startsWith('.')&&!/\.[a-z]+$/i.test(specifier))return nextResolve(`${specifier}.ts`,context);throw error}}});
const { MediaClockAdapter }=await import('../app/editor/media-clock-adapter.ts');
class FakeMedia extends EventTarget {
  currentTime=0; readyState=4; seeking=false; paused=true; plays=0; pauses=0;
  play(){this.paused=false;this.plays++;return Promise.resolve()}
  pause(){this.paused=true;this.pauses++}
  event(name){this.dispatchEvent(new Event(name))}
}
const entry=(id,node,targetSeconds=0)=>({id,node,targetSeconds});
test('two media wait together and resume only after each current participant is ready',()=>{
 const events=[],errors=[],clock=new MediaClockAdapter(x=>events.push(x),x=>errors.push(x)),a=new FakeMedia(),music=new FakeMedia();a.readyState=1;music.readyState=1;
 clock.update([entry('a',a),entry('music',music)],true,true);assert.equal(a.paused,true);assert.equal(music.paused,true);
 a.readyState=4;a.event('canplay');assert.equal(a.paused,true);assert.equal(music.paused,true);
 music.readyState=4;music.event('canplay');assert.equal(a.paused,false);assert.equal(music.paused,false);assert.deepEqual(errors,[]);assert.ok(events.includes(true)&&events.includes(false));clock.dispose();
});
test('a stall pauses all nodes, resumes on data, and respects user pause',()=>{
 const clock=new MediaClockAdapter(()=>{},()=>assert.fail('unexpected error')),a=new FakeMedia(),b=new FakeMedia();clock.update([entry('a',a),entry('b',b)],true,true);assert.equal(a.paused,false);
 b.readyState=2;b.event('waiting');assert.equal(a.paused,true);assert.equal(b.paused,true);
 clock.update([entry('a',a),entry('b',b)],false);b.readyState=4;b.event('canplay');assert.equal(a.paused,true);assert.equal(b.paused,true);
 clock.update([entry('a',a),entry('b',b)],true);assert.equal(a.paused,false);assert.equal(b.paused,false);clock.dispose();
});
test('removed or replaced nodes cannot release newer waits',()=>{
 const clock=new MediaClockAdapter(()=>{},()=>assert.fail('unexpected error')),old=new FakeMedia(),fresh=new FakeMedia();old.readyState=1;fresh.readyState=1;
 clock.update([entry('shot',old)],true,true);clock.update([entry('shot',fresh)],true);old.readyState=4;old.event('canplay');assert.equal(fresh.paused,true);
 fresh.readyState=4;fresh.event('canplay');assert.equal(fresh.paused,false);clock.dispose();
});
test('seeks invalidate old readiness and seek participants to the requested source time',()=>{
 const clock=new MediaClockAdapter(()=>{},()=>assert.fail('unexpected error')),a=new FakeMedia();a.readyState=1;clock.update([entry('a',a,1)],true,true);assert.equal(a.currentTime,1);
 clock.update([entry('a',a,2)],true,true);assert.equal(a.currentTime,2);assert.equal(a.paused,true);a.readyState=4;a.event('seeked');assert.equal(a.paused,false);clock.dispose();
});
test('stale play rejection is ignored but current rejection pauses and reports',async()=>{
 const errors=[],clock=new MediaClockAdapter(()=>{},x=>errors.push(x)),a=new FakeMedia(),deferred=[];
 a.play=()=>{a.paused=false;return new Promise((resolve,reject)=>deferred.push({resolve,reject}))};
 clock.update([entry('a',a)],true,true);clock.update([entry('a',a)],false);clock.update([entry('a',a)],true);
 deferred[0].reject(new DOMException('old','NotAllowedError'));await Promise.resolve();assert.deepEqual(errors,[]);assert.equal(a.paused,false);
 deferred[1].reject(new DOMException('current','NotAllowedError'));await Promise.resolve();assert.equal(errors.length,1);assert.equal(a.paused,true);clock.dispose();
});
test('decode timeout clears pending state and cannot restart playback',async()=>{
 const events=[],errors=[],clock=new MediaClockAdapter(x=>events.push(x),x=>errors.push(x),15),a=new FakeMedia();a.readyState=1;
 clock.update([entry('a',a)],true,true);await new Promise(resolve=>setTimeout(resolve,35));assert.equal(errors.length,1);assert.equal(events.at(-1),false);assert.equal(a.paused,true);
 a.readyState=4;a.event('canplay');assert.equal(a.paused,true);clock.dispose();
});
test('a new seek gets a fresh timeout and stale completion cannot resume it',async()=>{
 const errors=[],clock=new MediaClockAdapter(()=>{},x=>errors.push(x),80),a=new FakeMedia();a.readyState=1;
 clock.update([entry('a',a,1)],true,true);await new Promise(resolve=>setTimeout(resolve,50));clock.update([entry('a',a,2)],true,true);
 await new Promise(resolve=>setTimeout(resolve,45));assert.deepEqual(errors,[]);assert.equal(a.paused,true);
 a.readyState=4;a.currentTime=1;a.event('seeked');assert.equal(a.paused,true);a.currentTime=2;a.event('seeked');assert.equal(a.paused,false);clock.dispose();
});
test('a stalled drifting node is sought to the frozen source target before resumption',()=>{
 const clock=new MediaClockAdapter(()=>{},()=>assert.fail('unexpected error')),a=new FakeMedia(),b=new FakeMedia();clock.update([entry('a',a,1),entry('b',b,1)],true,true);
 b.currentTime=1.08;b.readyState=2;b.event('waiting');assert.equal(b.currentTime,1);assert.equal(a.paused,true);assert.equal(b.paused,true);
 b.readyState=4;b.event('canplay');assert.equal(a.paused,false);assert.equal(b.paused,false);clock.dispose();
});
test('a newly added participant receives a full shared buffering window',async()=>{
 const errors=[],clock=new MediaClockAdapter(()=>{},x=>errors.push(x),80),a=new FakeMedia(),b=new FakeMedia();a.readyState=1;b.readyState=1;
 clock.update([entry('a',a)],true,true);await new Promise(resolve=>setTimeout(resolve,50));clock.update([entry('a',a),entry('b',b)],true);
 await new Promise(resolve=>setTimeout(resolve,45));assert.deepEqual(errors,[]);a.readyState=4;a.event('canplay');b.readyState=4;b.event('canplay');assert.equal(a.paused,false);assert.equal(b.paused,false);clock.dispose();
});

test('a stall rebarriers and aligns all drifting sources to one supplied frame',()=>{
 const clock=new MediaClockAdapter(()=>{},()=>assert.fail('unexpected error')),a=new FakeMedia(),b=new FakeMedia(),music=new FakeMedia();
 clock.update([entry('a',a,1),entry('b',b,2),entry('music',music,3)],true,true);
 a.currentTime=1.08;b.currentTime=2.07;music.currentTime=3.09;music.seeking=true;b.readyState=2;b.event('waiting');
 assert.equal(a.currentTime,1);assert.equal(b.currentTime,2);assert.equal(music.currentTime,3);assert.ok(a.paused&&b.paused&&music.paused);
 b.readyState=4;b.event('canplay');assert.ok(a.paused&&b.paused&&music.paused);music.seeking=false;music.event('seeked');assert.ok(!a.paused&&!b.paused&&!music.paused);clock.dispose();
});

test('end-of-source data can satisfy readiness without unavailable future frames',()=>{
 const clock=new MediaClockAdapter(()=>{},()=>assert.fail('unexpected error')),a=new FakeMedia();
 clock.update([{...entry('a',a,1),futureAvailable:false}],true,true);a.readyState=2;a.event('waiting');assert.equal(a.paused,false);clock.dispose();
});

test('large ordinary playback drift rebarriers and aligns every source',()=>{
 const clock=new MediaClockAdapter(()=>{},()=>assert.fail('unexpected error')),a=new FakeMedia(),music=new FakeMedia();
 clock.update([entry('a',a,1),entry('music',music,2)],true,true);a.currentTime=1.2;music.currentTime=2.06;music.seeking=true;
 clock.update([entry('a',a,1),entry('music',music,2)],true);assert.equal(a.currentTime,1);assert.equal(music.currentTime,2);assert.ok(a.paused&&music.paused);
 music.seeking=false;music.event('seeked');assert.ok(!a.paused&&!music.paused);clock.dispose();
});

test('duplicate waiting events cannot defer a pending participant timeout indefinitely',async()=>{
 const errors=[],clock=new MediaClockAdapter(()=>{},x=>errors.push(x),50),a=new FakeMedia();clock.update([entry('a',a)],true,true);
 a.readyState=2;a.event('waiting');const repeat=setInterval(()=>a.event('waiting'),8);await new Promise(resolve=>setTimeout(resolve,100));clearInterval(repeat);
 assert.equal(errors.length,1);assert.equal(a.paused,true);clock.dispose();
});
test('new participant gets a deadline but duplicate events do not extend it',async()=>{
 const errors=[],clock=new MediaClockAdapter(()=>{},x=>errors.push(x),70),a=new FakeMedia(),b=new FakeMedia();clock.update([entry('a',a)],true,true);
 a.readyState=2;a.event('waiting');const repeat=setInterval(()=>a.event('waiting'),8);await new Promise(resolve=>setTimeout(resolve,40));b.readyState=1;clock.update([entry('a',a),entry('b',b)],true);
 await new Promise(resolve=>setTimeout(resolve,40));assert.deepEqual(errors,[]);await new Promise(resolve=>setTimeout(resolve,60));clearInterval(repeat);assert.equal(errors.length,1);assert.ok(a.paused&&b.paused);clock.dispose();
});

test('pending final-frame participant can release on waiting without future frames',()=>{
 const clock=new MediaClockAdapter(()=>{},()=>assert.fail('unexpected error')),a=new FakeMedia();a.readyState=1;
 clock.update([{...entry('a',a,1),futureAvailable:false}],true,true);assert.equal(a.paused,true);a.readyState=2;a.event('waiting');assert.equal(a.paused,false);clock.dispose();
});
test('paused preview loading does not time out until playback is requested',async()=>{
 const errors=[],clock=new MediaClockAdapter(()=>{},x=>errors.push(x),35),a=new FakeMedia();a.readyState=1;
 clock.update([entry('a',a,1)],false,true);await new Promise(resolve=>setTimeout(resolve,60));assert.deepEqual(errors,[]);assert.equal(a.paused,true);
 clock.update([entry('a',a,1)],true);await new Promise(resolve=>setTimeout(resolve,60));assert.equal(errors.length,1);assert.equal(a.paused,true);clock.dispose();
});
test('unexpected early media end stops playback, but a normal clip end does not',()=>{
 const errors=[],clock=new MediaClockAdapter(()=>{},x=>errors.push(x)),a=new FakeMedia();
 clock.update([{...entry('a',a,1),endSeconds:4}],true,true);a.currentTime=2;a.event('ended');assert.equal(errors.length,1);assert.equal(a.paused,true);
 clock.update([{...entry('a',a,3.95),endSeconds:4}],true,true);a.currentTime=3.95;a.event('ended');assert.equal(errors.length,1);clock.dispose();
});
