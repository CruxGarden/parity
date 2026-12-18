import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load, select } from './project.js';
import { check, success } from './check.js';
import { tasks } from './tasks.js';

// Demonstrate an actual failing assertion, using only the bundled example.
export function demo(example) {
  const root = mkdtempSync(join(tmpdir(), 'parity-demo-'));
  try {
    cpSync(example, root, { recursive: true });
    const project = load(root);
    const selected = select(project, { feature: 'drafts' });
    const phone = join(root, 'phone/probe.mjs');
    const original = readFileSync(phone, 'utf8');
    writeFileSync(phone, original.replace('? text : false', String.raw`? text.replaceAll('\n', '') : false`));
    console.log('1  The phone drops line breaks. Desktop keeps them.\n');
    const first = check(project, selected, () => {});
    for (const row of first) {
      console.log('   ', row.criterion, row.target.padEnd(8), row.status.toUpperCase());
    }
    const failures = first.filter(r => r.status !== 'pass');
    if (failures.length !== 1 || failures[0].status !== 'fail' || failures[0].target !== 'phone' ||
        failures[0].test !== 'multiline') throw new Error('Unexpected demo result');
    console.log('\n   Expected', JSON.stringify(failures[0].expected), 'and observed', JSON.stringify(failures[0].actual));
    const [job] = tasks(project, 'drafts', 'phone', { base: null, dirty: null });
    console.log('\n2  Assign the failing client to a developer or agent.\n');
    console.log('   ', job.id, '·', job.writeOnly.join(', '));
    console.log('   ', job.verify.join(' '));
    writeFileSync(phone, original);
    const final = check(project, selected, () => {});
    if (!success(final, true)) throw new Error('The corrected example failed verification');
    console.log('\n3  Restored the bundled phone implementation and retested both clients.\n');
    console.log('   ', final.length + '/' + final.length, 'checks passed.');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
