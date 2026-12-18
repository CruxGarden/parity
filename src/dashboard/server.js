import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { lstatSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { load, slug } from '../project.js';
import { images, launch } from '../local.js';

export function addFeature(root, { key, title, goal, level, outcomes, required }) {
  const { targets, specs } = load(root);
  const text = (v) => typeof v === 'string' && v.trim() && v.length <= 2000;
  if (
    !slug(key) ||
    key.length > 80 ||
    !text(title) ||
    !text(goal) ||
    !['logic', 'ui', 'device', 'pair'].includes(level) ||
    (level === 'pair' && targets.length < 2) ||
    !Array.isArray(outcomes) ||
    !outcomes.length ||
    !outcomes.every(text) ||
    !Array.isArray(required) ||
    required.some((t) => !targets.includes(t)) ||
    (level === 'pair' && required.length === 1) ||
    new Set(required).size !== required.length
  )
    throw Error('Check the feature fields.');
  if (specs.has(key)) throw Error('This feature already exists.');
  const directory = join(root, 'parity', 'features');
  if (
    realpathSync(directory) !== join(realpathSync(root), 'parity', 'features') ||
    lstatSync(directory).isSymbolicLink()
  )
    throw Error('Use a regular project feature directory.');
  const feature = featureSpec({ key, title, goal, level, outcomes, required });
  writeFileSync(join(directory, key + '.json'), JSON.stringify(feature, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
  });
}

// Shared with the offline exporter, which cannot write to a checkout directly.
export function featureSpec({ key, title, goal, level, outcomes, required }) {
  const require =
    level === 'pair'
      ? required.flatMap((a) => required.filter((b) => b !== a).map((b) => a + '->' + b))
      : required;
  return {
    title,
    goal,
    criteria: outcomes.map((expect, i) => ({
      id: 'AC-' + key + '-' + (i + 1),
      level,
      require,
      test: 'outcome-' + (i + 1),
      expect,
    })),
  };
}

export function serve(root, actions, renderPage) {
  const prefix = '/' + randomBytes(24).toString('hex') + '/';
  const active = new Map(),
    captures = new Map();
  const server = createServer(async (req, res) => {
    const reply = (status, body, type = 'application/json') => {
      res.writeHead(status, {
        'Content-Type': type + '; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Frame-Options': 'DENY',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };
    const host = '127.0.0.1:' + server.address().port;
    if (req.headers.host !== host || !req.url.startsWith(prefix)) return reply(404, {});
    const op = req.url.slice(prefix.length);
    try {
      if (req.method === 'GET' && !op)
        return reply(
          200,
          renderPage({
            controls: Array.from(actions, ([target, cmd]) => ({
              target,
              start: !!cmd.start,
              capture: !!cmd.capture,
            })),
            captures: [...captures.values()].flat(),
          }),
          'text/html',
        );
      if (
        req.method !== 'POST' ||
        req.headers.origin !== 'http://' + host ||
        req.headers['content-type'] !== 'application/json'
      )
        return reply(403, {});
      let raw = '';
      for await (const chunk of req.setEncoding('utf8')) {
        raw += chunk;
        if (raw.length > 32768) return reply(413, { error: 'Request too large.' });
      }
      const body = JSON.parse(raw);
      if (op === 'add') {
        addFeature(root, body);
        return reply(201, { saved: true });
      }
      const target = body.target;
      const cmd = actions.get(target);
      if (!cmd) return reply(400, { error: 'Unknown target.' });
      const current = active.get(target);
      if (op === 'status') return reply(200, { running: !!current });
      if (op === 'stop' && current) {
        current.kill();
        return reply(200, {});
      }
      if (op === 'start' && cmd.start && !current) {
        const { child, exited } = launch(root, cmd.start);
        active.set(target, child);
        exited
          .catch((e) => {
            if (!child.killed) console.error(e.message);
          })
          .finally(() => active.delete(target));
        await new Promise((resolve, reject) => {
          child.once('spawn', resolve);
          child.once('error', reject);
        });
        return reply(200, {});
      }
      if (op === 'capture' && cmd.capture && !active.has('capture:' + target)) {
        const dir = mkdtempSync(join(tmpdir(), 'parity-shots-'));
        const { child, exited } = launch(root, cmd.capture, dir);
        const timeout = setTimeout(() => child.kill('SIGKILL'), 120000);
        active.set('capture:' + target, child);
        try {
          await exited;
          const shots = images(dir);
          if (!shots.length) throw Error('Capture produced no PNGs.');
          captures.set(
            target,
            shots.map((image) => ({ ...image, target })),
          );
          console.log('Captured ' + target + ' in ' + dir);
          return reply(200, { shots: captures.get(target) });
        } finally {
          clearTimeout(timeout);
          active.delete('capture:' + target);
        }
      }
      return reply(409, { error: 'Action unavailable or already running.' });
    } catch (e) {
      console.error(e.message);
      return reply(400, {
        error:
          op === 'add' && e.message === 'This feature already exists.'
            ? e.message
            : 'Action failed. Check the Parity terminal.',
      });
    }
  });
  server.stop = () => {
    for (const child of active.values()) child.kill();
    server.close();
  };
  return server.listen(0, '127.0.0.1', () => {
    server.url = 'http://127.0.0.1:' + server.address().port + prefix;
    console.log(server.url);
  });
}
