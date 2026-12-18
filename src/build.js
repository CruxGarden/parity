// The same job graph is available to the CLI, a client UI and external workers.
// Commands are trusted checkout code. Planning only reads metadata.
import { spawnSync } from 'node:child_process';
import { resolve, isAbsolute } from 'node:path';
import { revision } from './project.js';

const id = s => typeof s==='string' && /^[a-z][a-z0-9-]*$/.test(s);
const list = xs => Array.isArray(xs) && xs.every(x=>typeof x==='string' && x.trim() && !x.includes('\0'));
const fields = (row,keys) => row && typeof row==='object' && !Array.isArray(row) &&
  Object.keys(row).every(k=>keys.includes(k));

export function plan(root,config,targets=[]) {
  if (!fields(config,['version','projects','jobs']) || config.version!==1 ||
      !config.projects || !Array.isArray(config.jobs) || !config.jobs.length)
    throw Error('Expected version 1 with projects and jobs');
  const projects=new Map(Object.entries(config.projects));
  for (const [name,path] of projects) {
    if (!id(name) || !list([path]) || isAbsolute(path)) throw Error('Expected relative checkout for '+name);
  }
  const all=new Map(), ordered=new Map(), visiting=new Set(), revisions=new Map();
  for (const job of config.jobs) {
    if (!fields(job,['id','needs','project','command','paths']) || !id(job.id) || all.has(job.id) ||
        !projects.has(job.project) || !list(job.command) || !job.command.length ||
        !list(job.paths) || !job.paths.length || job.paths.some(p=>isAbsolute(p)||p.includes('\\')||p.split('/').includes('..')) ||
        !Array.isArray(job.needs ?? []) || !(job.needs ?? []).every(id))
      throw Error('Invalid or duplicate job '+job?.id);
    all.set(job.id,job);
  }
  function visit(name) {
    if (ordered.has(name)) return;
    if (visiting.has(name)) throw Error('Dependency cycle at '+name);
    const job=all.get(name);
    if (!job) throw Error('Unknown job '+name);
    visiting.add(name);
    const needs=job.needs ?? [];
    needs.forEach(visit);
    visiting.delete(name);
    const cwd=projects.get(job.project);
    if (!revisions.has(cwd)) revisions.set(cwd,revision(resolve(root,cwd)));
    ordered.set(name,{...job,cwd,needs,...revisions.get(cwd),replay:['crux-build','run',name]});
  }
  for (const name of targets.length ? targets : all.keys()) visit(name);
  return [...ordered.values()];
}

export function execute(root,jobs) {
  const results=new Map();
  for (const job of jobs) {
    const blockedBy=job.needs.filter(dep=>results.get(dep)?.status!=='passed');
    if (blockedBy.length) {
      results.set(job.id,{...job,status:'blocked',blockedBy});
      continue;
    }
    const [cmd,...args]=job.command;
    const t=Date.now();
    const proc=spawnSync(cmd,args,{cwd:resolve(root,job.cwd),encoding:'utf8',shell:false,
      timeout:1800000,killSignal:'SIGKILL',maxBuffer:16*1024*1024});
    const ok=!proc.error && proc.status===0;
    const detail=[proc.stdout,proc.stderr,proc.error?.message].filter(Boolean).join('\n').slice(-5000);
    results.set(job.id,{...job,status:ok?'passed':'failed',code:proc.status,signal:proc.signal,
                         elapsedMs:Date.now()-t,detail});
  }
  return [...results.values()];
}
