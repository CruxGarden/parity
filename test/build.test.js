import test from 'node:test';
import assert from 'node:assert/strict';
import { plan, execute } from '../src/build.js';

const job=(id,needs=[],exit=0)=>({id,needs,project:'main',paths:['src/'],
  command:[process.execPath,'-e','process.exit('+exit+')']});
const config={version:1,projects:{main:'.',other:'example'},
  jobs:[job('app',['lib']),job('test',['lib']),{...job('lib'),project:'other'}]};
test('dispatch resolves project roots and emits shared prerequisites once',()=>{
  const jobs=plan('.',config,['app','test']);
  assert.deepEqual(jobs.map(j=>j.id),['lib','app','test']);
  assert.equal(jobs[0].cwd,'example');
  assert.deepEqual(jobs[1].replay,['crux-build','run','app']);
  assert.ok(execute('.',jobs).every(j=>j.status==='passed'));
});
test('a failing prerequisite blocks dependents, independent tests still run',()=>{
  const jobs=plan('.',{...config,jobs:[job('app',['lib']),job('lib',[],3),job('test')]});
  const results=execute('.',jobs);
  assert.deepEqual(results.map(j=>j.status),['failed','blocked','passed']);
  assert.deepEqual(results[1].blockedBy,['lib']);
  assert.equal(results[0].code,3);
});
test('reject cycles, duplicates, missing dependencies and unsafe agent write scopes',()=>{
  for(const jobs of [[job('a',['b']),job('b',['a'])],[job('a'),job('a')],[job('a',['missing'])],
                     [{...job('a'),paths:['../']}]])
    assert.throws(()=>plan('.',{...config,jobs}));
});
