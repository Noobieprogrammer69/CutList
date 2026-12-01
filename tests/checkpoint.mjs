import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateBacklog, safeSourceName, snapshotAssignments, atomicWrite } from '../scripts/checkpoint-state.mjs';
const backlog = () => ({schemaVersion:1,currentPhase:2,currentTask:'TEST-001',tasks:[{id:'TEST-001',phase:2,status:'IN_PROGRESS',owner:'lead',acceptance:'A real verified change',dependencies:[],validation:[]}]});
function fixture() {
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'cutlist-checkpoint-'));
  const root=path.join(directory,'checkout'),worktree=path.join(directory,'agent');fs.mkdirSync(root);fs.mkdirSync(worktree);
  const agent={id:'review',taskIds:['TEST-001'],branch:'agent/review',active:true,worktree,files:['app/editor/recovery.ts']};
  const file=path.join(worktree,agent.files[0]);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,'const draft = "preserved";\n');
  return {directory,root,worktree,agent,file,target:path.join(root,'data/development-recovery/pending/review/app/editor/recovery.ts'),cleanup:()=>fs.rmSync(directory,{recursive:true,force:true})};
}
test('task validation requires actual completion evidence and completed dependencies',()=>{
 const data=backlog();assert.deepEqual(validateBacklog(data),[]);
 data.tasks[0].status='COMPLETED';assert.match(validateBacklog(data).join('\n'),/no recorded validation/);
 data.tasks[0].validation=['Actual test passed'];data.tasks.push({...data.tasks[0],id:'TEST-002',status:'PENDING'});data.tasks[0].dependencies=['TEST-002'];
 assert.match(validateBacklog(data).join('\n'),/unfinished dependency/);
});
test('invalid tasks, missing IDs, dependency cycles and malformed registries are rejected',()=>{
 const data=backlog();data.tasks.push({...data.tasks[0],id:'TEST-002',dependencies:['TEST-001']});data.tasks[0].dependencies=['TEST-002'];
 assert.match(validateBacklog(data).join('\n'),/cycle/);
 data.tasks[0].dependencies=['UNKNOWN-001'];assert.match(validateBacklog(data).join('\n'),/Unknown dependency/);
 data.tasks[0].dependencies={};assert.doesNotThrow(()=>validateBacklog(data));assert.match(validateBacklog(data).join('\n'),/Invalid task/);
 const second=backlog();second.agents=[{id:'unsafe',worktree:'/tmp/agent',branch:'agent/test',active:true,taskIds:['TEST-001'],files:['../private.ts']}];
 assert.match(validateBacklog(second).join('\n'),/Invalid assignment/);
});
test('source allowlist excludes secrets, generated data, traversal and dotfiles',()=>{
 for(const file of ['.env.local','app/../../secret.ts','data/project.json','models/config.json','app/.env.json','app//x.ts','/tmp/a.ts','app/editor/file.pem','app/../secret.ts']) assert.equal(safeSourceName(file),false,file);
 assert.equal(safeSourceName('app/editor/recovery.ts'),true);assert.equal(safeSourceName('docs/agent-reports/QA.md'),true);
});
test('active assignments are snapshotted atomically and later updates replace only that file',()=>{
 const f=fixture();try{
  let saved=snapshotAssignments(f.root,[f.agent]);assert.equal(saved.files.length,1);assert.deepEqual(saved.warnings,[]);assert.equal(fs.readFileSync(f.target,'utf8'),fs.readFileSync(f.file,'utf8'));
  fs.writeFileSync(f.file,'const draft = "new";\n');saved=snapshotAssignments(f.root,[f.agent]);assert.equal(fs.readFileSync(f.target,'utf8'),'const draft = "new";\n');assert.equal(saved.files[0].sha256.length,64);
  assert.equal(fs.readdirSync(path.dirname(f.target)).some(name=>name.endsWith('.tmp')),false);
 }finally{f.cleanup();}
});
test('completed assignments and unavailable source files retain previous recovery copies',()=>{
 const f=fixture();try{
  snapshotAssignments(f.root,[f.agent]);const original=fs.readFileSync(f.target,'utf8');
  fs.writeFileSync(f.file,'unrelated later branch change');assert.equal(snapshotAssignments(f.root,[{...f.agent,active:false}]).files.length,0);assert.equal(fs.readFileSync(f.target,'utf8'),original);
  fs.rmSync(f.worktree,{recursive:true});const result=snapshotAssignments(f.root,[f.agent]);assert.equal(result.files.length,0);assert.match(result.warnings[0],/unavailable/);assert.equal(fs.readFileSync(f.target,'utf8'),original);
 }finally{f.cleanup();}
});
test('source symlinks, dangling links and linked parent directories never become snapshots',()=>{
 for(const mode of ['file','dangling','parent']){const f=fixture();try{
  const secret=path.join(f.directory,'secret.ts');fs.writeFileSync(secret,'private content');fs.rmSync(f.file);
  if(mode==='parent'){fs.rmdirSync(path.dirname(f.file));fs.symlinkSync(f.directory,path.dirname(f.file));f.agent.files=['app/editor/secret.ts'];}
  else fs.symlinkSync(mode==='file'?secret:path.join(f.directory,'missing.ts'),f.file);
  const result=snapshotAssignments(f.root,[f.agent]);assert.equal(result.files.length,0);assert.match(result.warnings.join('\n'),/Symbolic/);assert.equal(fs.existsSync(f.target),false);
 }finally{f.cleanup();}}
});
test('linked destination directories are rejected without writing outside recovery storage',()=>{
 const f=fixture();try{
  const outside=path.join(f.directory,'outside');fs.mkdirSync(outside);fs.symlinkSync(outside,path.join(f.root,'data'));
  const result=snapshotAssignments(f.root,[f.agent]);assert.equal(result.files.length,0);assert.match(result.warnings.join('\n'),/Symbolic/);assert.deepEqual(fs.readdirSync(outside),[]);
 }finally{f.cleanup();}
});
test('atomic checkpoint writes keep complete content with no temporary leftovers',()=>{
 const f=fixture();try{const target=path.join(f.root,'CHECKPOINT.md');atomicWrite(target,'first');atomicWrite(target,'second');assert.equal(fs.readFileSync(target,'utf8'),'second');assert.deepEqual(fs.readdirSync(f.root),['CHECKPOINT.md']);}finally{f.cleanup();}
});
