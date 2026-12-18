#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { plan, execute } from '../src/build.js';

try {
  const { values, positionals: [action, ...targets] } = parseArgs({
    allowPositionals:true, options:{ json:{type:'boolean'}, help:{type:'boolean'} },
  });
  if (!action || values.help) {
    console.log('Crux Garden Build\n\ncrux-build plan|dispatch|run [JOB ...] [--json]\nRun only in trusted checkouts. Plan and dispatch never start workers.');
  } else {
    if (!['plan','dispatch','run'].includes(action)) throw Error('Unknown action');
    const config = JSON.parse(readFileSync('crux-build.json','utf8'));
    const jobs = plan(process.cwd(),config,targets);
    const results = action === 'run' ? execute(process.cwd(),jobs) : jobs;
    if (values.json || action === 'dispatch') {
      console.log(JSON.stringify({version:1,action,jobs:results}));
    } else {
      for (const r of results) {
        console.log(r.id, r.project, r.status ?? (r.needs.length ? 'after ' + r.needs.join(', ') : 'ready'));
        if (r.status === 'failed') console.error(r.detail);
      }
    }
    if (results.some(r => r.status && r.status !== 'passed')) process.exitCode=1;
  }
} catch (error) { console.error('Crux Garden Build:',error.message); process.exitCode=2; }
