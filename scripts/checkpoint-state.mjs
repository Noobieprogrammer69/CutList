/** Pure backlog validation and allowlisted, atomic development snapshots. */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
export const TASK_STATES = new Set(['PENDING','IN_PROGRESS','BLOCKED','REVIEW_REQUIRED','TESTING','COMPLETED']);
const EXTENSIONS = new Set(['.ts','.tsx','.mjs','.py','.md','.json','.css','.txt']);
export function safeSourceName(name) {
  return typeof name === 'string' && /^[a-zA-Z0-9_./-]+$/.test(name) && !path.isAbsolute(name)
    && name.split('/').every(part => part && !part.startsWith('.'))
    && ['app','worker','scripts','tests','docs'].includes(name.split('/')[0]) && EXTENSIONS.has(path.extname(name));
}
export function validateBacklog(backlog) {
  const failures = [];
  if (!backlog || backlog.schemaVersion !== 1 || !Array.isArray(backlog.tasks) || backlog.tasks.length > 1000) return ['Invalid task backlog schema.'];
  const byId = new Map();
  for (const task of backlog.tasks) {
    if (!task || typeof task !== 'object') { failures.push('Invalid task record.'); continue; }
    if (!/^[A-Z]+-\d{3}$/.test(task.id) || byId.has(task.id)) failures.push(`Invalid/duplicate task ID ${task.id}`);
    byId.set(task.id, task);
    if (!TASK_STATES.has(task.status) || typeof task.owner !== 'string' || !task.owner.trim()
      || typeof task.acceptance !== 'string' || !task.acceptance.trim() || !Array.isArray(task.dependencies)
      || task.dependencies.some(id => typeof id !== 'string') || !Array.isArray(task.validation)
      || task.validation.some(result => typeof result !== 'string')) failures.push(`Invalid task fields ${task.id}`);
    if (task.status === 'COMPLETED' && !task.validation?.length) failures.push(`Completed task ${task.id} has no recorded validation`);
  }
  if (failures.length) return failures;
  const visited = new Set(), visiting = new Set();
  function visit(id) {
    if (visiting.has(id)) { failures.push(`Dependency cycle at ${id}`); return; }
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dependency of byId.get(id)?.dependencies || []) {
      if (!byId.has(dependency)) failures.push(`Unknown dependency ${dependency} of ${id}`); else visit(dependency);
      if (byId.get(id).status === 'COMPLETED' && byId.get(dependency)?.status !== 'COMPLETED') failures.push(`Completed task ${id} has unfinished dependency ${dependency}`);
    }
    visiting.delete(id); visited.add(id);
  }
  for (const id of byId.keys()) if (Array.isArray(byId.get(id)?.dependencies)) visit(id);
  if (!byId.has(backlog.currentTask)) failures.push('Unknown currentTask');
  if (!Number.isInteger(backlog.currentPhase) || backlog.currentPhase < 0 || backlog.currentPhase > 10) failures.push('Invalid currentPhase');
  if (backlog.agents !== undefined) {
    if (!Array.isArray(backlog.agents)) failures.push('Invalid agent registry');
    else {
      const agents = new Set();
      for (const agent of backlog.agents) {
        if (!agent || typeof agent !== 'object') { failures.push('Invalid agent assignment'); continue; }
        if (typeof agent.id !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(agent.id) || agents.has(agent.id)) failures.push('Invalid/duplicate agent ID');
        agents.add(agent.id);
        if (typeof agent.worktree !== 'string' || !path.isAbsolute(agent.worktree) || /[\0\r\n]/.test(agent.worktree)
          || typeof agent.branch !== 'string' || !agent.branch || /[\0\r\n]/.test(agent.branch)
          || typeof agent.active !== 'boolean' || !Array.isArray(agent.files) || agent.files.some(name => !safeSourceName(name))
          || !Array.isArray(agent.taskIds) || agent.taskIds.some(id => !byId.has(id))) failures.push(`Invalid assignment for ${agent.id}`);
      }
    }
  }
  return failures;
}
function regularPath(base, relative) {
  const rootInfo = fs.lstatSync(base);
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new Error('A regular worktree/storage directory is required.');
  let current = base;
  const parts = relative.split(path.sep);
  for (let index=0; index<parts.length; index++) {
    current = path.join(current,parts[index]);
    try {
      const info = fs.lstatSync(current);
      if (info.isSymbolicLink()) throw new Error('Symbolic links are not snapshotted.');
      if (index<parts.length-1 && !info.isDirectory()) throw new Error('A snapshot directory is not a directory.');
    } catch(error) { if(error.code==='ENOENT') return; throw error; }
  }
}
export function atomicWrite(target, data) {
  const temporary = `${target}.${randomUUID()}.tmp`;
  let descriptor;
  try {
    descriptor = fs.openSync(temporary, 'wx', 0o600);
    fs.writeFileSync(descriptor,data); fs.fsyncSync(descriptor); fs.closeSync(descriptor); descriptor = undefined;
    fs.renameSync(temporary,target);
    const parent = fs.openSync(path.dirname(target),fs.constants.O_RDONLY);
    try { fs.fsyncSync(parent); } finally { fs.closeSync(parent); }
  } finally { if (descriptor !== undefined) fs.closeSync(descriptor); fs.rmSync(temporary,{force:true}); }
}
export function snapshotAssignments(root, agents) {
  const result = { files: [], warnings: [] };
  for (const agent of agents.filter(agent => agent.active)) {
    if (!/^[a-z][a-z0-9_]{0,63}$/.test(agent.id) || !path.isAbsolute(agent.worktree)) { result.warnings.push('Unsafe agent assignment; previous snapshots retained.'); continue; }
    for (const file of agent.files) {
      try {
        if (!safeSourceName(file)) throw new Error('Unsafe source file assignment.');
        if (!fs.existsSync(agent.worktree)) { result.warnings.push(`${agent.id}: worktree unavailable; previous snapshots retained.`); break; }
        regularPath(agent.worktree,file);
        const source = path.join(agent.worktree,file);
        if (!fs.existsSync(source)) continue;
        const info = fs.statSync(source);
        if (!info.isFile() || info.size > 8*1024*1024) throw new Error('Snapshot source must be a regular file under 8 MB.');
        const fd = fs.openSync(source, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
        let data;
        try { data = fs.readFileSync(fd); const after = fs.fstatSync(fd); if (after.size !== info.size || after.mtimeMs !== info.mtimeMs) throw new Error('Source changed while reading; previous snapshot retained.'); }
        finally { fs.closeSync(fd); }
        const relative = path.join('data','development-recovery','pending',agent.id,file);
        regularPath(root,relative);
        const target = path.join(root,relative);
        fs.mkdirSync(path.dirname(target),{recursive:true});
        atomicWrite(target,data);
        result.files.push({ agent:agent.id, file, bytes:data.length, sha256:createHash('sha256').update(data).digest('hex') });
      } catch(error) { result.warnings.push(`${agent.id}: ${file}: ${error.message}`); }
    }
  }
  return result;
}
