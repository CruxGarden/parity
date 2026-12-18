import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../bin/parity.js', import.meta.url));
const feature = 'parity/features/drafts.json';

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'parity-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (status, ...args) => {
    const out = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
    assert.equal(out.status, status, out.stderr + out.stdout);
    return args.includes('--json') ? JSON.parse(out.stdout) : out.stdout;
  };
  const write = (file, data) => writeFileSync(join(cwd, file), data);
  const edit = (file, fn) => {
    const data = JSON.parse(readFileSync(join(cwd, file), 'utf8'));
    fn(data);
    write(file, JSON.stringify(data));
  };
  run(0, 'init');
  return { cwd, run, edit, write, git: (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim() };
}

test('fresh checks identify one drift and preserve the other client', t => {
  const { run, write } = fixture(t);
  assert.equal(run(0, 'check', '--strict', '--json').rows.length, 4);
  write('phone/probe.mjs', "console.log(JSON.stringify({ multiline: 'ab', blank: false }))");
  run(2, 'init');
  const { rows } = run(1, 'check', '--json');
  assert.deepEqual(rows.filter(r => r.status !== 'pass').map(r => [r.target, r.criterion]), [['phone', 'AC-drafts-1']]);
  assert.equal(run(0, 'check', '--target', 'desktop', '--json').filtered, true);
});

test('agent and human tasks share dependencies, scope and executable commands', t => {
  const { run } = fixture(t);
  const args = ['--feature', 'drafts', '--json'];
  const jobs = run(0, 'dispatch', ...args);
  assert.deepEqual(run(0, 'tasks', ...args), jobs);
  assert.deepEqual(jobs.at(-1).dependsOn, ['drafts-phone', 'drafts-desktop']);
  const [phone] = run(0, 'dispatch', ...args, '--role', 'phone');
  assert.deepEqual(phone.dependsOn, ['drafts-contract']);
  assert.deepEqual(phone.writeOnly, ['phone/']);
  assert.equal(phone.verify[0], 'parity');
  assert.match(run(0, 'tasks', '--feature', 'drafts', '--role', 'phone'), /parity check --feature drafts --target phone --strict/);
  run(0, ...phone.verify.slice(1));
});

test('logic cannot substitute for UI or inter-client delivery', t => {
  const { run, edit } = fixture(t);
  edit(feature, s => s.criteria.push(
    { id: 'AC-drafts-3', test: 'blank', expect: 'Observe picker', level: 'ui', require: [] },
    { id: 'AC-drafts-4', test: 'deliver', expect: 'Receive text', level: 'pair', require: [] },
  ));
  const result = run(0, 'check', '--json');
  assert.equal(result.selectedComplete, false);
  assert.equal(result.rows.filter(r => r.status === 'planned').length, 4);
  assert.deepEqual(run(1, 'check', '--level', 'pair', '--json').rows.map(r => r.target).sort(), ['desktop->phone', 'phone->desktop']);
  run(1, 'check', '--strict');
  run(2, 'check', '--level', 'pair', '--target', 'phone');
});

test('missing, incomplete and unsuccessful runners fail closed', t => {
  const { run, edit, write } = fixture(t);
  edit('parity.json', c => c.runners.pop());
  assert.equal(run(1, 'check', '--json').rows.filter(r => r.status === 'missing').length, 2);
  for (const code of ['process.exit(7)', 'console.log("bad")', 'console.log("{}")']) {
    write('desktop/probe.mjs', code);
    const result = run(1, 'check', '--target', 'desktop', '--json');
    assert.ok(result.rows.every(r => r.status === 'error'));
  }
});

test('reject ambiguous or invalid specs and filters', t => {
  const { run, edit } = fixture(t);
  run(2, 'plan', '--target', 'unknown');
  run(2, 'dispatch', '--feature', 'drafts', '--role', 'unknown');
  edit(feature, s => s.criteria.push(s.criteria[0]));
  run(2, 'plan');
  edit(feature, s => s.criteria.pop());
  edit('parity.json', s => s.owners.phone.paths.push('desktop/nested/'));
  run(2, 'plan');
});

test('review uses the original scope even if a worker edits the policy', t => {
  const { run, edit, git, write } = fixture(t);
  git('init', '-q');
  git('add', '.');
  git('-c', 'user.name=Parity', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  const args = ['review', '--feature', 'drafts', '--role', 'phone', '--base', base, '--json'];
  write('phone/new.txt', 'ok');
  assert.equal(run(0, ...args).inScope, true);
  edit('parity.json', c => c.owners.phone.paths.push('private/'));
  write('unassigned.txt', 'outside');
  git('add', 'parity.json');
  assert.deepEqual(run(1, ...args).outside, ['parity.json', 'unassigned.txt']);
});

test('demo runs independently of the caller’s project and leaves it unchanged', t => {
  const { run, write } = fixture(t);
  write('phone/probe.mjs', 'process.exit(5)');
  const output = run(0, 'demo');
  assert.match(output, /AC-drafts-1 phone\s+FAIL/);
  assert.match(output, /4\/4 checks passed/);
  run(1, 'check', '--target', 'phone');
});

function dashboardData(url) {
  const html = readFileSync(new URL(url.trim()), 'utf8');
  return JSON.parse(html.match(/id="snapshot">(.+?)<\/script>/s)[1]);
}

test('offline dashboard keeps a filtered check distinct from full coverage', t => {
  const { run, edit, write } = fixture(t);
  edit(feature, spec => spec.criteria.push({
    id: 'AC-drafts-3', test: 'pairing', expect: 'Receive the draft', level: 'pair', require: [],
  }));
  const report = run(0, 'check', '--target', 'phone', '--json');
  write('report.json', JSON.stringify(report));
  const url = run(0, 'dashboard', '--report', 'report.json', '--out', 'parity page.html', '--name', 'Project');
  const data = dashboardData(url);
  assert.equal(data.name, 'Project');
  assert.equal(data.total, 6);
  assert.equal(data.included, 2);
  assert.equal(data.verifiedRevision, false);
  const criteria = data.features[0].criteria;
  assert.deepEqual(criteria[1].cases.map(c => c.status).sort(), ['pass','untested']);
  assert.equal(criteria[1].cases.find(c => c.status === 'pass').actual, false);
  assert.deepEqual(criteria[2].cases.map(c => c.target).sort(), ['desktop->phone','phone->desktop']);
  assert.ok(criteria[2].cases.every(c => c.status === 'planned'));
  run(2, 'dashboard', '--out', 'parity page.html');
  assert.deepEqual(dashboardData(url), data);
});

test('dashboard never launches runners and treats project content as data', t => {
  const { run, edit, write } = fixture(t);
  const unsafe = '</script><script>alert(42)</script>';
  edit(feature, spec => { spec.title = unsafe; });
  edit('parity.json', config => {
    config.runners[0].command = ['node', '-e', 'require("node:fs").writeFileSync("dashboard.html","private marker")'];
  });
  const url = run(0, 'dashboard', '--out', 'dashboard.html');
  const html = readFileSync(new URL(url.trim()), 'utf8');
  assert.ok(!html.includes('private marker') && !html.includes(unsafe));
  assert.equal(dashboardData(url).features[0].title, unsafe);
  assert.equal(dashboardData(url).included, 0);
  write('invalid.json', '{}');
  run(2, 'dashboard', '--report', 'invalid.json');
});

test('dashboard reports failed checks, masks runner errors and rejects stale or duplicate evidence', t => {
  const { run, write, git } = fixture(t);
  write('phone/probe.mjs', 'console.error("private message"); process.exit(1)');
  write('desktop/probe.mjs', 'console.log(JSON.stringify({ multiline: "ab", blank: false }))');
  git('init', '-q');
  git('add', '.');
  git('-c','user.name=Test','-c','user.email=test@example.com','commit','-qm','project');
  const report = run(1, 'check', '--json');
  write('report.json', JSON.stringify(report));
  const url = run(0, 'dashboard', '--report', 'report.json', '--out', 'snapshot.html');
  assert.ok(!readFileSync(new URL(url.trim()), 'utf8').includes('private message'));
  assert.deepEqual(dashboardData(url).features[0].criteria[0].cases.map(c => c.status).sort(), ['error', 'fail']);
  for (const bad of [
    { ...report, base: 'another-commit' },
    { ...report, rows: [...report.rows, report.rows[0]] },
    { ...report, rows: report.rows.map(r => r.status === 'fail' ? { ...r, status: 'pass' } : r) },
  ]) {
    write('report.json', JSON.stringify(bad));
    run(2, 'dashboard', '--report', 'report.json');
  }
});

test('dashboard writes only new, valid planned features and protects local actions', async t => {
  const {cwd, run} = fixture(t);
  const {serve} = await import('../src/dashboard/server.js');
  const local = serve(cwd, new Map(), () => '<p>OK</p>');
  t.after(() => local.stop());
  await new Promise(resolve => local.once('listening', resolve));
  const {origin} = new URL(local.url);
  const post = (key, source = origin, path = 'add') => fetch(local.url + path, {
    method:'POST', headers:{Origin:source,'Content-Type':'application/json'},
    body:JSON.stringify({key, title:'Notes', goal:'Share notes', level:'ui', outcomes:['Edit','Read'],
      required:[], command:['node','-v']})
  });
  assert.equal((await post('notes','https://example.com')).status, 403);
  assert.equal((await post('../outside')).status, 400);
  assert.equal((await post('notes',origin,'start')).status, 400);
  assert.equal((await post('notes')).status, 201);
  assert.equal((await post('notes')).status, 400);
  const rows = run(0,'plan','--feature','notes','--json').rows;
  assert.equal(rows.length,4);
  assert.ok(rows.every(r=>r.status==='planned'));
});

test('local actions are opt-in and captures are isolated from the working directory', t => {
  const {run,write} = fixture(t);
  write('parity.local.json',JSON.stringify({desktop:{
    start:[process.execPath,'-e','console.log("ready")'],
    capture:[process.execPath,'-e',`require('fs').writeFileSync('scene.png',Buffer.from("89504e470d0a1a0a","hex"))`]
  }}));
  assert.equal(run(0,'start').trim(),'ready');
  run(2,'start','--target','missing');
  run(0,'capture','--out','frames');
  run(2,'capture','--out','frames');
  const url=run(0,'dashboard','--screenshots','frames','--out','gallery.html');
  const data=dashboardData(url);
  assert.equal(data.shots[0].name,'scene.png');
  assert.equal(data.controls,undefined);
  write('frames/untrusted.png','not an image');
  run(2,'dashboard','--screenshots','frames');
});
