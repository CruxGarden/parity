#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { init, initHelp } from '../src/init.js';
import { dashboard, dashboardHelp } from '../src/dashboard/index.js';
import { runLocal } from '../src/local.js';
import { demo } from '../src/demo.js';
import { review } from '../src/review.js';
import { load, revision, select } from '../src/project.js';
import { tasks, printTasks } from '../src/tasks.js';
import { check, success } from '../src/check.js';

const help = [
  'Parity · one feature, independent clients',
  '',
  '  parity demo                             See a failing check and its fix in a temporary project',
  '  parity init                             Set up clients and features (see init --help)',
  '  parity dashboard [--report FILE]        Generate an offline web dashboard',
  '  parity dashboard --serve [--local FILE]  Add features and run configured local actions',
  '  parity start [--target NAME] [--local FILE]   Launch a local client',
  '  parity capture [--target NAME] [--local FILE] [--out DIR]  Capture PNG screenshots',
  '  parity plan [filters]                   See expectations and gaps',
  '  parity tasks --feature NAME [--role R]  Choose work or open a task',
  '  parity dispatch --feature NAME [--role R]  Export tasks without starting workers',
  '  parity review --feature NAME --role R --base SHA  Audit paths against a Git assignment',
  '  parity check [filters] [--strict]       Run fresh checks',
  '',
  'Filters    --feature NAME   --level logic|ui|device|pair   --target NAME (repeatable)',
  'Output     --json for machine-readable results. Dispatch always emits JSON.',
  'Strict     Fail if any selected case is still planned.',
].join('\n');

function overview(project, rows, running) {
  for (const [name, spec] of project.specs) {
    if (!rows.some(r => r.feature === name)) continue;
    console.log(spec.title + '\n' + spec.goal);
    for (const c of spec.criteria) {
      const matches = rows.filter(r => r.criterion === c.id);
      if (!matches.length) continue;
      console.log(' ', c.id, '(' + c.level + ')', c.expect);
      for (const [state, items] of Object.entries(Object.groupBy(matches, r => r.status))) {
        console.log('   ', state.padEnd(9), items.map(r => r.target).join(', '));
        for (const r of items) {
          if (r.reason) console.error(r.target, r.reason);
          if (state === 'fail') console.error(r.target, JSON.stringify({ actual: r.actual, expected: r.expected }));
        }
      }
    }
    console.log();
  }
  console.log(Object.entries(Object.groupBy(rows, r => r.status)).map(([s, items]) => items.length + ' ' + s).join(' · '));
  if (running) console.log(rows.filter(r => r.status === 'pass').length + '/' + rows.length + ' selected checks passed.');
}

async function main() {
  const [action, ...args] = process.argv.slice(2);
  if (action === 'dashboard') {
    if (args.includes('--help') || args.includes('-h')) return console.log(dashboardHelp);
    return dashboard(process.cwd(), args);
  }
  if (action === 'init' && (args.includes('--help') || args.includes('-h'))) return console.log(initHelp);
  if (!action || action === '-h' || action === '--help' || args.includes('--help')) return console.log(help);
  if (action === '--version') return console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version);
  const root = process.cwd();
  if (action === 'start' || action === 'capture') return runLocal(root, action, args);
  if (action === 'demo') {
    if (args.length) throw new Error('Run parity demo without options');
    return demo(fileURLToPath(new URL('../example', import.meta.url)));
  }
  if (action === 'init') return init(root, args);
  const work = ['tasks', 'dispatch', 'review'].includes(action);
  const running = action === 'check';
  if (!work && !running && action !== 'plan') throw new Error(help);
  const string = { type: 'string' }, bool = { type: 'boolean' };
  const { values } = parseArgs({ args, options: {
    feature: string, json: bool, ...(work ? { role: string } : { target: { ...string, multiple: true }, level: string }),
    ...(action === 'review' ? { base: string } : {}),
    ...(running ? { strict: bool } : {}),
  } });
  const project = load(root);
  const rev = revision(root);
  const json = data => console.log(JSON.stringify(data, null, 2));
  if (work) {
    const jobs = tasks(project, values.feature, values.role, rev);
    if (action === 'review') {
      if (!values.role) throw new Error('Choose a task with --role');
      const result = review(root, values.base, jobs[0]);
      if (!result.inScope) process.exitCode = 1;
      if (values.json) return json(result);
      console.log(result.task, result.changed.length, 'changed paths');
      for (const file of result.outside) console.log('Outside scope', file);
      return;
    }
    return values.json || action === 'dispatch' ? json(jobs) : printTasks(jobs, values.feature);
  }
  const selected = select(project, values);
  const rows = running ? check(project, selected, console.error) :
    selected.map(({expected, ...r}) => ({ ...r, status: r.required ? 'required' : 'planned' }));
  const strict = Boolean(values.strict);
  const gate = running ? success(rows, strict) : null;
  if (values.json) json({ ...rev, action, strict, filtered: selected.length !== project.rows.length,
    gate, selectedComplete: running ? success(rows, true) : null, rows });
  else {
    overview(project, rows, running);
    if (running) console.log(gate ? 'Gate passed.' : 'Gate failed.');
  }
  if (gate === false) process.exitCode = 1;
}
try { await main(); } catch (error) { console.error('Parity:', error.message); process.exitCode = 2; }
