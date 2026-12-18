import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../bin/parity.js', import.meta.url));

function project(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'parity-init-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (status, args, input = '') => {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd, input, encoding: 'utf8', timeout: 10000 });
    assert.equal(result.status, status, result.stderr + result.stdout);
    return args.includes('--json') && !status ? JSON.parse(result.stdout) : result.stdout;
  };
  const read = file => JSON.parse(readFileSync(join(cwd, file), 'utf8'));
  return { cwd, run, read };
}

test('interactive setup captures one shared expectation and keeps untested clients planned', t => {
  const { run, read, cwd } = project(t);
  run(0, ['init', '--interactive'], 'ios, web\n\napps/site\ndrafts\nKeep line breaks.\ny\n');
  assert.deepEqual(read('parity.json').owners.web.paths, ['apps/site/']);
  assert.deepEqual(readdirSync(join(cwd, 'ios')), []);
  const plan = run(0, ['plan', '--json']);
  assert.deepEqual(plan.rows.map(r => [r.target, r.status]), [['ios', 'planned'], ['web', 'planned']]);
  const jobs = run(0, ['dispatch', '--feature', 'drafts', '--json']);
  assert.equal(jobs[1].criteria[0].expect, 'Keep line breaks.');
  assert.deepEqual(jobs.at(-1).dependsOn, ['drafts-ios', 'drafts-web']);
  run(1, ['check', '--strict']);
});

test('unattended setup previews the layout and keeps existing sources untouched', t => {
  const { run, read, cwd } = project(t);
  mkdirSync(join(cwd, 'apps', 'Qt Home'), { recursive: true });
  const file = join(cwd, 'apps', 'Qt Home', 'main.cpp');
  writeFileSync(file, 'original');
  const args = ['init', '--target', 'desktop=apps/Qt Home/', '--target', 'web',
    '--feature', 'drafts=Keep a=b intact.', '--feature', 'settings', '--json'];
  const preview = run(0, [...args, '--dry-run']);
  assert.deepEqual(readdirSync(cwd), ['apps']);
  assert.deepEqual(run(0, args).files, preview.files);
  assert.deepEqual(read('parity.json').owners.desktop.paths, ['apps/Qt Home/']);
  assert.equal(read('parity/features/drafts.json').criteria[0].expect, 'Keep a=b intact.');
  assert.equal(run(0, ['plan', '--json']).rows.length, 4);
  run(2, args);
  assert.equal(readFileSync(file, 'utf8'), 'original');
  assert.deepEqual(readdirSync(join(cwd, 'apps', 'Qt Home')), ['main.cpp']);
});

test('cancellation, invalid names and unsafe or conflicting scopes leave no partial project', t => {
  const { run, cwd } = project(t);
  run(0, ['init', '--interactive'], 'ios\n\nsettings\n\nn\n');
  run(2, ['init', '--interactive'], 'ios\n');
  for (const arg of ['web', 'ios=WEB/site', 'ios=../escape', 'ios=.git/refs', 'ios=parity',
    'ios=/tmp', 'integration', 'ios=..\\escape', 'ios=', 'ios=apps/CON']) {
    run(2, ['init', '--target', 'web', '--target', arg]);
  }
  run(2, ['init', '--target', 'web', '--feature', '../oops']);
  run(2, ['init', '--target', 'web', '--feature', 'nul']);
  run(2, ['init', '--target', 'web', '--feature', 'a', '--feature', 'a']);
  assert.deepEqual(readdirSync(cwd), []);
  writeFileSync(join(cwd, 'ios'), 'occupied');
  run(2, ['init', '--target', 'web', '--target', 'ios/app']);
  assert.deepEqual(readdirSync(cwd), ['ios']);
});

test('reject a linked parent directory before creating any client', t => {
  const { cwd, run } = project(t);
  const outside = project(t);
  symlinkSync(outside.cwd, join(cwd, 'apps'), 'junction');
  run(2, ['init', '--target', 'web', '--target', 'ios=apps/phone']);
  assert.deepEqual(readdirSync(cwd), ['apps']);
  assert.deepEqual(readdirSync(outside.cwd), []);
});

test('a generated contract goes from planned to verified and isolates a later regression', t => {
  const { run, read, cwd } = project(t);
  run(0, ['init', '--target', 'web', '--target', 'desktop', '--feature', 'drafts=Keep line breaks.']);
  const config = read('parity.json');
  const spec = read('parity/features/drafts.json');
  const save = (file, data) => writeFileSync(join(cwd, file), JSON.stringify(data));
  const probe = target => join(cwd, target, 'probe.mjs');
  Object.assign(spec.criteria[0], { expected: 'a\nb', require: 'all' });
  save('parity/features/drafts.json', spec);
  for (const target of ['web', 'desktop']) {
    config.runners.push({ target, feature: 'drafts', level: 'logic', environment: 'Node',
      command: [process.execPath, target + '/probe.mjs'] });
    writeFileSync(probe(target), String.raw`console.log(JSON.stringify({drafts: 'a\nb'.trim()}))`);
  }
  save('parity.json', config);
  assert.equal(run(0, ['check', '--strict', '--json']).selectedComplete, true);
  writeFileSync(probe('web'), String.raw`console.log(JSON.stringify({drafts: 'a\nb'.replaceAll('\n','')}))`);
  const failure = JSON.parse(run(1, ['check', '--strict', '--json']));
  assert.deepEqual(failure.rows.map(r => [r.target, r.status]), [['web', 'fail'], ['desktop', 'pass']]);
});

test('interactive defaults support all four clients and an explicit example still runs', t => {
  const { run } = project(t);
  run(0, ['init', '--interactive'], '\n'.repeat(7) + 'yes\n');
  assert.deepEqual(run(0, ['plan', '--json']).rows.map(r => r.target), ['desktop','web','ios','android']);
  const demo = project(t);
  demo.run(0, ['init', '--example']);
  demo.run(0, ['check', '--strict']);
});
