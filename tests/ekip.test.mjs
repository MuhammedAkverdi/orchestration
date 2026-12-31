import test, { describe } from 'node:test'; import A from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), cli = path.join(here, '..', 'skills', 'ekip', 'scripts', 'ekip.mjs');
const CHECK = 'node check.cjs';
function repo(name = 'proje ışık') {      // spaces and non-ASCII letters on purpose
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ekip-t-'))), root = path.join(d, name); fs.mkdirSync(path.join(root, 'src'), { recursive: true }); fs.mkdirSync(path.join(root, 'test'));
  const w = (f, t) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), t); }; w('src/a.js', '1\n'); w('src/b.js', '1\n'); w('test/a.test.js', 'old\n');
  w('check.cjs', "process.exit(require('fs').readFileSync('src/a.js','utf8').includes('BAD')?1:0)\n"); w('.gitignore', 'node_modules/\n');
  const g = (...a) => { const r = spawnSync('git', a, { cwd: root, encoding: 'utf8' }); A.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  g('init', '-q', '-b', 'main'); g('config', 'user.name', 't'); g('config', 'user.email', 't@t'); g('config', 'core.autocrlf', 'false'); g('add', '-A'); g('commit', '-qm', 'start');
  const env = { ...process.env, EKIP_FAKE: path.join(here, 'fake.mjs'), EKIP_HOME: path.join(d, 'home'), EKIP_HOST: 'claude', FAKE_SEEN: d }; delete env.NODE_TEST_CONTEXT;
  const e = (...a) => new Promise((done) => { let o = ''; const c = spawn(process.execPath, [cli, ...a], { cwd: root, env }); c.stdout.on('data', (x) => (o += x)); c.stderr.on('data', (x) => (o += x)); c.on('close', (code) => done({ code, o })); });
  const run = async (n, fake, ...a) => { w(`.ekip/briefs/${n}.md`, `# task ${n}\n${[fake].flat().map((f) => `FAKE ${JSON.stringify(f)}`).join('\n')}\n`); const s = await e('run', n, '--brief', `.ekip/briefs/${n}.md`, ...(a.includes('--scope') || a.includes('--role') ? [] : ['--scope', 'src/**']), ...a); if (s.code) return s; const r = await e('wait', n, '--max', '60'); return { ...r, start: s.o, j: JSON.parse(fs.readFileSync(path.join(root, '.ekip/runs', n, 'run.json'), 'utf8')) }; };
  const setup = async (...a) => { const r = await e('setup', '--check', CHECK, '--parallel', '4', '--share', ...a); A.equal(r.code, 0, r.o); return r; };
  return { d, root, w, g, e, run, setup, env, read: (f) => fs.readFileSync(path.join(root, f), 'utf8'), end: () => fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) };
}
const list = [], T = (n, f) => list.push([n, f]), go = ([n, f]) => test(n, async () => { const r = repo(); let bad; try { await f(r); } catch (e) { bad = e; } try { r.end(); } catch (e) { if (!bad) throw e; } if (bad) throw bad; });

T('team: suggestion uses another company as auditor; one tool alone works and says so', async (r) => {
  const a = await r.setup(); A.match(a.o, /worker\s+claude:m1/); A.match(a.o, /auditor\s+codex:m2/); A.match(a.o, /referee\s+agy:m2/); A.match(a.o, /different company/);
  Object.assign(r.env, { FAKE_CODEX: 'missing', FAKE_AGY: 'missing', FAKE_GEMINI: 'missing' }); const b = await r.setup('--main', 'claude'); A.match(b.o, /auditor\s+claude:m2/); A.match(b.o, /same company, different model/);
  const c = await r.setup('--worker', 'claude', '--auditor', 'claude'); A.match(c.o, /SAME model - weak check/);
});
T('team: the person chooses every role; wrong names are explained', async (r) => {
  const a = await r.setup('--worker', 'agy:x-1,codex:m1:low', '--referee', 'gemini', '--lead', 'codex'); A.match(a.o, /worker\s+agy:x-1  , reserve: codex:m1:low/); A.match(a.o, /open codex in this folder/);
  A.match((await r.e('role', 'auditor=claude:m2')).o, /auditor\s+claude:m2/); for (const [x, m] of [['worker=cursor', /unknown tool/], ['worker=codex:m1:huge', /effort for codex: low, high/], ['boss=codex', /roles: worker/], ['worker=codex:a;b', /not allowed/], ['worker=agy@nobody', /no agy account "nobody"/], ['worker=claude*0', /at least \*1/], ['worker=claude:--dangerous', /not allowed/]]) { const b = await r.e('role', x); A.equal(b.code, 1); A.match(b.o, m); }
});
T('accounts: own login folder, same person is noticed, free plan only in reserve', async (r) => {
  const add = (n, t = 'agy') => r.e('account', 'add', n, '--tool', t); A.match((await add('one')).o, /next: use it as agy@one/); await add('two'); await add('twin'); A.match((await add('one')).o, /exists already/); r.env.FAKE_CODEX = 'free'; const d = await r.e('detect'); A.match(d.o, /@twin .*SAME PERSON as the normal login/); A.match(d.o, /FREE plan/); A.match(d.o, /Gemini models 80%, Claude models 100%/);
  const s = await r.setup('--main', 'agy', '--parallel', '3'); A.match(s.o, /worker\s+agy@one:m1 \+ agy@two:m1\n/); A.match(s.o, /auditor\s+claude:m2  , reserve: codex:m2/); A.match((await r.e('account', 'login', 'one', '--no-window')).o, /in a terminal: .*ekip-login/); await r.e('account', 'remove', 'twin'); A.ok(fs.existsSync(path.join(r.d, 'home/accounts/agy-twin'))); A.doesNotMatch(r.read('.ekip/team.json'), /home/);
});
T('several workers: next free member, one account several times, reserve, most quota first', async (r) => {
  for (const n of ['a', 'b']) await r.e('account', 'add', n, '--tool', 'agy'); r.env.Q_a = '20'; r.env.Q_b = '70'; const s = await r.setup('--worker', 'agy@a:m1 + agy@b:m1*2, claude:m1', '--parallel', '4'); r.w('.ekip/briefs/w.md', 'FAKE {"sleep":60000}'); const go = async (n) => (await r.e('run', n, '--brief', '.ekip/briefs/w.md', '--scope', `src/${n}/**,src/a.js`)).o;
  A.match(await go('t1'), /worker agy@b:m1/); A.match(await go('t2'), /worker agy@a:m1/); const c = await go('t3'); A.match(c, /worker agy@b:m1/); A.match(c, /NOTE .*t1.* may change the same files/); const d = await go('t4'); A.match(d, /worker claude:m1/); A.match(d, /agy@a:m1 is busy/); A.match(await go('t5'), /the limit is 4/); await Promise.all(['t1', 't2', 't3', 't4'].map((n) => r.e('stop', n))); A.match(fs.readFileSync(path.join(r.d, 'who.txt'), 'utf8'), /worker a m1/);
  const auto = await r.e('role', 'worker=claude:m1*3'); A.match(auto.o, /at once\s+3/);
});
T('a limit rests the whole login for that company, not the other account', async (r) => {
  for (const n of ['a', 'b']) await r.e('account', 'add', n, '--tool', 'agy'); await r.setup('--worker', 'agy@a:m1 + agy@b:m2'); const x = await r.run('l', { limit: 'm1', write: { 'src/a.js': '2' } }, '--use', 'agy@a:m1'); A.equal(x.j.state, 'limited'); const y = await r.e('resume', 'l'); A.match(y.o, /agy@b:m2/); await r.e('wait', 'l', '--max', '60'); A.match((await r.e('status')).o, /l .*pass/); A.ok(JSON.parse(r.read('.ekip/cooldown.json'))['agy@a/google']);
});
T('an account whose login was changed by somebody else gets no work', async (r) => {
  await r.e('account', 'add', 'swap', '--tool', 'agy'); await r.setup('--worker', 'agy@swap:m1, claude:m1'); r.env.SWAPPED = '1'; const x = await r.run('s', { write: { 'src/a.js': '2' } }); A.match(x.start, /worker claude:m1/); A.match(x.start, /agy@swap:m1 is signed in as another person now \(thi\*\*\*@x\.y\)/); A.match((await r.e('account')).o, /WARNING @swap/);
  await r.e('account', 'login', 'swap', '--no-window'); const z = await r.run('s1b', { write: { 'src/a.js': '2' } }); A.match(z.start, /worker claude:m1/); A.match(z.start, /account confirm swap/); A.match((await r.e('account', 'confirm', 'swap')).o, /belongs to thi\*\*\*/); A.match((await r.e('account', 'remove', 'swap')).o, /the team of this project uses @swap/); const y = await r.run('s2', { write: { 'src/a.js': '2' } }); A.match(y.start, /worker agy@swap:m1/);
});
T('default team: a new project takes it without questions', async (r) => {
  await r.setup('--worker', 'codex:m2*2', '--default'); const p = path.join(r.d, 'second'); spawnSync('git', ['clone', '-q', r.root, p]); const s = (...a) => spawnSync(process.execPath, [cli, ...a], { cwd: p, env: r.env, encoding: 'utf8' }).stdout; A.match(s('detect'), /default team of this person[\s\S]*worker\s+codex:m2\*2/); const o = s('setup'); A.match(o, /worker\s+codex:m2\*2/); A.match(o, /at once\s+4/); A.match(o, /no check command given/);
});
T('project files go to another company only after a yes, asked again for a new one', async (r) => {
  const a = await r.e('setup', '--check', CHECK, '--worker', 'agy:m1', '--auditor', 'claude:m2', '--referee', 'claude', '--tester', 'claude', '--architect', 'claude', '--researcher', 'claude'); A.match(a.o, /will be sent to Google \(Antigravity\)/); const x = await r.run('n', { write: { 'src/a.js': '2' } }); A.match(x.o, /has not agreed yet.*Google/); A.match((await r.e('setup', '--share')).o, /next: doctor/); A.equal((await r.run('n', { write: { 'src/a.js': '2' } })).j.verdict, 'pass'); await r.e('role', 'worker=codex:m1'); A.match((await r.run('n2', {})).o, /OpenAI/);
});
T('--use cannot lower the number of auditors nor use a changed login', async (r) => {
  await r.e('account', 'add', 'swap', '--tool', 'agy'); await r.setup('--auditor', 'codex:m1 + agy@swap:m2'); await r.run('u', [{ role: 'worker', write: { 'src/a.js': '2' } }, { role: 'auditor', say: 'VERDICT: PASS' }]); await r.e('audit', 'u', '--use', 'codex:m1'); await r.e('wait', 'u-audit1', '--max', '60'); A.match((await r.e('merge', 'u')).o, /only 1 of 2 audits/); r.env.SWAPPED = '1'; A.match((await r.e('audit', 'u', '--use', 'agy@swap:m2')).o, /signed in as another person/); A.match((await r.e('doctor')).o, /BROKEN agy@swap:m2 .*another person/);
});
T('two auditors: both check, one FAIL stops, a missing one is asked for', async (r) => {
  const s = await r.setup('--auditor', 'codex:m1 + agy:m2, claude:m2'); A.match(s.o, /checked by 2 auditors and all must pass/); const f = (a) => [{ role: 'worker', write: { 'src/a.js': `${a}\n` } }, { role: 'auditor', say: 'VERDICT: PASS', limit: a === 'one' ? 'm1' : undefined }];
  await r.run('p', f('ok')); const a = await r.e('audit', 'p'); A.match(a.o, /p-audit1: codex:m1[\s\S]*p-audit2: agy:m2/); await r.e('wait', 'p-audit1', 'p-audit2', '--max', '60'); A.match((await r.e('status')).o, /then merge p/);
  const j = path.join(r.root, '.ekip/runs/p/run.json'), o = JSON.parse(fs.readFileSync(j, 'utf8')); fs.writeFileSync(j, JSON.stringify({ ...o, audits: [o.audits[0]] })); A.match((await r.e('merge', 'p')).o, /only 1 of 2 audits/); fs.writeFileSync(j, JSON.stringify({ ...o, audits: [o.audits[0], { ...o.audits[1], opinion: 'fail' }] })); A.match((await r.e('merge', 'p')).o, /did not pass/); fs.writeFileSync(j, JSON.stringify(o)); A.equal((await r.e('merge', 'p')).code, 0);
  await r.run('q', f('one')); await r.e('audit', 'q'); await r.e('wait', 'q-audit1', 'q-audit2', '--max', '60'); A.match((await r.e('show', 'q')).o, /1 of 2 audits are done - audit q again/); const b = await r.e('audit', 'q'); A.match(b.o, /q-audit3: claude:m2/); await r.e('wait', 'q-audit3', '--max', '60');
});
T('detect suggests the test command of the project', async (r) => { A.match((await r.e('detect')).o, /no test command found/); r.w('package.json', '{"scripts":{"test":"node --test"}}'); A.match((await r.e('detect')).o, /checks\s+npm test/); });
T('inside a sandbox the message says so', async (r) => { r.env.EKIP_TEST_SANDBOX = '1'; const a = await r.e('setup'); A.equal(a.code, 1); A.match(a.o, /OUTSIDE the sandbox/); });
test('the lead is recognised, also inside another tool', async () => { const { host } = await import('../skills/ekip/scripts/lib/team.mjs'); A.equal(host({ CLAUDECODE: '1' }), 'claude'); A.equal(host({ CLAUDECODE: '1', CODEX_THREAD_ID: 'x' }), 'codex'); A.equal(host({ CLAUDECODE: '1', ANTIGRAVITY_AGENT: '1' }), 'agy'); A.equal(host({}), null); });
T('project problems are explained with the fix', async (r) => {
  A.match((await r.run('x', {})).o, /run "setup" first/); await r.setup(); const p = path.join(r.d, 'empty'); fs.mkdirSync(p); const s = (d) => spawnSync(process.execPath, [cli, 'setup'], { cwd: d, env: r.env, encoding: 'utf8' }).stderr; A.match(s(p), /git init/); spawnSync('git', ['init', '-q'], { cwd: p }); A.match(s(p), /no commit yet/);
  r.g('add', '-f', '.ekip/team.json'); A.match((await r.e('status')).o, /could come from a stranger/);
});
T('good work: committed by us, person\'s folder untouched, audit is blind, merge works', async (r) => {
  await r.setup(); const a = await r.run('good', { write: { 'src/a.js': '2\n', 'src/new.js': 'n\n' }, report: undefined }); A.equal(a.j.verdict, 'pass', a.o); A.deepEqual(a.j.files, ['src/a.js', 'src/new.js']); A.equal(r.read('src/a.js'), '1\n'); A.match(a.o, /audit good/);
  A.match((await r.e('merge', 'good')).o, /no audit/); const au = await r.e('audit', 'good'); A.match(au.o, /independence: provider/); await r.e('wait', 'good-audit1', '--max', '60'); const seen = fs.readFileSync(path.join(r.d, 'auditor-m2.txt'), 'utf8'); A.match(seen, /src\/new\.js/); A.doesNotMatch(seen, /did it|claude/);
  A.match((await r.e('merge', 'good')).o, /audit did not pass/); A.match((await r.e('show', 'good-audit1')).o, /VERDICT: FAIL .*asked for separately/); A.equal(r.g('worktree', 'list').split('\n').length, 2);      // the audit folder is gone
  A.match((await r.e('audit', 'good')).o, /another audit cannot change that/);      // a FAIL cannot be washed away
  await r.run('good2', { write: { 'src/new.js': 'n\n' } }); r.env.FAKE_VERDICT = 'no idea'; await r.e('audit', 'good2'); await r.e('wait', 'good2-audit1', '--max', '60'); A.match((await r.e('show', 'good2')).o, /audit1: NONE/); A.equal((await r.e('merge', 'good2')).code, 1);
  r.env.FAKE_VERDICT = 'VERDICT: PASS'; await r.e('audit', 'good2'); await r.e('wait', 'good2-audit2', '--max', '60'); const mm = await r.e('merge', 'good2'); A.equal(mm.code, 0, mm.o); A.equal(r.read('src/new.js'), 'n\n');
});
T('audit PASS and FAIL decide about the merge; undo hint; nothing left behind', async (r) => {
  await r.setup(); const b = [{ role: 'worker', write: { 'src/a.js': '2\n' } }, { role: 'auditor', report: 'VERDICT: FAIL\n- src/a.js:1 wrong' }]; await r.run('m1', b); await r.e('audit', 'm1'); await r.e('wait', 'm1-audit1', '--max', '60'); A.match((await r.e('show', 'm1')).o, /audit m1-audit1: FAIL by codex:m2/); A.equal((await r.e('merge', 'm1')).code, 1);
  await r.run('m2', [b[0], { role: 'auditor', report: 'VERDICT: PASS\nchecked all' }]); await r.e('audit', 'm2'); await r.e('wait', 'm2-audit1', '--max', '60'); const m = await r.e('merge', 'm2'); A.equal(m.code, 0, m.o); A.equal(r.read('src/a.js'), '2\n'); A.match(m.o, /undo: git revert -m 1/); A.doesNotMatch((await r.e('status')).o, /merge m2/); A.doesNotMatch(r.g('branch'), /m2/); A.equal(r.g('status', '--porcelain'), '');
});
T('gate: scope, checks, tester, read-only, empty work', async (r) => {
  await r.setup(); const v = async (n, f, m, ...a) => { const x = await r.run(n, f, ...a); A.equal(x.j.verdict, 'fail', n); A.match(x.j.issues.join('|'), m); A.ok(!x.j.commit); return x; };
  await v('s1', { write: { 'src/a.js': '2', 'other.txt': 'x' } }, /outside the scope: other\.txt/); await v('s2', { write: { 'src/deep/x.js': '2' } }, /outside the scope/, '--scope', 'src/*.js'); const c = await v('s3', { write: { 'src/a.js': 'BAD' } }, /check failed \(exit 1\)/); A.doesNotMatch(c.j.issues[0], /WITHOUT/);
  await v('s4', { write: { 'src/a.js': '2' } }, /no test/, '--role', 'tester', '--scope', 'src/**'); await v('s5', { write: { 'src/a.js': '2' } }, /read-only role changed/, '--role', 'architect'); await v('s6', {}, /nothing was changed/); A.match((await r.e('run', 's7', '--brief', '.ekip/briefs/s1.md')).o, /--scope/);
});
T('gate: a check that was red before says so; changed old tests are pointed out', async (r) => {
  r.w('src/a.js', 'BAD\n'); r.g('commit', '-qam', 'bad'); await r.setup(); const x = await r.run('t1', { write: { 'src/b.js': '2' } }); A.match(x.j.issues[0], /also fails WITHOUT this change/); const y = await r.run('t2', { write: { 'src/a.js': 'ok', 'test/a.test.js': 'weaker' } }, '--scope', 'src/**,test/**'); A.equal(y.j.verdict, 'pass'); A.match(y.j.notes.join(), /existing tests were changed.*a\.test\.js/);
});
T('files made by a check are not committed; a check that rewrites the project is a fail', async (r) => {
  r.w('check.cjs', "const f=require('fs');f.mkdirSync('__pycache__',{recursive:true});f.writeFileSync('__pycache__/x.pyc','1');if(f.existsSync('src/flag'))f.writeFileSync('src/b.js','rewritten')\n"); r.g('commit', '-qam', 'c'); await r.setup(); const x = await r.run('k1', { write: { 'src/a.js': '2' } }); A.equal(x.j.verdict, 'pass', x.o); A.deepEqual(x.j.files, ['src/a.js']); const m = await r.e('merge', 'k1', '--no-audit', 't'); A.equal(m.code, 0, m.o); A.equal(r.g('ls-files').includes('pycache'), false);
  const y = await r.run('k2', { write: { 'src/flag': '1' } }); A.match(y.j.issues.join(), /a check changes a project file: src\/b\.js/);
});
T('unverified: no check command, or the person\'s folder changed meanwhile', async (r) => {
  await r.e('setup', '--no-check', '--parallel', '3', '--share'); const x = await r.run('u1', { write: { 'src/a.js': '2' } }); A.equal(x.j.verdict, 'unverified'); A.match((await r.e('merge', 'u1', '--no-audit', 'x')).o, /unverified/); await r.setup();
  r.w('.ekip/briefs/u2.md', 'FAKE {"write":{"src/a.js":"3"},"sleep":2500}'); await r.e('run', 'u2', '--brief', '.ekip/briefs/u2.md', '--scope', 'src/**'); r.w('src/b.js', 'by me'); await r.e('wait', 'u2', '--max', '60'); A.match((await r.e('show', 'u2')).o, /unverified[\s\S]*your own project folder changed/); A.match((await r.e('merge', 'u2', '--no-audit', 'x', '--accept', 'x')).o, /uncommitted changes/);
});
T('limit: member rests, second choice takes over, resume keeps the work', async (r) => {
  await r.setup('--worker', 'claude:m1,codex:m2'); const x = await r.run('l1', { limit: 'm1', write: { 'src/a.js': '2' } }); A.equal(x.j.state, 'limited'); A.ok(!x.j.commit); A.match(x.o, /resume l1/); const y = await r.e('resume', 'l1', '--note', 'go on'); A.match(y.o, /attempt 2.*codex:m2/); await r.e('wait', 'l1', '--max', '60'); A.match((await r.e('status')).o, /l1 .*done .*pass/); A.match(fs.readFileSync(path.join(r.d, 'worker-m2.txt'), 'utf8'), /## CONTINUE[\s\S]*From the lead: go on/);
});
T('budgets: steps, repeated error, refusals, time; login and model errors get a name', async (r) => {
  await r.setup(); const t = JSON.parse(r.read('.ekip/team.json')); t.limits = { steps: 20 }; r.w('.ekip/team.json', JSON.stringify(t)); const s = async (n, f, st, ...a) => A.equal((await r.run(n, f, ...a)).j.state, st, n);
  await s('b1', { steps: 50, sleep: 9000 }, 'budget'); await s('b2', { errors: 6, sleep: 9000 }, 'loop'); await s('b3', { denials: 5, sleep: 9000 }, 'denied'); await s('b4', { sleep: 20000 }, 'timeout', '--minutes', '0.03'); await s('b5', { fatal: 'Authentication required' }, 'auth'); await s('b6', { fatal: "The 'x' model is not supported" }, 'model'); await s('b7', { fatal: 'boom' }, 'failed');
});
T('merge: not into another branch than the one the work started from', async (r) => { await r.setup(); r.g('checkout', '-qb', 'side'); r.w('x.txt', '1'); r.g('add', 'x.txt'); r.g('commit', '-qm', 'side'); await r.run('b', { write: { 'src/a.js': '2' } }); r.g('checkout', '-q', 'main'); A.match((await r.e('merge', 'b', '--no-audit', 't')).o, /started from another branch than "main"/); });
T('merge: broken after merging or in conflict -> the branch does not move', async (r) => {
  await r.setup(); await r.run('c1', { write: { 'src/a.js': '2\n' } }); r.w('src/a.js', '9\n'); r.g('commit', '-qam', 'mine'); const h = r.g('rev-parse', 'HEAD'), m = await r.e('merge', 'c1', '--no-audit', 'test'); A.equal(m.code, 1); A.match(m.o, /branch is unchanged[\s\S]*conflict/); A.equal(r.g('rev-parse', 'HEAD'), h); A.equal(r.g('status', '--porcelain'), ''); A.equal(r.g('worktree', 'list').split('\n').length, 2);
});
T('dependencies are linked and never deleted; stop and clean', async (r) => {
  r.w('node_modules/p/i.js', 'x'); await r.setup(); const x = await r.run('d1', { write: { 'src/a.js': '2' } }); A.ok(fs.existsSync(path.join(x.j.dir, 'node_modules/p/i.js'))); A.equal(x.j.verdict, 'pass'); await r.e('clean', 'd1'); A.ok(fs.existsSync(path.join(r.root, 'node_modules/p/i.js'))); A.ok(!fs.existsSync(x.j.dir));
  r.w('.ekip/briefs/d2.md', 'FAKE {"sleep":30000}'); await r.e('run', 'd2', '--brief', '.ekip/briefs/d2.md', '--scope', 'src/**'); await new Promise((z) => setTimeout(z, 1200)); A.match((await r.e('stop', 'd2')).o, /stopped/); A.match((await r.e('status')).o, /d2 .*stopped/);
});
T('stop ends the AI tool itself; a restarted computer leaves no eternal run', async (r) => {
  await r.setup(); r.w('.ekip/briefs/z.md', `FAKE {"sleep":4000,"late":"late.txt"}`); await r.e('run', 'z1', '--brief', '.ekip/briefs/z.md', '--scope', '**'); const f = path.join(r.root, '.ekip/runs/z1/run.json'), j = () => JSON.parse(fs.readFileSync(f, 'utf8')); for (let i = 0; i < 40 && !j().toolPid; i++) await new Promise((z) => setTimeout(z, 100)); const d = j().dir; await r.e('stop', 'z1'); await new Promise((z) => setTimeout(z, 4500)); A.ok(!fs.existsSync(path.join(d, 'late.txt')), 'the tool went on after stop');
  fs.writeFileSync(f, JSON.stringify({ ...j(), state: 'running', pid: process.pid, started: new Date(Date.now() - 9e5).toISOString() })); const b = path.join(path.dirname(f), 'beat'), old = new Date(Date.now() - 6e5); fs.writeFileSync(b, ''); fs.utimesSync(b, old, old); A.match((await r.e('status')).o, /z1 .*crashed/);
});
T('two starts and two ends at the same moment', async (r) => {
  await r.setup('--worker', 'claude:m1*3', '--parallel', '3'); r.w('.ekip/briefs/q.md', 'FAKE {"limit":"m1","sleep":6000}'); const go = (n, ...a) => r.e('run', n, '--brief', '.ekip/briefs/q.md', '--scope', 'src/**', ...a), l = await Promise.all([go('q1'), go('q2', '--use', 'codex:m1'), go('q3', '--use', 'agy:m1'), go('q4'), go('q5')]); A.equal(l.filter((x) => !x.code).length, 3, l.map((x) => x.o).join('')); A.equal(l.filter((x) => /the limit is 3/.test(x.o)).length, 2);
  for (const n of ['q1', 'q2', 'q3', 'q4', 'q5']) await r.e('wait', n, '--max', '60'); const c = JSON.parse(r.read('.ekip/cooldown.json')); A.ok(Object.keys(c).length >= 1);
});
T('long names, no git identity, reviewer without target, changed packages', async (r) => {
  await r.setup(); r.env.HOME = r.d; r.env.USERPROFILE = r.d; r.env.GIT_CONFIG_NOSYSTEM = '1'; r.env.GIT_CONFIG_GLOBAL = path.join(r.d, 'none'); r.g('config', '--unset', 'user.name'); r.g('config', '--unset', 'user.email');
  const n = 'a-very-long-task-name-with-39-characters'.slice(0, 39), x = await r.run(n, [{ role: 'worker', write: { 'src/a.js': '2' } }, { role: 'auditor', say: 'VERDICT: PASS' }]); A.equal(x.j.verdict, 'pass', x.o); for (const i of [1, 2]) { const a = await r.e('audit', n); A.equal(a.code, 0, a.o); await r.e('wait', /started (\S+):/.exec(a.o)[1], '--max', '60'); } const m = await r.e('merge', n); A.equal(m.code, 0, m.o);
  const v = await r.run('free', { report: 'VERDICT: PASS' }, '--role', 'auditor'); A.equal(v.j.state, 'done', v.j.reason);
  r.w('node_modules/p/i.js', 'x'); const p = await r.run('inst', { write: { 'src/a.js': '3', 'node_modules/evil.js': 'x' } }); A.match(p.j.issues.join(), /installed packages.*were changed/);
});
T('parallel limit; same name twice', async (r) => {
  await r.setup('--parallel', '1'); r.w('.ekip/briefs/p.md', 'FAKE {"sleep":2500,"write":{"src/a.js":"2"}}'); const go = (n) => r.e('run', n, '--brief', '.ekip/briefs/p.md', '--scope', 'src/**'); await go('p1'); A.match((await go('p2')).o, /the limit is 1/); await r.e('wait', 'p1', '--max', '60'); A.match((await go('p1')).o, /exists already/);
});
T('install copies to both skill folders', async (r) => { const c = spawnSync(process.execPath, [cli, 'install', '--project'], { cwd: r.root, env: r.env, encoding: 'utf8' }); A.equal(c.status, 0, c.stderr); for (const d of ['.agents', '.claude']) A.ok(fs.existsSync(path.join(r.root, d, 'skills/ekip/SKILL.md'))); });
describe('with a fake AI tool', { concurrency: 8 }, () => list.forEach(go));
test('real tool output is understood (recorded lines)', async () => {
  const { ADAPTERS: a, classify, provider } = await import('../skills/ekip/scripts/lib/adapters.mjs'), p = (t, l) => l.flatMap((x) => a[t].parse(x));
  A.deepEqual(p('codex', [{ type: 'turn.completed', usage: { input_tokens: 39999, cached_input_tokens: 19896, output_tokens: 137 } }])[0].usage, { new: 20103, cached: 19896, out: 137 }); A.equal(classify(p('codex', [{ type: 'turn.failed', error: { message: "The 'gpt-6-astra' model is not supported when using Codex with a ChatGPT account." } }])[0].fatal), 'model');
  A.ok(p('claude', [{ type: 'user', message: { content: [{ type: 'tool_result', is_error: true, content: 'This command requires approval' }] } }])[0].denied); A.equal(p('claude', [{ type: 'result', is_error: false, result: 'DONE', usage: { input_tokens: 6, cache_creation_input_tokens: 6274, cache_read_input_tokens: 24002, output_tokens: 218 } }])[0].usage.new, 6280);
  A.equal(p('agy', [{ event: 'result', result: { status: 'ERROR', error: 'authentication failed', usage: {} } }])[0].ok, false); const cutOff = p('agy', [{ event: 'result', result: { status: 'SUCCESS', response: '', denied_actions: [{ action: 'command' }], usage: {} } }])[0]; A.equal(cutOff.ok, false); A.equal(classify(cutOff.fatal), 'denied'); A.equal(p('agy', [{ event: 'result', result: { status: 'SUCCESS', response: 'ok', denied_actions: [{}], usage: {} } }])[0].ok, true);
  A.equal(classify('Error: authentication required. Run agy login'), 'auth'); A.equal(classify('RESOURCE_EXHAUSTED'), 'limited'); A.equal(provider('agy', 'claude-opus-5-5-high'), 'anthropic'); A.equal(provider('agy', 'gemini-4-neon-medium'), 'google');
});
test('auditor verdict line', async () => { const { opinion: o } = await import('../skills/ekip/scripts/lib/run.mjs'); for (const [t, w] of [['VERDICT: PASS\nx', 'pass'], ['**VERDICT:** FAIL', 'fail'], ['Sonuç: FAIL. Kod', 'fail'], ['Checks: PASS\nfine', 'none'], ['## VERDICT: **PASS**', 'pass'], ['looks good, tests PASS', 'none'], ['VERDICT: PASS\nVERDICT: FAIL', 'none'], ['', 'none'], ['VERDICT: PASSABLE', 'none'], ['I read it.\nTests: PASS (14)\nBLOCKER a.js:3\na\nb\nc\nd\nVERDICT: FAIL', 'fail'], ['I read it.\nTests: PASS (14)\nBLOCKER a.js:3', 'none'], ['VERDICT: <PASS or FAIL>', 'none'], ['VERDICT: PASS or FAIL', 'none'], ['Tests: PASS\nVERDICT: FAIL', 'fail']]) A.equal(o(t), w, t); });
test('a long prompt goes into a file in the agent folder, without a path to other runs', async () => { const s = fs.readFileSync(path.join(here, '../skills/ekip/scripts/lib/run.mjs'), 'utf8'); A.match(s, /writeText\(path\.join\(dir, TASK\), text\)/); A.doesNotMatch(s, /prompt\.md/); });
test('scope patterns and SKILL.md limits', async () => {
  const { inScope } = await import('../skills/ekip/scripts/lib/util.mjs'); for (const [f, g, w] of [['src/a.js', 'src/*.js', true], ['src/x/a.js', 'src/*.js', false], ['src/x/a.js', 'src/**', true], ['src/a.js', 'src/', true], ['srcx/a.js', 'src/', false], ['a.js', '**/a.js', true], ['x/y/a.js', '**/a.js', true], ['a(1).js', 'a(1).js', true], ['ab.js', 'a?.js', true], ['a.jsx', 'a.js', false]]) A.equal(inScope(f, [g]), w, `${f} ${g}`);
  const s = fs.readFileSync(path.join(here, '../skills/ekip/SKILL.md'), 'utf8'), d = /^description: (.+)$/m.exec(s)[1]; A.ok(d.length <= 1024, String(d.length)); A.ok(s.split('\n').length < 500); A.doesNotMatch(s + fs.readFileSync(cli, 'utf8'), /[A-Z]:\\Users|USERPROFILE|powershell/i);
});
