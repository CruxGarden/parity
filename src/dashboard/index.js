import { isDeepStrictEqual, parseArgs } from 'node:util';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { load, revision, suite } from '../project.js';
import { images, localActions } from '../local.js';
import { featureSpec, serve } from './server.js';

export const dashboardHelp = `parity dashboard [--report checks.json] [--out dashboard.html] [--name "Project"]

parity dashboard --serve [--local parity.local.json] [--report checks.json]
Use --screenshots DIR to include up to 32 PNGs in either mode.
Use --serve to write new features locally. Only use --local with trusted commands.

Read the current plan and optionally a saved parity check --json report.
Print the file URL of an interactive offline page. Never runs a test.
The default destination is a private temporary directory.
Use a new filename for --out. Snapshots contain project details and observations.`;

const asset = name => readFileSync(new URL(name, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const id = r => r.criterion + '/' + r.target;

function evidence(project, report, rev) {
  const results = new Map();
  if (report === undefined) return results;
  if (report?.action !== 'check' || !Array.isArray(report.rows) || !report.rows.length)
    throw new Error('Provide a parity check --json report');
  if (rev.base && report.base && rev.base !== report.base)
    throw new Error('The report is from a different commit. Run parity check --json again.');
  const plan = new Map(project.rows.map(row => [id(row), row]));
  for (const row of report.rows) {
    const key = id(row), expected = plan.get(key);
    const runner = expected && project.runners.get(suite(expected));
    const runnable = runner && expected.expected != null;
    if (results.has(key) || !expected || typeof row.criterion !== 'string' || typeof row.target !== 'string' ||
        ['feature', 'level', 'test', 'required'].some(field => row[field] !== expected[field]) ||
        (runnable ? row.environment !== runner.environment || !['pass','fail','error'].includes(row.status)
                  : row.status !== (row.required ? 'missing' : 'planned')) ||
        (['pass','fail'].includes(row.status) && (row.actual == null ||
          (row.status === 'pass') !== isDeepStrictEqual(row.actual, expected.expected))))
      throw new Error('Report does not match the current plan at ' + key);
    results.set(key, row);
  }
  return results;
}

export function snapshot(project, rev, report, name) {
  const results = evidence(project, report, rev);
  const groups = Object.groupBy(project.rows, r => r.criterion);
  const features = Array.from(project.specs, ([key, { title, goal, criteria }]) => ({
    key, title, goal,
    criteria: criteria.map(({ id: criterion, level, test, expect, expected }) => ({
      criterion, level, test, expect, expected,
      cases: groups[criterion].map(row => {
        const result = results.get(id(row));
        const runner = project.runners.get(suite(row));
        const status = result?.status ?? (runner && expected != null ? 'untested' :
          row.required ? 'missing' : 'planned');
        // Keep commands, absolute paths, runner stderr and unrelated report metadata private.
        return { target: row.target, required: row.required, status,
          actual: ['pass', 'fail'].includes(status) ? result.actual : undefined,
          environment: runner?.environment };
      }),
    })),
  }));
  return {
    name: name || basename(project.root), created: new Date().toISOString(),
    revision: rev.base?.slice(0, 7), total: project.rows.length, included: results.size,
    verifiedRevision: Boolean(rev.base && rev.base === report?.base && !rev.dirty && report.dirty === false),
    targets: project.targets, features,
  };
}

export function render(data) {
  const script = asset('view.js') + '\n' + featureSpec.toString() + '\n' + asset('actions.js');
  const hash = createHash('sha256').update(script).digest('base64');
  const parts = { script, hash, css: asset('style.css'), json: JSON.stringify(data).replaceAll('<', '\\u003c') };
  return asset('index.html').replace(/{{(script|hash|css|json)}}/g, (_, part) => parts[part]);
}

export function dashboard(root, args) {
  const string = { type: 'string' };
  const { values } = parseArgs({ args, options: { out: string, report: string, name: string, screenshots: string, serve: { type: 'boolean' }, local: string } });
  const report = values.report === undefined ? undefined : JSON.parse(readFileSync(resolve(root, values.report), 'utf8'));
  const shots = images(values.screenshots && resolve(root,values.screenshots));
  function page(session) {
    const data = snapshot(load(root),revision(root),report,values.name);
    const fresh = session?.captures ?? [];
    const saved = shots.filter(shot => !fresh.some(c => c.name === shot.name));
    return render({...data, controls: session?.controls, shots: [...fresh, ...saved]});
  }
  if (values.serve) {
    if (values.out) throw Error('Choose --out or --serve.');
    page();
    const server=serve(root,localActions(load(root),values.local),page);
    for(const signal of ['SIGINT','SIGTERM']) process.once(signal,server.stop);
    return;
  }
  if (values.local) throw Error('--local requires --serve.');
  const html = page();
  const path = values.out === undefined ? join(mkdtempSync(join(tmpdir(), 'parity-')), 'dashboard.html') :
    resolve(root, values.out);
  writeFileSync(path, html, { flag: 'wx', mode: 0o600 });
  console.log(pathToFileURL(path).href);
}
