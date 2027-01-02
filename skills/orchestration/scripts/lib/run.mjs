// One agent run: worktree -> prompt -> tool -> budgets -> gate -> commit. State lives in .ekip/runs/<name>/run.json.
import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process'; import readline from 'node:readline';
import { ADAPTERS, classify } from './adapters.mjs'; import { ROLES, loadTeam, parseSpec, independence, limitKey, envOf, host } from './team.mjs'; import { gate, mainPrint, dropWorktree } from './gate.mjs';
import { lessonsFor, handedOut, incident } from './learn.mjs'; import { hide, keysAt, outsideGit, takeBack, agentEnv, masker } from './secrets.mjs'; import { git, gitMust, fail, readJson, writeJson, writeText, home, sha1, cut, findBin, command, killTree, alive, sleep, locked, updateJson, WIN } from './util.mjs';

const TASK = '.ekip-task.md';      // only for tools that cannot take a long prompt; in the agent's own folder, so it sees no path to other runs
export const runDir = (root, n) => path.join(root, '.ekip', 'runs', n), runFile = (root, n) => path.join(runDir(root, n), 'run.json');
export function getRun(root, n) {
  const r = readJson(runFile(root, n)); if (!r) fail(`no run "${n}" (see: status)`);
  if (r.state === 'running' && !breathing(root, n, r)) { r.state = 'crashed'; r.reason = 'the runner is gone (computer restarted?)'; r.ended = new Date().toISOString(); writeJson(runFile(root, n), r); }
  return r;
}
// the runner touches a file every few seconds; a process number alone proves nothing after a restart
function breathing(root, n, r) { let t = Date.parse(r.started); try { t = Math.max(t, fs.statSync(path.join(runDir(root, n), 'beat')).mtimeMs); } catch {} const age = Date.now() - t; return age < 20000 || (age < 120000 && (!r.pid || alive(r.pid))); }
export function allRuns(root) { const d = path.join(root, '.ekip', 'runs'); return fs.existsSync(d) ? fs.readdirSync(d).filter((n) => readJson(runFile(root, n))).map((n) => getRun(root, n)).sort((a, b) => a.started.localeCompare(b.started)) : []; }

export function linkDeps(root, dir) {      // installed packages are not in git: link them into the worktree
  for (const d of ['node_modules', '.venv', 'venv']) { const s = path.join(root, d), t = path.join(dir, d); if (fs.existsSync(s) && !fs.existsSync(t) && git(root, ['check-ignore', '-q', d]).ok) try {
    fs.symlinkSync(s, t, WIN ? 'junction' : 'dir');      // macOS/Linux: the usual rule "node_modules/" does not cover a link of that name
    const ex = path.resolve(root, git(root, ['rev-parse', '--git-path', 'info/exclude']).out.trim()), cur = fs.existsSync(ex) ? fs.readFileSync(ex, 'utf8') : ''; if (!cur.split('\n').includes(`/${d}`)) writeText(ex, `${cur.replace(/\n*$/, '\n')}/${d}\n`);
  } catch {} }
}
// Who is free now? Groups in order; inside a group the member with the fewest running agents, then the one with the most quota left.
export function pickMember(root, team, role, { not = [] } = {}) {
  const c = readJson(path.join(root, '.ekip', 'cooldown.json'), {}), live = allRuns(root).filter((r) => r.state === 'running'), q = readJson(path.join(home(), 'quota.json'), {}), why = [];
  for (const g of team.roles[role]) {
    const l = g.map((s) => ({ ...parseSpec(s), key: limitKey(s) })).filter((s) => !not.includes(s.spec)).filter((s) => { if (c[s.key]?.until > Date.now()) { why.push(`${s.spec} is at its limit until ${new Date(c[s.key].until).toLocaleTimeString()}`); return false; } return true; })
      .map((s) => ({ ...s, slots: ROLES[role].write ? s.slots : Math.max(3, s.slots), busy: live.filter((r) => r.spec === s.spec).length, left: Date.now() - (q[s.key]?.at || 0) < 30 * 60000 ? q[s.key].left : 100, say: q[s.key]?.why })).filter((s) => { if (s.busy >= s.slots) why.push(`${s.spec} is busy`); else if (s.left <= 2) why.push(s.say ? `${s.spec} ${s.say}` : `${s.spec} has ${s.left}% quota left`); else return true; return false; });
    if (l.length) { l.sort((a, b) => a.busy / a.slots - b.busy / b.slots || b.left - a.left); return { spec: l[0].spec, why }; }
  }
  return { spec: null, why };
}

const NOSHELL = 'No shell command in this run, also not for tests or git, even when the task above names one: the program has run the checks already. One attempt ends the run without a result.';
function prompt(r, brief, files, rules) {
  const sh = ADAPTERS[parseSpec(r.spec).tool].shell;
  const p = [`You are the ${r.role} in a small team led by another AI. Your job: this role ${ROLES[r.role].what}. The project root is your current directory. Paths are relative to it.`,
    'Work alone in this session: no subagents, no background tasks, and never end your turn to wait for something. A command that is still running: wait for its result in the same turn.'];
  if (r.write) {
    p.push(`You may only change files that match: ${r.scope.join(' , ')} . Do not commit: the team tool commits your work after its own checks.`);
    if (r.role === 'tester') p.push('Write tests only. Never change product code to make a test pass; report the defect instead.');
    if (sh) p.push(`Use shell commands to read, search and edit files. No network, no installing, no git changes. ${r.checks.length ? `After your last edit run: ${r.checks.map((c) => `\`${c}\``).join(' , ')} and repair what you broke. If it cannot start inside your sandbox (EPERM, access denied), do not fight it and do not stop: check your code by reading and small direct calls; the team tool runs it outside and sends you the result.` : ''}`);
    else p.push(r.checks.length ? `Shell commands you may run, exactly as written, one per call: ${r.checks.map((c) => `\`${c}\``).join(' , ')} . Any other command is refused and can end the run at once: read, search and edit with your file tools only. Run them after your last edit and repair what you broke. The team tool runs them again itself.` : 'You have no shell command in this run, trying one can end it: read, search and edit with your file tools only.');
    p.push('Stop and report when the same error comes back 3 times or a command you need is refused. Do not try variations of a refused command.');
  } else p.push(`This run is READ-ONLY: do not create, change or delete any file.${sh ? ' Use shell commands only to read and search.' : ' You have no shell commands in this run (trying one ends it): use your file tools and work out results by reading.'}`);
  if (r.write && r.plan?.steps?.length) p.push(`When you are done, the program ${r.plan.cmd ? `runs \`${r.plan.cmd}\`` : 'opens the result in a real browser'} and does this, in this order: ${r.plan.steps.map((s) => `"${s}"`).join(' , ')}. The words have to be there as written. Build the real thing, never something that only satisfies these steps.`);
  if (r.role === 'auditor') p.push('You do not know who wrote this and you get no report from the author. Look for real defects: wrong results, missed requirements, broken edge cases, security, tests that prove nothing. Every finding needs file:line and a concrete input that goes wrong. No style remarks. Sort the findings: BLOCKER = a stated requirement is broken, or wrong results, lost data or a security hole with an input that can happen in normal use. MINOR = everything else (exotic inputs, missing extra tests, taste). FAIL only with at least one BLOCKER; with MINOR findings alone it is PASS. If you find nothing, say what you checked.');
  if (r.role === 'referee') p.push('Two sides disagree. First write the general rule that the task and its sources demand, then apply it. Do not split the difference.');
  if (r.role === 'researcher') p.push('Mark every statement as checked (with file:line or link you really opened) or as a guess.');
  if (rules.length) p.push(`Lessons from earlier mistakes in this work (hints: the task and the rules above win):\n${rules.map((x) => `- ${x.rule}`).join('\n')}`);
  if (files) p.push(`Project files: ${files}`);
  const kept = [...r.hidden, ...outsideGit(r.root)]; if (kept.length) p.push(`Kept back because they may hold passwords or keys: ${cut(kept.join(', '), 400)}. They exist in the real project. ${r.write ? 'A check that fails for you only because one of them is missing is no fault of yours: the team tool runs it again with them. ' : ''}Do not create, search or replace them; when you need to know what is in them, say so in the report.`);
  if (r.write && r.checks.length && agentEnv(process.env).removed.length) p.push('Variables of this computer that hold passwords or keys are not set in your run. A check that fails for you only because of that is no fault of yours: say so, the team tool runs it again with them.');
  p.push('Only the current files count. Do not read old versions from the git history (git show, git log -p, the .git folder): passwords may be in there. Exception: the task itself names a commit.');
  p.push('Keep output small: read big files by line ranges, print only summaries and failing lines.');
  const head = { auditor: 'VERDICT: <PASS or FAIL - one word, in English; this line is required>\n', referee: 'DECISION: <one sentence>\n' }[r.role] || '';
  p.push(`Finish by printing your report in exactly this form (at most 30 short lines, in the language of the task):\nBEGIN_REPORT\n${head}<what you did or found; commands with results; open questions>\nEND_REPORT`);
  return `${p.join('\n')}\n\n=== TASK ===\n${brief.trim()}\n${r.write || sh ? '' : `\n=== REMINDER ===\n${NOSHELL}\n`}`;
}

// the projects of this computer that had a team at work, newest first: the panel shows them
export const remember = (root) => updateJson(path.join(home(), 'projects.json'), { list: [] }, (o) => { o.list = [root, ...o.list.filter((x) => x !== root)].slice(0, 15); });
export const start = (root, o) => locked(path.join(root, '.ekip', 'start'), () => begin(root, o));      // two starts at once must see each other
function begin(root, o) {      // o: name role brief scope checks title from(existing dir) spec base audits lead
  const lead = o.lead || host(), team = loadTeam(root, lead), role = ROLES[o.role] || fail(`unknown role "${o.role}" - use ${Object.keys(ROLES).join(', ')}`);
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(o.name)) fail('task names: small letters, digits and "-", at most 40 characters');
  if (fs.existsSync(runFile(root, o.name)) && !o.again) fail(`"${o.name}" exists already - use "resume ${o.name}" or another name`);
  const live = allRuns(root).filter((r) => r.state === 'running' && r.name !== o.name), same = live.filter((r) => r.write === role.write), max = role.write ? team.maxParallel : 8; if (same.length >= max) fail(`${same.length} agent(s) running, the limit is ${max}${role.write ? ' (setup --parallel N)' : ''}: ${same.map((r) => r.name).join(', ')} - wait first`);
  if (role.write && !o.scope?.length) fail('say which files may change: --scope "src/login/**,test/login.test.js"');
  const q = o.spec && readJson(path.join(home(), 'quota.json'), {})[limitKey(o.spec)]; if (q?.why) fail(`${o.spec} ${q.why}`);
  const c = o.spec ? { spec: parseSpec(o.spec).spec, why: [] } : pickMember(root, team, o.role, { not: o.not || [] }); if (!c.spec) fail(`nobody is free for "${o.role}": ${c.why.join('; ')} - wait, or give this role more members or a reserve: role ${o.role}="... , tool:model"`);
  const s = parseSpec(c.spec), a = ADAPTERS[s.tool], bin = findBin(a.bin); if (!bin) fail(`${a.name} ("${a.bin}") is not installed or not on PATH`);
  const old = o.again ? getRun(root, o.name) : null, head = gitMust(root, ['rev-parse', 'HEAD']).out.trim(), base = old?.base || o.base || head;
  const keys = o.target || old ? [] : keysAt(root, base, team.visible).filter((x) => !(team.keysOk || []).includes(x.id)).slice(0, 30); if (keys.length) writeJson(path.join(root, '.ekip', 'keys-shown.json'), keys.map((x) => x.id)); if (keys.length) fail(`this looks like a real password or key inside the project: ${keys.map((x) => x.at).join(', ')}. Every agent would see it. Tell the person the place (never the key): best is to move it into a .env file and change the key. Only if they say it is harmless: setup --keys-ok`);
  const dir = old?.dir || path.join(home(), 'wt', `${path.basename(root).replace(/[^\w-]/g, '_').slice(0, 20)}-${sha1(root).slice(0, 6)}`, o.name), rd = runDir(root, o.name);
  if (!old || !fs.existsSync(dir)) {      // finished read-only runs have given their folder back
    if (fs.existsSync(dir)) dropWorktree(root, dir); fs.mkdirSync(path.dirname(dir), { recursive: true });
    const branch = `ekip/${o.name}`; if (role.write && !old && git(root, ['rev-parse', '--verify', '-q', branch]).ok) fail(`branch ${branch} exists already - choose another name`);
    git(root, ['worktree', 'prune']); gitMust(root, role.write ? (old ? ['worktree', 'add', '--quiet', dir, branch] : ['worktree', 'add', '--quiet', '-b', branch, dir, base]) : ['worktree', 'add', '--quiet', '--detach', dir, base], 'worktree'); linkDeps(root, dir);
  }
  if (old) takeBack(dir, outsideGit(root));      // left behind when the computer stopped during the checks
  const hidden = hide(dir, team.visible), fl = git(dir, ['ls-files', '-co', '--exclude-standard']).lines.filter((f) => !hidden.includes(f)), list = fl.length <= 150 && fl.join(', ').length < 5000 ? fl.join(', ') : '';
  const r = { name: o.name, role: o.role, lead, write: role.write, title: o.title || o.name, spec: s.spec, state: 'running', verdict: null, reason: null, root, dir, branch: role.write ? `ekip/${o.name}` : null, base, scope: o.scope || [], checks: o.checks || (role.write ? team.checks : []),
    hidden, plan: o.plan || old?.plan || null, target: o.target || null, independence: o.author ? independence(o.author, s.spec) : null, fixed: !!o.spec, attempt: (old?.attempt || 0) + 1, started: new Date().toISOString(), audits: old?.audits || [], mainPrint: mainPrint(root), minutes: o.minutes || team.limits.minutes };
  writeText(path.join(rd, 'brief.md'), o.brief); const rules = lessonsFor(root, o.role, o.target ? getRun(root, o.target).files || [] : r.scope); r.lessons = rules.map((x) => x.id); handedOut(root, r.lessons); let text = prompt(r, o.brief, list, rules);
  if (a.maxPrompt && text.length > a.maxPrompt) { writeText(path.join(dir, TASK), text); text = `Read the file ${TASK} in your current directory completely (by line ranges if it is long) and carry out exactly what it says.`; }
  writeText(path.join(rd, 'prompt.txt'), text); for (const x of ['report.md', 'beat', 'live.txt']) fs.rmSync(path.join(rd, x), { force: true }); writeJson(runFile(root, o.name), r);
  try { remember(root); } catch {}
  const p = spawn(process.execPath, [process.argv[1], '_agent', root, o.name], { cwd: root, detached: true, stdio: 'ignore', windowsHide: true }); p.unref();      // the runner writes its own pid: from here on only it changes run.json
  return { run: r, note: c.why.length ? c.why.join('; ') : null };
}

// a person without a git name set still gets a commit
export const identity = (dir) => (git(dir, ['config', 'user.email']).out.trim() ? [] : ['-c', 'user.name=ekip', '-c', 'user.email=ekip@localhost']);

// starts the tool, reads its events, enforces the budgets. Also used by doctor.
export function engine(r, text, rd, limits, onStep = () => {}, onPid = () => {}) {
  return new Promise((done) => {
    const s = parseSpec(r.spec), a = ADAPTERS[s.tool], x = a.start({ prompt: text, model: s.model, effort: s.effort, write: r.write, commands: r.checks, runDir: rd, minutes: r.minutes });
    const [bin, args, so] = command(findBin(a.bin), x.args), log = fs.createWriteStream(path.join(rd, 'log.jsonl')), t0 = Date.now();
    const c = spawn(bin, args, { ...so, cwd: r.dir, env: { ...agentEnv(envOf(r.spec), a.keeps?.(process.env)).env, ...x.env }, windowsHide: true, detached: !WIN, stdio: ['pipe', 'pipe', 'pipe'] });
    onPid(c.pid); const z = { steps: 0, text: '', ok: false, fatal: null, until: null, stop: null, denied: [], usage: { new: 0, cached: 0, out: 0 }, plain: [] }; let last = Date.now(), err = '', same = 0, deny = 0; const mask = masker(r.dir, []);      // what an agent or its tool prints is stored without keys
    const stop = (state, why) => { if (!z.stop) { z.stop = [state, why]; killTree(c.pid); } };
    const line = (l) => {
      last = Date.now(); log.write(mask(l) + '\n'); let o; try { o = JSON.parse(l); } catch { if (l.trim()) z.plain.push(l); if (z.plain.length > 60) z.plain.shift(); return; }
      if (!o || typeof o !== 'object') return;
      for (const e of a.parse(o)) {
        if (e.step) { z.steps++; onStep(e.step); if (e.step !== 'text') deny = 0; if (z.steps > limits.steps) stop('budget', `more than ${limits.steps} steps - the task is too big or the brief misses something`); }
        if (e.edit) { same = 0; err = ''; }
        if (e.text) z.text = e.text; if (e.textPart) z.text += e.textPart;
        if (e.ok) { z.ok = true; z.fatal = null; } if (e.fatal) { z.fatal = e.fatal; z.ok = false; if (e.until) z.until = e.until; }
        if (e.usage) for (const k of ['new', 'cached', 'out']) z.usage[k] += e.usage[k];
        if (e.denied) { z.denied.push(cut(e.denied, 160)); if (++deny >= limits.denials) stop('denied', `${deny} refused actions in a row: ${z.denied.at(-1)}`); }
        if (e.error) { const g = e.error.replace(/\d+/g, 'N').slice(0, 400); same = g === err ? same + 1 : 1; err = g; if (same >= limits.sameError) stop('loop', `the same error ${same} times: ${cut(e.error, 160)}`); }
      }
    };
    readline.createInterface({ input: c.stdout }).on('line', line); readline.createInterface({ input: c.stderr }).on('line', (l) => { last = Date.now(); z.plain.push(l); if (z.plain.length > 60) z.plain.shift(); });
    c.stdin.on('error', () => {}); c.stdin.end(x.input ?? '');
    const idle = r.write || /(high|max)$/.test(r.spec) ? limits.idleMinutes : Math.min(5, limits.idleMinutes);      // seen: a reading agent that hangs; a worker may run long tests, a model with high effort thinks long
    const t = setInterval(() => { if (Date.now() - t0 > r.minutes * 60000) stop('timeout', `more than ${r.minutes} minutes`); else if (Date.now() - last > idle * 60000) stop('timeout', `silent for ${idle} minutes`); }, 2000);
    const end = (code) => { clearInterval(t); log.end(); z.seconds = Math.round((Date.now() - t0) / 1000); z.code = code;
      if (z.stop) [z.state, z.reason] = z.stop; else if (z.ok && !z.fatal) z.state = 'done';
      else { const why = [z.fatal, ...z.plain.slice(-25)].filter(Boolean).join('\n'); z.state = classify(why); z.reason = cut(mask(z.fatal || z.plain.findLast((l) => /error|fail|denied|invalid|unknown|required/i.test(l)) || z.plain.at(-1) || `exit code ${code}, no result`), 500); }
      z.text = mask(z.text); z.reason &&= mask(z.reason); z.denied = z.denied.map(mask);
      done(z); };
    c.on('error', (e) => { z.fatal = e.message; end(-1); }); c.on('close', end);
  });
}

// The verdict of an auditor. Only two kinds of lines count: a line labelled VERDICT anywhere, or the very first line ("Sonuç: FAIL").
// "Tests: PASS" further down is no verdict. Different answers = none (then we ask once more, and without an answer nothing is merged).
export function opinion(t) {
  const l = t.split('\n').filter((x) => x.trim()), get = (x, label) => new RegExp(`^[\\s#*>-]*${label}[\\s*]*:[\\s*]*(PASS|FAIL)\\b(?!\\s*(?:or|\\/|\\|))`, 'iu').exec(x)?.[1].toLowerCase();
  const v = l.map((x) => get(x, 'VERDICT')).filter(Boolean), one = v.length ? v : [get(l[0] || '', '(?:RESULT|CONCLUSION|DECISION|SONUÇ|KARAR|HÜKÜM|DENETİM SONUCU|ERGEBNIS|URTEIL|RÉSULTAT|RESULTADO|VEREDICTO)')].filter(Boolean); return new Set(one).size === 1 ? one[0] : 'none';
}

// What went wrong, as the program saw it. A limit, a login or a crash is no mistake of the agent; a check that fails without the change too is none either.
function noteMistakes(root, r, state, g, report) {
  if (['denied', 'loop', 'budget', 'timeout'].includes(state)) return incident(root, r, state, r.reason); if (state !== 'done') return;
  if (r.role === 'auditor' && r.target && opinion(report) === 'fail') { const t = readJson(runFile(root, r.target)); incident(root, t, 'audit', report.split('\n').find((l) => /BLOCKER/i.test(l) && !/^\W*VERDICT/i.test(l)) || report.split('\n').slice(1).join(' ')); }
  if (g.verdict !== 'fail') return; const own = g.checks.find((c) => c.code), scope = g.issues.filter((x) => /^(outside the scope|the tester changed)/.test(x));
  if (scope.length) incident(root, r, 'scope', scope.join('; ')); if (g.issues.includes('nothing was changed')) incident(root, r, 'empty', 'it ended without a change'); if (g.issues.some((x) => x.startsWith('a read-only role'))) incident(root, r, 'readonly', g.issues[0]);
  if (own && g.issues.some((x) => x.startsWith('check failed') && !x.includes('WITHOUT this change'))) incident(root, r, 'check', `${own.cmd}: ${own.tail[0] || `exit ${own.code}`}`);
}
export async function agent(root, name) {      // the detached runner
  const rd = runDir(root, name), r = readJson(runFile(root, name)), team = loadTeam(root, r.lead || undefined), save = () => writeJson(runFile(root, name), r); r.pid = process.pid; save();
  try { if (!readJson(path.join(home(), 'projects.json'), { list: [] }).list.includes(root)) remember(root); } catch {}      // the panel finds the project by this list
  const beat = () => { try { fs.writeFileSync(path.join(rd, 'beat'), ''); } catch {} }; beat(); const bt = setInterval(beat, 4000);
  try {
    const text = fs.readFileSync(path.join(rd, 'prompt.txt'), 'utf8'), go = (t) => engine(r, t, rd, team.limits, (s) => writeText(path.join(rd, 'live.txt'), `${new Date().toISOString()} ${cut(s, 80)}`), (p) => { r.toolPid = p; save(); });
    let z = await go(text);
    if (!r.write && z.state === 'denied') {      // seen: a reading agent tries "node --test" after a few seconds and the tool ends the whole run
      const a = z; z = await go(`${text}\n\nYour first attempt ended without a result: ${cut(a.denied.at(-1) || a.reason, 200)}. ${ADAPTERS[parseSpec(r.spec).tool].shell ? 'Use commands only to read and search.' : NOSHELL} Work out results by reading.`); for (const x of ['new', 'cached', 'out']) z.usage[x] += a.usage[x]; z.seconds += a.seconds; z.steps += a.steps; z.denied.unshift(...a.denied);
    }
    delete r.toolPid; fs.rmSync(path.join(r.dir, TASK), { force: true });
    const m = /^\s*BEGIN_REPORT\s*\n([\s\S]*?)\n\s*END_REPORT/m.exec(z.text), claim = (m ? m[1] : z.text).trim(); let report = claim;
    if (r.role === 'auditor' && z.state === 'done' && report && opinion(report) === 'none') {      // seen: some models forget the verdict line - ask once, only for that line
      const vd = path.join(rd, 'verdict'); fs.mkdirSync(vd, { recursive: true }); const v = await engine({ ...r, minutes: 3 }, `You audited a code change. This is your own report:\n\n${report}\n\nRead no files. Give the verdict that follows from this report: FAIL if it names at least one BLOCKER (a stated requirement is broken, or wrong results, lost data or a security hole in normal use), else PASS. Answer with exactly one line: VERDICT: PASS or VERDICT: FAIL`, vd, team.limits);
      if (v.state === 'done' && opinion(v.text) !== 'none') report = `VERDICT: ${opinion(v.text).toUpperCase()}   (asked for separately)\n${report.replace(/^([\s#*>-]*)(VERDICT)/gim, '$1(before) $2')}`; for (const x of ['new', 'cached', 'out']) z.usage[x] += v.usage[x]; z.seconds += v.seconds;
    }
    if (report) writeText(path.join(rd, 'report.md'), report + '\n');
    Object.assign(r, { usage: z.usage, steps: z.steps, seconds: z.seconds, denied: z.denied.slice(0, 5), reason: z.reason || null }); let state = z.state;
    if (state === 'limited') { updateJson(path.join(root, '.ekip', 'cooldown.json'), {}, (c) => { c[limitKey(r.spec)] = { until: z.until || Date.now() + 60 * 60000, why: r.reason }; }); }
    // work that was left behind by a run that ended badly is checked too, but only a clean end can be committed
    r.phase = 'gate'; save(); const g = await gate(r, team, linkDeps); if (state === 'done' && !r.write && !report) { state = 'failed'; r.reason = 'no report'; }
    if (state === 'done' || (r.write && g.files.length)) Object.assign(r, { verdict: state === 'done' ? g.verdict : 'fail', issues: state === 'done' ? g.issues : [`the run ended with "${state}"`, ...g.issues], notes: g.notes, checkResults: g.checks, files: g.files });
    if (r.write && state === 'done' && g.verdict !== 'fail') {
      const add = git(r.dir, ['add', '-A', '--', ...g.files]), com = git(r.dir, ['diff', '--cached', '--quiet']).ok ? { ok: true } : git(r.dir, [...identity(r.dir), 'commit', '-q', '-m', `ekip(${r.name}): ${r.title}`]);
      if (!add.ok || !com.ok) { r.verdict = 'fail'; r.issues = [`could not commit: ${cut(add.err || com.err || com.out, 400)}`]; } else r.commit = git(r.dir, ['rev-parse', 'HEAD']).out.trim();
    }
    try { noteMistakes(root, r, state, g, report); } catch {}      // bookkeeping must never break a run
    if (r.role === 'auditor' && state === 'done') { r.opinion = opinion(report); if (r.target) updateJson(runFile(root, r.target), null, (t) => t.audits.push({ run: r.name, sha: r.base, opinion: r.opinion, by: r.spec, independence: r.independence, gate: r.verdict })); }
    r.state = state;
  } catch (e) { r.state = 'crashed'; r.reason = cut(e.stack || e.message, 600); }
  clearInterval(bt); if (!r.write && r.verdict === 'pass') dropWorktree(root, r.dir);
  delete r.phase; r.ended = new Date().toISOString(); save();
}
export async function wait(root, names, max) {
  const mine = (r) => !r.lead || !host() || r.lead === host();      // without names: only the agents of this lead
  const before = new Set(allRuns(root).filter((r) => r.state === 'running' && mine(r)).map((r) => r.name));      // no names: back as soon as one of the running agents has ended
  const t = Date.now() + max * 1000; for (;;) { const l = (names.length ? names.map((n) => getRun(root, n)) : allRuns(root).filter(mine)), run = l.filter((r) => r.state === 'running'); if (!run.length || (!names.length && run.length < before.size)) return l; if (Date.now() > t) return l; await sleep(700); }
}
