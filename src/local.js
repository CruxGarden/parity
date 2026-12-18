import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { tmpdir } from 'node:os';
import { load } from './project.js';

// Only an explicit CLI invocation can opt in to running commands. Never pass
// command lines from a feature, browser, report or runner into this launcher.
export function localActions(project, file) {
  if (!file) return new Map();
  const config = JSON.parse(readFileSync(resolve(project.root, file), 'utf8'));
  const actions = new Map();
  for (const [target, commands] of Object.entries(config)) {
    if (!project.targets.includes(target) || !commands || !Object.keys(commands).length)
      throw Error('Invalid local target ' + target);
    for (const [kind, argv] of Object.entries(commands)) {
      if (
        !['start', 'capture'].includes(kind) ||
        !Array.isArray(argv) ||
        !argv.length ||
        argv.some((arg) => typeof arg !== 'string' || !arg.trim() || arg.includes('\0'))
      )
        throw Error('Invalid local command for ' + target);
    }
    actions.set(target, commands);
  }
  return actions;
}

export function images(dir) {
  if (!dir) return [];
  let bytes = 0;
  const files = readdirSync(dir, { withFileTypes: true }).filter((f) => f.isFile() && /\.png$/i.test(f.name));
  if (files.length > 32) throw Error('Choose up to 32 PNG screenshots.');
  return files
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ name }) => {
      const path = join(dir, name);
      bytes += statSync(path).size;
      if (bytes > 32 * 1024 * 1024) throw Error('Screenshots exceed 32 MiB.');
      const png = readFileSync(path);
      if (png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw Error('Invalid PNG ' + name);
      return { name, src: 'data:image/png;base64,' + png.toString('base64') };
    });
}

export function launch(root, command, captureDir, interactive = false) {
  const [exe, ...args] = command;
  const child = spawn(exe, args, {
    cwd: captureDir || root,
    stdio: interactive ? 'inherit' : ['ignore', 'inherit', 'inherit'],
    env: captureDir ? { ...process.env, PARITY_ROOT: root, PARITY_SCREENSHOTS: captureDir } : process.env,
    shell: false,
  });
  const exited = once(child, 'exit').then(([code, signal]) => {
    if (code !== 0) throw Error('Command exited with ' + (signal || code));
  });
  return { child, exited };
}

export async function runLocal(root, kind, args) {
  const string = { type: 'string' };
  const { values } = parseArgs({
    args,
    options: { target: string, local: string, ...(kind === 'capture' ? { out: string } : {}) },
  });
  const actions = localActions(load(root), values.local ?? 'parity.local.json');
  const target = values.target ?? (actions.size === 1 ? actions.keys().next().value : undefined);
  const cmd = actions.get(target)?.[kind];
  if (!cmd) throw Error('Choose a configured --target for ' + kind);
  let dir;
  if (kind === 'capture') {
    dir = values.out ? resolve(root, values.out) : mkdtempSync(join(tmpdir(), 'parity-shots-'));
    if (values.out) mkdirSync(dir, { mode: 0o700 });
  }
  await launch(root, cmd, dir, true).exited;
  if (dir) {
    if (!images(dir).length) throw Error('Capture produced no PNGs.');
    console.log(dir);
  }
}
