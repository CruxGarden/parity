import { cpSync, lstatSync, mkdirSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { slug, validateOwners } from './project.js';

export const initHelp = `parity init
  Choose clients, their directories and the first shared expectations in a terminal.

  parity init --target desktop=apps/home --target web --feature "drafts=Keep line breaks."
  parity init --example

  --target NAME[=DIR]         Repeat for each client. Defaults to the client name.
  --feature NAME[=EXPECTATION] Repeat for each feature. Defaults to onboarding.
  --dry-run                   Preview the paths without writing.
  --json                      Return the setup plan as JSON. Requires --target.
  --interactive               Read the wizard answers from stdin.
  --example                   Copy the runnable two-client demo.

With no flags and no terminal, init retains the original example behavior.`;

const defaults = 'desktop, web, ios, android';
const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const stat = path => lstatSync(path, { throwIfNoEntry: false });

function example(root) {
  const source = fileURLToPath(new URL('../example', import.meta.url));
  const files = readdirSync(source);
  if (files.some(file => stat(join(root, file)))) throw new Error('Example paths already exist. Use a fresh directory.');
  for (const file of files) cpSync(join(source, file), join(root, file), { recursive: true, force: false, errorOnExist: true });
  console.log('Created a two-client example. Try parity plan and parity check --strict.');
}

function entries(values, kind) {
  const result = new Map();
  for (const raw of values) {
    const split = raw.indexOf('=');
    const name = (split < 0 ? raw : raw.slice(0, split)).trim();
    if (!slug(name) || result.has(name)) throw new Error('Use unique lowercase ' + kind + ' names, e.g. my-' + kind + '.');
    result.set(name, split < 0 ? undefined : raw.slice(split + 1).trim());
  }
  return result;
}

function layout(targets, features) {
  const owners = {};
  for (const [name, path = name] of targets) {
    const directory = path.replace(/\/$/, '');
    const parts = directory.split('/');
    if (/^parity(?:\.json)?$/i.test(parts[0]) || parts.some(part =>
      /[<>"|?*]|[. ]$/.test(part) || reserved.test(part)))
      throw new Error('Invalid client directory ' + path);
    owners[name] = { targets: [name], paths: [directory + '/'] };
  }
  const config = { version: 1, owners, contract: ['parity/fixtures/'], integration: ['parity/integration/'], runners: [] };
  validateOwners(config);
  const files = { 'parity.json': config };
  for (const [name, expectation] of features) {
    if (reserved.test(name)) throw new Error('Reserved feature filename ' + name);
    const title = name[0].toUpperCase() + name.slice(1).replaceAll('-', ' ');
    files['parity/features/' + name + '.json'] = {
      title, goal: expectation || 'Define shared behavior for ' + title + '.',
      criteria: [{ id: 'AC-' + name + '-1', level: 'logic', require: [], test: name,
        expect: expectation || 'Describe an observable outcome for ' + title + '.' }],
    };
  }
  return files;
}

// Inspect every component before writing. A client directory can already contain source.
function directories(root, config) {
  const create = new Set(['parity', 'parity/features', 'parity/fixtures', 'parity/integration']);
  for (const owner of Object.values(config.owners)) {
    let relative = '';
    for (const part of owner.paths[0].slice(0, -1).split('/')) {
      relative = relative ? relative + '/' + part : part;
      const info = stat(join(root, relative));
      if (!info) create.add(relative);
      else if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Expected a local directory at ' + relative);
    }
  }
  return [...create];
}

function write(root, dirs, files) {
  const created = [];
  try {
    for (const dir of dirs) {
      const path = join(root, dir);
      mkdirSync(path);
      created.push(() => rmdirSync(path));
    }
    for (const [file, content] of Object.entries(files)) {
      const path = join(root, file);
      writeFileSync(path, JSON.stringify(content, null, 2) + '\n', { flag: 'wx' });
      created.push(() => unlinkSync(path));
    }
  } catch (error) {
    for (const undo of created.reverse()) {
      try { undo(); } catch { /* Leave nonempty directories alone. */ }
    }
    throw error;
  }
}

async function wizard(ask) {
  const targets = entries((await ask('Clients, comma separated', defaults)).split(','), 'client');
  for (const name of targets.keys()) targets.set(name, await ask('Directory for ' + name, name));
  const features = entries((await ask('Features, comma separated', 'onboarding')).split(','), 'feature');
  for (const name of features.keys()) features.set(name, await ask('What should every client do for ' + name + '? (optional)'));
  return layout(targets, features);
}

export async function init(root, args) {
  const list = { type: 'string', multiple: true }, bool = { type: 'boolean' };
  const { values } = parseArgs({ args, options: {
    target: list, feature: list, interactive: bool, example: bool, json: bool, 'dry-run': bool,
  } });
  if (values.example || (!args.length && !process.stdin.isTTY)) {
    if (args.length > 1) throw new Error('Use --example alone.');
    return example(root);
  }
  if (values.interactive && values.target) throw new Error('Choose --interactive or --target.');
  if (!values.target && (values.json || values.feature || (!process.stdin.isTTY && !values.interactive)))
    throw new Error('Supply --target for unattended setup. See parity init --help.');
  if (stat(join(root, 'parity.json')) || stat(join(root, 'parity')))
    throw new Error('parity.json or parity/ already exists. No changes made.');

  const reader = values.target ? null : createInterface({ input: process.stdin, output: process.stdout });
  const lines = reader?.[Symbol.asyncIterator]();
  async function ask(label, fallback = '') {
    reader.setPrompt(label + (fallback ? ' [' + fallback + ']' : '') + ' ');
    reader.prompt();
    const line = await lines.next();
    if (line.done) throw new Error('Setup cancelled. No changes made.');
    return line.value.trim() || fallback;
  }

  try {
    const files = reader ? await wizard(ask) :
      layout(entries(values.target, 'client'), entries(values.feature ?? ['onboarding'], 'feature'));
    const config = files['parity.json'];
    const dirs = directories(root, config);
    const dryRun = Boolean(values['dry-run']);
    const report = { dryRun, directories: dirs, files: Object.keys(files), config, features: Object.values(files).slice(1) };
    if (!values.json) {
      for (const [name, owner] of Object.entries(config.owners)) console.log(name + ' → ' + owner.paths[0]);
      console.log('Create directories: ' + dirs.join(', '));
      console.log('Create files: ' + report.files.join(', '));
      if (dryRun) return console.log('No changes made.');
      if (reader && !/^y(es)?$/i.test(await ask('Create project files? [y/N]'))) return console.log('No changes made.');
    }
    if (!dryRun) write(root, dirs, files);
    if (values.json) return console.log(JSON.stringify(report, null, 2));
    console.log('Run parity plan. Edit the criteria, set expected values and register test runners in parity.json.');
  } finally {
    reader?.close();
  }
}
