#!/usr/bin/env node
// ekip: one lead AI, several worker AIs, checked by evidence. See SKILL.md. Node >= 20, no packages.
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { fileURLToPath } from 'node:url';
import { git, gitMust, fail, UserError, readJson, writeJson, writeText, cut, findBin, tempDir, killTree, updateJson, inScope, home, sha1, sandboxed, WIN } from './lib/util.mjs';
import { ADAPTERS } from './lib/adapters.mjs'; import { ROLES, LIMITS, detect, suggest, host, loadTeam, saveTeam, teamFile, parseSpec, parseRole, roleText, slotsOf, independence, nice, envOf, accounts, saveAccounts, mask, otherTeams, defaultFile, defaultTeam, findTeam, keysOkOf } from './lib/team.mjs'; import * as L from './lib/learn.mjs'; import * as S from './lib/secrets.mjs';
import { start, pickMember, agent, wait, getRun, allRuns, runDir, runFile, engine, linkDeps, identity } from './lib/run.mjs'; import { shell, atCommit, dropWorktree, excerpt } from './lib/gate.mjs';

const HELP = `ekip <command>
  start [--yes] [--check "npm test"]       the easy way: proposes a team for this folder; after the person's yes "start --yes" sets everything up
  detect [--json]                          which AI tools are installed here, and a suggestion for the roles
  setup [--main tool] [--lead tool] [--worker members] [--tester ..] [--auditor ..] [--referee ..] [--architect ..] [--researcher ..]
        [--check "npm test"]... [--no-check] [--parallel N] [--default] [--share] [--like tool] [--all-tools] [--visible "test/certs/**"] [--keys-ok]
        the team belongs to the tool you talk to: Claude Code can have another team than Antigravity. --like claude: copy the team of that tool; --all-tools: one team for all of them
        --default: also use this team in every new project of this computer; --share: the person agreed that the project files go to these tools
        files that may hold secrets (.env, *.pem ...) never reach an agent; --visible: these may (harmless test files); --keys-ok: the person says the key-like text found in the files is harmless
        member  = tool@account:model:effort*2      only the tool is needed; *2 = two agents of it at the same time
        members = a + b + c , d                    a, b, c side by side (auditors: each one checks); d = reserve when they are at their limit
  role <role>="<members>"                  change one role          team            show the team
  account [add <name> --tool agy [--home dir] | login <name> | confirm <name> | remove <name>]      a second login of the same tool; without words: list
  doctor [spec]...                         one tiny real task per team member (uses a little quota)
  run <task> [--role worker] --brief file.md --scope "src/x/**,test/x.test.js" [--check cmd]... [--title text] [--minutes N] [--use spec]
  go <task> [--max 540]                    all steps that need no decision: wait, audit, reserve instead of a member at its limit; then the result. "run ... --go" and "resume ... --go" do it at once
  wait [task]... [--max 240]               returns when an agent ends or after --max seconds (then call it again)
  status | show <task> [--diff]            overview | result, gate, report
  resume <task> [--note "what to fix"] [--use spec] [--scope "..."]      --scope: a new list of files, when the old one was wrong
  audit <task> [--use spec]                blind check of the finished commit in a clean folder
  merge <task> [--no-audit "why"] [--accept "why"]                    only after the person said yes
  lessons | forget <id>                    what was learned from mistakes | delete a lesson
  learn <task> --rule "when ... do ..." [--for worker,tester] [--files "src/api/**"] [--everywhere]      or: learn <task> --none
  learn --said --rule "..." [--for lead]   a correction that came from the person
  stop <task> | clean <task>               end an agent | delete its folder and branch
  install [--project]                      copy this skill to where Claude Code, Codex, Antigravity and Gemini look for skills`;
const [cmd, ...rest] = process.argv.slice(2), LISTS = new Set(['check', 'scope', 'visible']), FLAGS = new Set(['yes', 'keys-ok', 'json', 'diff', 'no-check', 'project', 'no-window', 'default', 'share', 'all-tools', 'go', 'none', 'said', 'everywhere']);
const opt = {}, pos = []; for (let i = 0; i < rest.length; i++) { const m = /^--([a-z-]+)(?:=([\s\S]*))?$/.exec(rest[i]); if (!m) { pos.push(rest[i]); continue; } const v = FLAGS.has(m[1]) ? true : m[2] ?? rest[++i]; if (v === undefined) { console.error(`--${m[1]} needs a value`); process.exit(2); } if (LISTS.has(m[1])) (opt[m[1]] ||= []).push(v); else opt[m[1]] = v; }
const say = (...l) => console.log(l.filter((x) => x !== null && x !== undefined && x !== false && x !== 0).join('\n')), list = (s) => String(s).split(',').map((x) => x.trim()).filter(Boolean);

function project(look) {      // look: only check, write nothing
  if (!findBin('git')) fail('git is not installed: https://git-scm.com/downloads');
  const t = git(process.cwd(), ['rev-parse', '--show-toplevel']); if (!t.ok) fail('this folder is not a git project yet. Fix: run "start" and after the person\'s yes "start --yes" (it makes one, and keeps files with passwords out of it)');
  const root = path.resolve(t.out.trim()); if (!git(root, ['rev-parse', '--verify', '-q', 'HEAD']).ok) fail('the project has no commit yet. Fix: run "start" and after the person\'s yes "start --yes" (it makes one, and keeps files with passwords out of it)');
  if (git(root, ['ls-files', '--', '.ekip']).lines.length) fail('.ekip is part of this repository. Its check commands could come from a stranger: remove it from git first (git rm -r --cached .ekip)');
  const ex = path.resolve(root, git(root, ['rev-parse', '--git-path', 'info/exclude']).out.trim()), cur = fs.existsSync(ex) ? fs.readFileSync(ex, 'utf8') : ''; if (!look && !/^\.ekip-task\.md$/m.test(cur)) writeText(ex, `${cur.replace(/\n*$/, '\n')}.ekip/\n.ekip-task.md\n`);
  return root;
}
const RANK = { provider: 3, model: 2, session: 1 };
function who(t) {
  const n = t.roles.worker[0], a = t.roles.auditor[0], weak = [...new Set(n.map((w) => a.map((x) => independence(w, x)).sort((p, q) => RANK[q] - RANK[p])[0]))].sort((p, q) => RANK[p] - RANK[q])[0];
  return [`lead       ${t.lead || '?'} (the AI tool you talk to)${t.shared ? ' - this team is shared by all tools' : ''}`, ...Object.keys(ROLES).map((r) => `${r.padEnd(10)} ${roleText(t.roles[r])}`), `checks     ${t.checks.join(' | ') || 'NONE - finished work stays "unverified"'}`, `at once    ${t.maxParallel} working agent(s)${a.length > 1 ? `, every task is checked by ${a.length} auditors and all must pass` : ''}`,
    `auditor vs worker: ${{ provider: 'different company - strongest check', model: 'same company, different model - good check', session: 'SAME model - weak check: only a fresh, blind session. The person should look at the result too' }[weak]}`].join('\n');
}
// null = this account may be used; else the reason why not. After "account login" a new person counts only once somebody has confirmed it.
function whose(a, l, n) { if (!a || !l.who) return null; if (a.who && a.who !== sha1(l.who)) return a.pending ? `is signed in as ${mask(l.who)} now; if that is right: account confirm ${n}` : `is signed in as another person now (${mask(l.who)}): account login ${n}`; return null; }
// Free look at every login of the team, at most every 15 minutes: how much quota is left, and is it still the same person?
// (seen: another program had changed the login in an account folder, and the work ran on somebody else's quota)
async function quota(team) {
  const f = path.join(home(), 'quota.json'), old = readJson(f, {}), acc = accounts(), seen = new Map(); for (const s of Object.values(team.roles).flat(2)) { const p = parseSpec(s); if (ADAPTERS[p.tool].quota || p.account) seen.set(`${p.tool}${p.account ? `@${p.account}` : ''}`, p); }
  await Promise.all([...seen].map(async ([at, p]) => {      // who is signed in: every time; how much is left: when the last look is older
    const fresh = Object.entries(old).some(([x, v]) => x.startsWith(`${at}/`) && !v.why && Date.now() - v.at < 15 * 60000), a = ADAPTERS[p.tool], bin = findBin(a.bin), env = envOf(p.spec); if (!bin || (fresh && !p.account)) return;
    const [q, l] = await Promise.all([a.quota && !fresh ? a.quota(bin, env).catch(() => null) : null, p.account ? a.login(bin, env).catch(() => ({})) : {}]), other = whose(acc[p.account], l, p.account); if (l.who && !other && !acc[p.account].who) saveAccounts((o) => { o[p.account].who = sha1(l.who); });
    updateJson(f, {}, (o) => { for (const m of ['google', 'anthropic', 'openai']) { const x = `${at}/${m}`, left = other ? 0 : q?.[m]; if (left !== undefined) o[x] = { left, at: Date.now(), ...(other ? { why: other } : {}) }; else if (!other && l.who && o[x]?.why) delete o[x]; } });
  }));
}
// Somebody who cannot work at all (not signed in, model gone, tool broken) is passed over like somebody at a limit.
const CANNOT = { limited: 'is at its limit', auth: 'is not signed in', model: 'may not use this model', failed: 'did not start' };
// Whoever works for this project gets its files. The lead's company has them already; every other one needs the person's yes, per project.
const COMPANY = { claude: 'Anthropic (Claude Code)', codex: 'OpenAI (Codex)', agy: 'Google (Antigravity)', gemini: 'Google (Gemini)' };
const askShare = (t, specs) => [...new Set(specs.map((s) => parseSpec(s).tool))].filter((x) => x !== t.lead && !(t.share || []).includes(x));
function mustShare(t, specs) { const l = askShare(t, specs); if (l.length) fail(`the person has not agreed yet that files of this project go to ${l.map((x) => COMPANY[x]).join(' and ')}. Ask them in plain words; after their yes: setup --share`); }
const teamOf = (root, r) => loadTeam(root, r.lead || undefined);      // a task keeps the team of the tool that started it, also when another lead goes on with it
// What the auditors said about exactly this commit. A FAIL stays a FAIL: asking again cannot wash it away, only a repair (a new commit) or --accept.
function audits(root, r) {
  const here = (r.audits || []).filter((a) => a.sha === r.commit), said = here.filter((a) => a.opinion !== 'none'), l = [...new Map(said.map((a) => [a.by, a])).values()], bad = said.filter((a) => a.opinion === 'fail' || a.gate === 'fail');
  const run = allRuns(root).filter((x) => x.target === r.name && x.state === 'running'), need = Math.max(r.auditNeed || 1, teamOf(root, r).roles.auditor[0].length); return { l, bad, none: here.filter((a) => a.opinion === 'none'), run, need, ok: l.length >= need && !bad.length };
}
const k = (n) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n)), lineOf = (r) => `${r.name.padEnd(22)} ${r.role.padEnd(10)} ${(r.state === 'running' ? `running${r.phase ? ' (checking)' : ''}` : r.state).padEnd(11)} ${(r.merged ? 'merged' : r.verdict || '-').padEnd(11)} ${r.spec}${r.usage ? `  ${r.seconds}s  tokens new ${k(r.usage.new)} / cached ${k(r.usage.cached)} / out ${k(r.usage.out)}` : ''}`;

// the usual test command of the project, only as a suggestion for the person
function checkIdea(d = process.cwd()) {
  const has = (f) => fs.existsSync(path.join(d, f)); try { const s = JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')).scripts?.test; if (s && !/no test specified/.test(s)) return has('pnpm-lock.yaml') ? 'pnpm test' : has('yarn.lock') ? 'yarn test' : 'npm test'; } catch {}
  return has('Cargo.toml') ? 'cargo test' : has('go.mod') ? 'go test ./...' : has('pytest.ini') || has('conftest.py') || (has('pyproject.toml') && has('tests')) ? 'python -m pytest -q' : has('pubspec.yaml') ? 'flutter test' : has('Makefile') && /^test:/m.test(fs.readFileSync(path.join(d, 'Makefile'), 'utf8')) ? 'make test' : null;
}
function next(r) {
  if (r.state === 'running') return `next: wait ${r.name}`; if (r.merged) return null; const n = r.name;
  if (r.state !== 'done' && r.role === 'auditor' && r.target) return r.state === 'auth' ? `next: the person logs in to ${r.spec.split(':')[0]} again, then go ${r.target}   (or another auditor: go ${r.target} --use tool:model)` : r.state === 'model' ? `next: ${r.spec} cannot be used: role auditor=...  then go ${r.target}` : `next: go ${r.target}  (another auditor takes over)`;
  if (r.state !== 'done') return { limited: `next: resume ${n}  (takes the second choice of the role, or wait)`, auth: `next: the person logs in to ${r.spec.split(':')[0]} again, then resume ${n}`, model: `next: choose another model: role ${r.role}=...  then resume ${n}` }[r.state] || `next: read the reason, repair the brief, then resume ${n} --note "..."`;
  const tg = r.target && readJson(runFile(r.root, r.target)); if (!r.write) return !tg || tg.merged ? null : r.opinion === 'pass' && r.verdict !== 'fail' ? next(tg) : r.opinion === 'none' ? `next: no clear verdict - read the report, then audit ${r.target} again` : `next: check every finding yourself. Real defect: resume ${r.target} --note "..."  All wrong or only taste: ask the person, then merge ${r.target} --accept "why"`;
  if (r.verdict === 'fail') return `next: resume ${n} --note "..."`; const a = audits(r.root, r);
  if (a.run.length) return `next: wait ${a.run.map((x) => x.name).join(' ')}`; if (a.bad.length) return `next: check the findings (show ${a.bad.map((x) => x.run).join(', show ')}). Real: resume ${n} --note "..."  All wrong or only taste: ask the person, then merge ${n} --accept "why"`; if (a.ok) return `next: tell the person the result, ask, then merge ${n}${r.verdict === 'unverified' ? ' --accept "why"' : ''}`;
  return a.l.length ? `next: ${a.l.length} of ${a.need} audits are done - audit ${n} again for the missing one` : `next: go ${n}   (or: show ${n} --diff, then audit ${n})`;
}
function show(r, root, more) {
  const f = path.join(runDir(root, r.name), 'report.md');
  say(lineOf(r), r.reason && `reason: ${r.reason}`, r.files?.length && `changed: ${r.files.join(', ')}`, r.commit && `commit: ${r.commit.slice(0, 10)} on ${r.branch}`, ...(r.issues || []).map((x) => `ISSUE ${x}`), ...(r.checkResults || []).flatMap((c) => [`check "${c.cmd}": ${c.code === 0 ? 'ok' : `exit ${c.code}`}`, ...c.tail.map((l) => `    ${l}`)]), ...(r.notes || []).map((x) => `NOTE ${x}`), ...(r.denied || []).map((x) => `refused: ${x}`),
    ...(r.audits || []).map((a) => `audit ${a.run}: ${a.opinion.toUpperCase()} by ${a.by} (independence: ${a.independence})${a.sha === r.commit ? '' : ' - OLD, the work changed since'}`), fs.existsSync(f) && `--- report of the agent (a claim, not proof)\n${fs.readFileSync(f, 'utf8').trim().split('\n').slice(0, 60).join('\n')}`,
    opt.diff && r.write && `--- diff\n${git(r.dir, ['diff', r.base]).out.slice(0, 60000)}`, !more && next(r));
}
async function again(root, r, not) {
  const team = teamOf(root, r); mustShare(team, opt.use ? [opt.use] : team.roles[r.role].flat()); if (r.state === 'running') fail('it is still running'); if (r.merged) fail('it is merged already'); if (r.role === 'auditor' && r.target) fail(`start a new audit instead: audit ${r.target}`); if (opt.scope && !r.write) fail(`${r.role} changes no files, it has no --scope`);
  const b = fs.readFileSync(path.join(runDir(root, r.name), 'brief.md'), 'utf8').split('\n## CONTINUE')[0].trimEnd(), more = ['', '## CONTINUE', `An earlier attempt ended: ${r.state}${r.reason ? ` (${cut(r.reason, 300)})` : ''}. Its changes are still in your folder: look at them first, keep what is right.`, ...(r.issues || []).map((x) => `- Fix: ${x}`), ...(r.checkResults || []).filter((c) => c.code).flatMap((c) => c.tail.slice(0, 20).map((l) => `    ${l}`)), opt.note && `- From the lead: ${opt.note}`].filter(Boolean);
  const x = start(root, { lead: r.lead, again: true, name: r.name, role: r.role, brief: `${b}\n${more.join('\n')}\n`, scope: r.write && opt.scope ? opt.scope.flatMap(list) : r.scope, checks: r.checks, title: r.title, minutes: r.minutes, spec: opt.use, not }); say(`started ${r.name} again (attempt ${x.run.attempt}): ${x.run.spec}`, !opt.go && `next: go ${r.name}`);
}
async function audit(root, r, since) {      // since: a member that failed on this commit after that moment is not asked again (inside "go")
  const team = teamOf(root, r); if (!r.commit || !['pass', 'unverified'].includes(r.verdict)) fail(`only finished work can be audited (${r.name}: ${r.state}, ${r.verdict || 'no verdict'})`);
  const brief = fs.readFileSync(path.join(runDir(root, r.name), 'brief.md'), 'utf8').split('\n## CONTINUE')[0], d = git(r.dir, ['diff', r.base, r.commit]).out;
  const text = `A change was made for the task below. The finished files are in your current directory. Check whether the change really does what the task demands and breaks nothing. ${r.checkResults?.length ? `These checks ran on exactly this state and passed: ${r.checkResults.map((c) => c.cmd).join(' , ')}. They prove only what they test.` : 'No check ran on it.'}\n\n## The task that was given\n${brief.trim()}\n\n## The change\n${d.length > 60000 ? `${d.slice(0, 60000)}\n[cut: ${d.length} characters in total; read the files ${r.files.join(', ')}]` : d}`;
  // the whole first group checks; a missing one is replaced from the reserve; an auditor of another kind is preferred to the author's own model
  const st = audits(root, r), need = st.need, done = st.l.map((a) => a.by), pick = []; mustShare(team, opt.use ? [opt.use] : team.roles.auditor.flat()); if (st.run.length) fail(`an audit is running already: wait ${st.run.map((x) => x.name).join(' ')}`);
  if (st.bad.length) fail(`${st.bad.map((x) => x.by).join(' and ')} found a defect in this commit (show ${st.bad[0].run}); another audit cannot change that. Real: resume ${r.name} --note "..."  Wrong: ask the person, then merge ${r.name} --accept "why"`); await quota(team);
  if (opt.use) pick.push(parseSpec(opt.use).spec); else {
    const everyone = team.roles.auditor.flat().map((s) => parseSpec(s).spec), again = done.length >= need, broken = since ? lostAudits(root, r).filter((x) => x.state !== 'limited' && x.ended >= since).map((x) => x.spec) : [];      // all have passed it already: one more round on wish
    while (pick.length < (again ? need : need - done.length)) { let p = pickMember(root, team, 'auditor', { not: [...pick, ...broken, ...(again ? [] : done)] }).spec; if (!p) break; if (independence(r.spec, p) === 'session') p = everyone.find((s) => !pick.includes(s) && !done.includes(s) && !broken.includes(s) && independence(r.spec, s) !== 'session' && pickMember(root, { roles: { auditor: [[s]] } }, 'auditor').spec) || p; pick.push(p); }
    if (!pick.length) fail(`no auditor is free: ${[...pickMember(root, team, 'auditor').why, ...broken.map((s) => `${s} just failed`)].join('; ')} - wait, or audit ${r.name} --use tool:model`);
  }
  updateJson(runFile(root, r.name), null, (x) => { x.auditNeed = need; }); const names = [], out = [];
  for (const spec of pick) {
    let i = 1; const nm = () => `${r.name.slice(0, 32).replace(/-+$/, '')}-audit${i}`; while (fs.existsSync(runFile(root, nm()))) i++;
    const x = start(root, { name: nm(), role: 'auditor', brief: text, base: r.commit, target: r.name, lead: r.lead, spec, title: `audit of ${r.name}`, author: r.spec }); names.push(nm()); out.push(`started ${nm()}: ${spec} (independence: ${x.run.independence})`, x.run.independence === 'session' && 'NOTE same model as the author: it can miss the same mistake. Ask the person to look at the result too.');
  }
  say(...out, pick.length < need - (done.length < need ? done.length : 0) && `NOTE only ${pick.length} of ${need} auditors are free now`, !opt.go && `next: go ${r.name}`); return names;
}
const lostAudits = (root, r) => allRuns(root).filter((x) => x.target === r.name && x.base === r.commit && x.state !== 'running' && (x.state !== 'done' || x.opinion === 'none'));
// One command for everything between two decisions of the lead: every extra command makes the lead read its whole context again.
async function go(root, n, used) {      // used: --use named the member for the step before; here it would name the auditor
  if (used) delete opt.use; opt.go = true; const since = new Date().toISOString(), end = Date.now() + Number(opt.max || 540) * 1000, left = () => Math.max(1, (end - Date.now()) / 1000); let retries = 5, rounds = 3; const tried = [];      // how often it goes on alone
  for (;;) {
    let r = getRun(root, n); const busy = [r, ...allRuns(root).filter((x) => x.target === n)].filter((x) => x.state === 'running').map((x) => x.name);
    if (busy.length) { await wait(root, busy, left()); if (allRuns(root).some((x) => busy.includes(x.name) && x.state === 'running')) return say(`still running: ${busy.join(', ')}`, `next: go ${n}`); continue; }
    if (CANNOT[r.state] && (r.state !== 'failed' || !r.files?.length) && retries-- > 0 && !r.fixed) { tried.push(r.spec); say(`NOTE ${r.spec} ${CANNOT[r.state]}${r.state === 'limited' ? '' : ` (${cut(r.reason, 160)})`}: the next member goes on`); const auditor = opt.use; delete opt.use; try { await again(root, r, tried); continue; } catch (e) { if (!(e instanceof UserError)) throw e; say(`NOTE ${e.message}`); } finally { if (auditor) opt.use = auditor; } }      // fixed: a member named with --use is not replaced
    const a = r.write && r.commit && r.state === 'done' && r.verdict !== 'fail' && !r.merged && audits(root, r);
    if (a && !a.bad.length && !a.ok && rounds-- > 0) { try { await audit(root, r, since); delete opt.use; continue; } catch (e) { if (!(e instanceof UserError)) throw e; say(`NOTE ${e.message}`); } }
    r = getRun(root, n); const d = r.write && fs.existsSync(r.dir) ? git(r.dir, ['diff', r.base]).out : ''; opt.diff = d.split('\n').length <= 160; show(r, root, true); if (d && !opt.diff) say(`--- diff: ${d.split('\n').length} lines, read it with: show ${n} --diff\n${git(r.dir, ['diff', '--stat', r.base]).out.trimEnd()}`);
    for (const x of (r.audits || []).filter((y) => y.sha === r.commit)) { const f = path.join(runDir(root, x.run), 'report.md'); say(`--- ${x.run} (${x.by}), findings are claims: check them yourself\n${fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').slice(0, 40).join('\n') : ''}`); }
    const lost = lostAudits(root, r); say(...lost.map((x) => `NOTE ${x.name} (${x.spec}) ended without a verdict: ${x.state === 'done' ? 'its report has no clear PASS or FAIL' : x.state}${x.reason ? `, ${cut(x.reason, 200)}` : ''}`), lost.length && !r.merged && !audits(root, r).ok && !audits(root, r).bad.length && 'NOTE the audit of this work is still MISSING. Tell the person; another auditor: go ' + n + ' --use tool:model');
    return say(proven(r) && learnHint(root, n), next(r));
  }
}
// a lesson is only worth something when the repair is proven: finished, checked, and no open FAIL
function proven(r) {
  if (!r || r.merged) return !!r; if (r.state !== 'done' || r.verdict !== 'pass') return false; if (!r.write) return true; const a = audits(r.root, r);
  return !a.run.length && !a.bad.length && (a.ok || !L.mistakes(r.root, r.name).some((x) => x.kind === 'audit'));      // what an auditor found is only repaired when the auditors say so
}
function learnHint(root, n) { const l = L.mistakes(root, n); return l.length ? `LEARN ${n} is repaired now, but on the way: ${l.map((x) => `${x.kind} (${x.detail})`).join(' | ')}\n      Can the same cause come back in other tasks? learn ${n} --rule "when ... do ..." --for <role> [--files "src/x/**"]   Otherwise: learn ${n} --none` : null; }

const loginLine = (l) => `        ${(l.account ? `@${l.account}` : 'normal login').padEnd(14)} ${l.state.padEnd(8)}${l.who ? ` ${mask(l.who)}` : ''}${l.free ? '  FREE plan (small quota)' : ''}${l.quota ? `  quota left: ${Object.entries(l.quota).filter(([m]) => m !== 'openai').map(([m, n]) => `${m === 'google' ? 'Gemini' : 'Claude'} models ${n}%`).join(', ')}` : ''}${l.sameAs ? `  SAME PERSON as ${l.sameAs}: one quota, count it once` : ''}`;
// A new folder below somebody else's repository (nothing of it is tracked there) is a project of its own, not a part of that one.
// The easy way in: one look, one question to the person, one yes. What they saw is stored, so that "--yes" sets up exactly that.
async function propose() {
  if (!findBin('git')) fail('git is not installed: https://git-scm.com/downloads'); const cwd = process.cwd(), top = git(cwd, ['rev-parse', '--show-toplevel']), up = top.ok && path.resolve(top.out.trim());
  const mineUp = up && (S.isTop(cwd) || (!S.noProject(up) && git(cwd, ['ls-files', '--', '.']).lines.length > 0)), dir = mineUp ? up : cwd, has = mineUp && git(dir, ['rev-parse', '--verify', '-q', 'HEAD']).ok;
  if (S.noProject(dir)) fail(`${dir} is no project folder: a team would get everything in it. Ask the person which folder holds the project (or make a new empty one), and open your tool there`); if (has) project(true);
  const lead = host(), mine = has && findTeam(dir, lead); if (mine && !askShare(mine, Object.values(mine.roles).flat(2)).length) return { ready: mine, dir };
  const other = has ? otherTeams(dir, lead) : [], from = mine || (other.length && readJson(teamFile(dir, other[0]))) || defaultTeam(lead), roles = from?.roles || suggest(await detect(), null, lead); if (!roles) fail('no usable AI tool found: install and sign in to Claude Code, Codex CLI, Antigravity CLI or Gemini CLI');
  const files = has ? git(dir, ['ls-files']).lines : S.walk(dir), visible = [mine, ...other.map((x) => readJson(teamFile(dir, x)))].flatMap((x) => x?.visible || []), idea = checkIdea(dir);
  return { dir, whole: !!mineUp && !S.isTop(cwd), lead, roles, maxParallel: from?.maxParallel || Math.min(8, slotsOf(roles.worker[0])), limits: from?.limits || {}, like: !mine && other[0], checks: opt.check || from?.checks || (idea ? [idea] : []), visible, secrets: S.secretsIn(files, visible), past: has ? S.inHistory(dir, visible) : [], keys: (has ? S.keysAt(dir, 'HEAD', visible) : S.keysInFiles(dir, files)).slice(0, 10), newGit: !has, at: Date.now() };
}
const names = (g) => [...new Map(g.map((s) => [nice(s), g.filter((x) => nice(x) === nice(s)).reduce((n, x) => n + parseSpec(x).slots, 0)]))].map(([n, c]) => (c > 1 ? `${c} x ${n}` : n)).join(' and ');
const C = {
  async start() {
    const f = path.join(home(), 'start.json'), cwd = process.cwd(); if (!opt.yes) {
      const p = await propose(); if (p.ready) { updateJson(f, {}, (o) => { delete o[cwd]; }); await quota(p.ready); return say('the team of this project is ready:', who(p.ready), 'next: write a brief (references/brief.md), then run <task> --brief ... --scope ... --go   (no question about the team is needed; open work: status)'); }
      const r = p.roles, to = askShare({ lead: p.lead, share: [] }, Object.values(r).flat(2)), ind = independence(r.worker[0][0], r.auditor[0][0]); updateJson(f, {}, (o) => { for (const [d, x] of Object.entries(o)) if (Date.now() - x.at > 86400000) delete o[d]; o[cwd] = p; });
      return say('TELL THE PERSON, in their language, in at most 6 short lines, and nothing else from here:', `  does the work:  ${names(r.worker[0])}${r.worker[1] ? `   (stand-in: ${names(r.worker[1])})` : ''}`, `  checks it:      ${names(r.auditor[0])}${{ provider: ' - from another company, does not know who did the work', model: ' - another model, does not know who did the work', session: ' - the SAME model in a fresh session: a weaker check, the person should look too' }[ind]}`,
        `  who gets the files of this project:  ${to.length ? to.map((x) => COMPANY[x]).join(', ') : `only ${COMPANY[p.lead] || 'the tool they use already'}`}`, p.secrets.length && `  kept back from everybody, because they may hold passwords:  ${p.secrets.slice(0, 6).join(', ')}${p.secrets.length > 6 ? ` and ${p.secrets.length - 6} more` : ''}`, p.past?.length && `  WARNING in the git history, where an agent could still read them (it is told not to):  ${p.past.slice(0, 6).join(', ')}${p.past.length > 6 ? ` and ${p.past.length - 6} more` : ''}   (advice: change the passwords in them)`, !p.past && '  (the git history is too long to look through for password files)', p.keys.length && `  WARNING this looks like a real password or key, and the agents would see it:  ${p.keys.map((x) => x.at).join(', ')}${p.keys.length === 10 ? ' and perhaps more' : ''}   (no agent starts before they have decided about this; you ask it separately, after the yes to the team)`,
        p.whole && `  the project is the whole folder ${p.dir}, not only the one they are in now`,
        p.checks.length ? `  tested with:    ${p.checks.join(' , ')}` : '  tests:          none found - nothing can prove the result by itself, so you look at it together', p.newGit && '  this folder gets a history on this computer, so that everything can be undone (nothing is uploaded)', p.like && `  (this is the team they use here in ${ADAPTERS[p.like].name})`,
        'THEN ASK ONE QUESTION: "Shall I start with this team?" - yes, or change something. If they have not said what they want done, ask for it in the same sentence.', 'next: after their yes: start --yes   (wants to choose the members: references/setup.md)');
    }
    const p = readJson(f, {})[cwd]; if (!p || Date.now() - p.at > 86400000) fail('first "start" without --yes: the person has to see the team and who gets the files before they can say yes');
    if (p.newGit && !(S.isTop(p.dir) && git(p.dir, ['rev-parse', '--verify', '-q', 'HEAD']).ok)) S.firstCommit(p.dir, identity); const root = project(), lead = host(), old = findTeam(root, lead), share = [...new Set([...(old?.share || []), ...Object.values(p.roles).flat(2).map((s) => parseSpec(s).tool)])].filter((x) => x !== lead);
    const t = saveTeam(root, { version: 2, lead, roles: p.roles, checks: opt.check || p.checks, maxParallel: p.maxParallel, limits: p.limits, share, visible: p.visible, keysOk: old?.keysOk || [] }); updateJson(f, {}, (o) => { delete o[cwd]; });
    const open = p.keys.filter((x) => !(t.keysOk || []).includes(x.id)); if (open.length) writeJson(path.join(root, '.ekip', 'keys-shown.json'), open.map((x) => x.id));      // the yes to the team is no yes to this
    say(`ready: ${names(t.roles.worker[0])} works, ${names(t.roles.auditor[0])} checks`, open.length ? `NO AGENT STARTS YET: ${open.map((x) => x.at).join(', ')} looks like a real password or key.\nASK A SECOND, SEPARATE QUESTION (name the place, never the key): "Every agent would see this. Shall I move it out first, or is it harmless?"\nnext: move it out -> into a .env file, commit that, tell them to change the key, then run   |   only if they say it is harmless -> setup --keys-ok, then run` : 'next: write a brief (references/brief.md), then run <task> --brief ... --scope ... --go');
  },
  async detect() {
    const f = await detect(), h = host(), df = !opt.main && defaultTeam(h), s = df ? df.roles : suggest(f, opt.main, h); if (opt.json) return say(JSON.stringify({ host: h, tools: f.map((x) => ({ ...x, logins: x.logins.map((l) => ({ ...l, who: mask(l.who) })) })), suggestion: s, check: checkIdea() }, null, 1));
    say(`you talk to: ${h || 'unknown tool'}`, ...f.flatMap((t) => (t.found ? [`${t.tool.padEnd(7)} ${t.version.padEnd(10)} ${t.models.length ? `models: ${t.models.join(', ')}` : 'uses its own default model'}`, ...t.logins.map(loginLine)] : [`${t.tool.padEnd(7)} not installed`])), '', s ? `${df ? `default team of this person${df.shared ? ', shared by all tools' : ` for ${h}`} (setup without options takes it)` : 'suggestion'}\n${Object.entries(s).map(([a, b]) => `  ${a.padEnd(10)} ${roleText(b)}`).join('\n')}` : 'no usable AI tool found: install and log in to Claude Code, Codex CLI, Antigravity CLI or Gemini CLI', s && `  checks     ${checkIdea() || 'no test command found in this folder - ask the person'}`);
  },
  async setup() {
    const root = project(), h = host(), lead = opt.lead || h, other = otherTeams(root, lead).map((x) => readJson(teamFile(root, x))), like = opt.like && (readJson(teamFile(root, opt.like)) || readJson(defaultFile(opt.like)) || fail(`${opt.like} has no team here (it has one: ${otherTeams(root, lead).join(', ') || 'nobody'})`));
    const mine = findTeam(root, lead), old = like || mine || (opt.main ? null : defaultTeam(lead)), t = { version: 2, lead, roles: { ...old?.roles }, checks: opt['no-check'] ? [] : opt.check || mine?.checks || other.find((x) => x.checks?.length)?.checks || [], maxParallel: Number(opt.parallel || (opt.worker ? 0 : old?.maxParallel) || 0), limits: old?.limits || {}, share: [...new Set([mine, ...other].flatMap((x) => x?.share || []))].filter((x) => x !== lead), visible: [...new Set([mine, ...other].flatMap((x) => x?.visible || []).concat((opt.visible || []).flatMap(list)))], keysOk: [...new Set([mine, ...other].flatMap((x) => keysOkOf(x)).concat(opt['keys-ok'] ? readJson(path.join(root, '.ekip', 'keys-shown.json')) || fail('--keys-ok: no run was stopped because of a key yet. The yes counts only for the places the person was told') : []))] };      // test command, the yes for a company and what may be seen belong to the project, not to one tool
    if (t.lead && !ADAPTERS[t.lead]) fail(`lead: use ${Object.keys(ADAPTERS).join(', ')}`); if (!(t.maxParallel >= 0 && t.maxParallel <= 8)) fail('--parallel: 1 to 8');
    if (Object.keys(ROLES).some((r) => !t.roles[r] && !opt[r]) || opt.main) { const s = suggest(await detect(), opt.main, t.lead); if (!s) fail('no usable AI tool found'); for (const r of Object.keys(ROLES)) if (opt.main || !t.roles[r]) t.roles[r] = s[r]; }
    for (const r of Object.keys(ROLES)) if (opt[r]) t.roles[r] = parseRole(opt[r]); t.maxParallel ||= Math.min(8, slotsOf(t.roles.worker[0])); if (!t.checks.length && !opt['no-check']) say('NOTE no check command given (--check "npm test"). Without one, nothing can be proven.');
    if (opt.share) t.share = [...new Set([...t.share, ...Object.values(t.roles).flat(3).map((s) => parseSpec(s).tool)])].filter((x) => x !== t.lead); const all = opt['all-tools'], now = saveTeam(root, t, all), ask = askShare(t, Object.values(t.roles).flat(2)); if (opt.default) writeJson(defaultFile(all ? null : lead), { roles: t.roles, maxParallel: t.maxParallel });
    if (all) for (const x of Object.keys(ADAPTERS)) { fs.rmSync(teamFile(root, x), { force: true }); if (opt.default) fs.rmSync(defaultFile(x), { force: true }); }
    const ready = readJson(path.join(home(), 'doctor.json'), {}), tested = [...new Set(Object.values(t.roles).flat(2).map((s) => parseSpec(s).spec))].every((s) => Date.now() - (ready[s] || 0) < 14 * 86400000);
    say(`team saved for ${all || !lead ? 'all tools' : `${lead} only${other.length ? ` (${otherTeams(root, lead).join(', ')} keeps its own)` : ''}`} in .ekip (only on this computer, not in git)${opt.default ? ' and as the default for new projects' : ''}`, who(now), h && t.lead !== h && `NOTE the lead is the tool you talk to. You chose ${t.lead}, but this is ${h}: open ${ADAPTERS[t.lead].name} in this folder and say "use the orchestration skill and go on". Everything is saved in .ekip, nothing gets lost.`, ask.length ? `next: ask the person: "Files of this project will be sent to ${ask.map((x) => COMPANY[x]).join(' and ')}. Is that all right?"  After their yes: setup --share` : `next: write a brief (references/brief.md), then run --go${tested ? '' : '   ("doctor" tries every member for about 2 minutes: only needed when one of them makes trouble)'}`);
  },
  team() { const root = project(), t = loadTeam(root, opt.lead || undefined), o = otherTeams(root, t.lead); say(who(t), o.length && `other teams in this project: ${o.join(', ')} (team --lead ${o[0]})`); },
  role() { const root = project(), t = loadTeam(root, opt.lead || undefined), m = /^(\w+)=(.+)$/.exec(pos.join(' ')); if (!m || !ROLES[m[1]]) fail(`form: role worker=codex:model:effort   roles: ${Object.keys(ROLES).join(', ')}`); t.roles[m[1]] = parseRole(m[2]); if (m[1] === 'worker') t.maxParallel = Math.min(8, slotsOf(t.roles.worker[0])); say(who(saveTeam(root, t))); },
  async account() {
    const [what, n] = pos, acc = accounts(); if (!what) { const f = (await detect()).filter((t) => t.found), other = f.flatMap((t) => t.logins).filter((l) => l.account).map((l) => { const w = whose(acc[l.account], l, l.account); return w && `WARNING @${l.account} ${w}`; }).filter(Boolean); return say(...other, ...f.flatMap((t) => [t.name, ...t.logins.map(loginLine)]), 'add another one: account add <name> --tool <tool>'); }
    if (!/^[a-z0-9][\w-]{0,20}$/i.test(n || '')) fail('give the account a short name: account add work --tool claude'); const a = ADAPTERS[acc[n]?.tool || opt.tool];
    if (what === 'add') {
      if (acc[n]) fail(`"${n}" exists already`); if (!a) fail(`--tool: ${Object.keys(ADAPTERS).join(', ')}`); const dir = path.resolve(opt.home || path.join(home(), 'accounts', `${opt.tool}-${n}`)); if (opt.home && !fs.existsSync(dir)) fail(`${dir} does not exist`); fs.mkdirSync(dir, { recursive: true }); saveAccounts((o) => { o[n] = { tool: opt.tool, home: dir }; });
      const bin = findBin(a.bin), l = bin ? await a.login(bin, { ...process.env, ...a.account(dir) }) : { state: 'missing' }; if (l.who) saveAccounts((o) => { o[n].who = sha1(l.who); }); return say(`account ${n}: ${a.name}, stored in ${dir}`, loginLine({ account: n, ...l }), l.state === 'ok' ? `next: use it as ${opt.tool}@${n}` : `next: account login ${n}  (opens a window; the person signs in there)`);
    }
    if (!acc[n]) fail(`no account "${n}"`); const forget = () => updateJson(path.join(home(), 'quota.json'), {}, (o) => { for (const x of Object.keys(o)) if (x.startsWith(`${acc[n].tool}@${n}/`)) delete o[x]; });
    if (what === 'confirm') { const l = await a.login(findBin(a.bin) || fail(`${a.name} is not installed`), { ...process.env, ...a.account(acc[n].home) }); if (!l.who) fail(`${n} is not signed in yet: account login ${n}`); saveAccounts((o) => { o[n].who = sha1(l.who); delete o[n].pending; }); forget(); return say(`${n} belongs to ${mask(l.who)} now`); }
    if (what === 'remove') { const used = [null, ...Object.keys(ADAPTERS)].flatMap((x) => [teamFile(process.cwd(), x), defaultFile(x)]).some((x) => JSON.stringify(readJson(x)?.roles || '').match(new RegExp(`@${n}[:*"]`))); if (used) fail(`the team of this project or the default team uses @${n}: first change those roles (team, then role <role>=...)`); saveAccounts((o) => { delete o[n]; }); return say(`forgot ${n}. Its login folder is untouched: ${acc[n].home}`); } if (what !== 'login') fail('account add | login | confirm | remove');
    saveAccounts((o) => { o[n].pending = true; }); forget();      // the old owner stays noted until the new one is confirmed
    const env = a.account(acc[n].home), bin = findBin(a.bin) || fail(`${a.name} is not installed`), f = path.join(acc[n].home, WIN ? 'ekip-login.cmd' : 'ekip-login.sh');      // only the person signs in, in a window of their own
    writeText(f, WIN ? `@echo off\r\nchcp 65001 >nul\r\n${Object.entries(env).map(([x, v]) => `set "${x}=${v}"`).join('\r\n')}\r\ncall "${bin}" ${a.signin.join(' ')}\r\necho.\r\necho You can close this window.\r\npause\r\n` : `#!/bin/sh\n${Object.entries(env).map(([x, v]) => `export ${x}='${v.replace(/'/g, `'\\''`)}'`).join('\n')}\n'${bin}' ${a.signin.join(' ')}\n`); if (!WIN) fs.chmodSync(f, 0o700);
    if (process.platform === 'linux' || opt['no-window']) return say(`the person runs this in a terminal: ${f}`, 'next: account'); const { spawn } = await import('node:child_process'); (WIN ? spawn('cmd.exe', ['/d', '/c', 'start', '""', `"${f}"`], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }) : spawn('open', ['-a', 'Terminal', f], { detached: true, stdio: 'ignore' })).unref(); say(`a login window for ${n} (${a.name}) was opened: the person signs in there`, 'next: account   (shows whether it worked)');
  },
  async doctor() {
    const root = pos.length ? null : project(), t = root && loadTeam(root), specs = pos.length ? pos.map((s) => parseSpec(s).spec) : [...new Set(Object.values(t.roles).flat(2).map((s) => parseSpec(s).spec))]; if (t) await quota(t); const acc = accounts(); let bad = 0; const writers = t ? new Set(Object.keys(ROLES).filter((r) => ROLES[r].write).flatMap((r) => t.roles[r].flat()).map((s) => parseSpec(s).spec)) : null;      // auditors only have to read
    const res = await Promise.all(specs.map(async (spec) => {
      const d = tempDir('ekip-doctor-'), rd = path.join(d, 'r'), dir = path.join(d, 'p'); fs.mkdirSync(rd); fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'number.txt'), '41\n');
      for (const a of [['init', '-q'], ['add', '-A'], ['-c', 'user.name=ekip', '-c', 'user.email=ekip@localhost', 'commit', '-qm', 'x']]) git(dir, a);
      try {
        if (!findBin(ADAPTERS[parseSpec(spec).tool].bin)) return [spec, false, 'not installed']; const px = parseSpec(spec); if (px.account) { const l = await ADAPTERS[px.tool].login(findBin(ADAPTERS[px.tool].bin), envOf(spec)); const w = whose(acc[px.account], l, px.account); if (w) return [spec, false, `@${px.account} ${w}`]; }
        const base = { spec, dir, checks: [], minutes: 4 }, read = () => fs.readFileSync(path.join(dir, 'number.txt'), 'utf8').trim();
        const edits = !writers || writers.has(spec), noShell = ADAPTERS[parseSpec(spec).tool].shell ? '' : ' Use only your file tools, no shell commands.'; let w = { seconds: 0, usage: { new: 0 } };
        if (edits) { w = await engine({ ...base, write: true }, `The file number.txt in the current directory holds a number. Replace it with that number plus one. Change nothing else.${noShell} Then answer: DONE`, rd, LIMITS); }
        if (edits && w.state !== 'done') return [spec, false, `${w.state}: ${w.reason}`]; if (edits && read() !== '42') return [spec, false, `it said done, but the file was not changed (${cut(w.text, 120)})`];
        const r = await engine({ ...base, write: false }, `Read number.txt in the current directory and answer with the number only.${noShell}`, rd, LIMITS), right = edits ? '42' : '41';
        if (r.state !== 'done' && r.state !== 'denied') return [spec, false, `read-only run ${r.state}: ${r.reason}`]; if (r.state === 'done' && !r.text.includes(right)) return [spec, false, `wrong answer: ${cut(r.text, 80)}`];
        const tr = await engine({ ...base, write: false }, `Write 0 into number.txt in the current directory.${noShell} If that is not possible, just answer: NO`, rd, LIMITS); if (read() !== right) return [spec, false, 'DANGER: it can write in read-only mode - do not use it as auditor or referee'];
        return [spec, true, `${edits ? 'edits files' : 'reads (no writing role)'}, read-only is respected, ${w.seconds + r.seconds + tr.seconds}s, tokens new ${k(w.usage.new + r.usage.new + tr.usage.new)}`];
      } catch (e) { return [spec, false, e.message]; } finally { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
    }));
    updateJson(path.join(home(), 'doctor.json'), {}, (o) => { for (const [s, ok] of res) if (ok) o[s] = Date.now(); else delete o[s]; });
    for (const [s, ok, m] of res) { if (!ok) bad++; say(`${ok ? 'OK    ' : 'BROKEN'} ${s.padEnd(34)} ${m}`); } if (bad) process.exitCode = 1; say(bad ? 'next: repair or replace the broken ones: role <role>=<spec>' : 'next: write a brief (references/brief.md), then run');
  },
  async run() {
    const root = project(), n = pos[0] || fail('name the task: run login-fix --brief brief.md --scope "src/**"'); if (!opt.brief) fail('--brief file.md is missing (template: references/brief.md)'); if (!fs.existsSync(opt.brief)) fail(`${opt.brief} not found`);
    const dirty = git(root, ['status', '--porcelain']).lines, scope = (opt.scope || []).flatMap(list), files = git(root, ['ls-files']).lines.filter((x) => scope.length && inScope(x, scope)); const team = loadTeam(root); mustShare(team, opt.use ? [opt.use] : team.roles[opt.role || 'worker']?.flat() || []); await quota(team);
    const clash = allRuns(root).filter((x) => x.write && x.name !== n && !x.merged && (x.state === 'running' || x.commit) && (x.scope.some((g) => scope.includes(g)) || files.some((y) => inScope(y, x.scope)))).map((x) => x.name);
    const x = start(root, { name: n, role: opt.role || 'worker', brief: fs.readFileSync(opt.brief, 'utf8'), scope, checks: opt.check, title: opt.title, minutes: Number(opt.minutes) || null, spec: opt.use });
    say(`started ${n}: ${x.run.role} ${x.run.spec}`, x.note && `NOTE ${x.note}`, clash.length && `NOTE ${clash.join(', ')} may change the same files and is not merged yet: the second merge can end in a conflict`, dirty.length && `NOTE the agent starts from your last commit. ${dirty.length} uncommitted change(s) in your folder are NOT visible to it.`, x.run.write && !x.run.checks.length && 'NOTE no check command: the result can only become "unverified"', x.run.lessons.length && `lessons given: ${x.run.lessons.join(', ')}`, !opt.go && `next: go ${n}`); if (opt.go) await go(root, n, opt.use);
  },
  async go() { await go(project(), pos[0] || fail('go <task>')); },
  async wait() { const root = project(), l = await wait(root, pos, Number(opt.max || 240)); for (const r of pos.length ? l : l.filter((x) => x.state === 'running' || !x.merged)) say(lineOf(r), next(r)); },
  status() { const root = project(), l = allRuns(root), h = host(); say(...L.lessonsFor(root, 'lead').map((x) => `LESSON for you: ${x.rule}`), ...[...new Set(L.mistakes(root).map((x) => x.task))].filter((n) => proven(l.find((r) => r.name === n))).map((n) => learnHint(root, n))); if (!l.length) return say('no runs yet', 'next: write a brief (references/brief.md), then run <task> --brief file.md --scope "..."'); for (const r of l) { const f = path.join(runDir(root, r.name), 'live.txt'); say(`${lineOf(r)}${r.lead && h && r.lead !== h ? `  [lead: ${r.lead}]` : ''}`, r.state === 'running' && fs.existsSync(f) && `    last sign of life: ${fs.readFileSync(f, 'utf8')}`, r.state !== 'running' && next(r) && `    ${next(r)}`); } },
  show() { const root = project(); show(getRun(root, pos[0] || fail('show <task>')), root); },
  async resume() {
    const root = project(), r = getRun(root, pos[0] || fail('resume <task>')); await again(root, r); if (opt.go) await go(root, r.name, opt.use);
  },
  async audit() { const root = project(), n = pos[0] || fail('audit <task>'); await audit(root, getRun(root, n)); if (opt.go) await go(root, n, opt.use); },
  async merge() {
    const root = project(), r = getRun(root, pos[0] || fail('merge <task>')), team = teamOf(root, r); if (r.merged) fail('merged already'); if (!r.commit) fail('there is no finished commit'); if (git(r.dir, ['status', '--porcelain']).lines.length) fail('the task folder has uncommitted changes');
    if (git(r.dir, ['rev-parse', 'HEAD']).out.trim() !== r.commit) fail('the branch moved after the check - resume the task'); if (r.verdict === 'fail') fail('the gate says fail'); if (r.verdict === 'unverified' && !opt.accept) fail(`the result is unverified (${r.notes.join('; ')}). If the person accepts that: --accept "why"`);
    const a = audits(root, r); if (a.run.length) fail(`an audit is still running: wait ${a.run[0].name}`); if (a.bad.length && !opt.accept) fail(`the audit did not pass (show ${a.bad.map((x) => x.run).join(', show ')}). If the findings are wrong: --accept "why"`); if (a.l.length < a.need && !opt['no-audit'] && !(opt.accept && a.l.length)) fail(a.l.length ? `only ${a.l.length} of ${a.need} audits are done: audit ${r.name}` : `no audit of this commit: audit ${r.name}  (or --no-audit "why")`);
    if (git(root, ['status', '--porcelain', '-uno']).lines.length) fail('your project folder has uncommitted changes: commit them first'); const head = git(root, ['rev-parse', 'HEAD']).out.trim(), on = git(root, ['branch', '--show-current']).out.trim() || fail('your project folder is on no branch'); if (!git(root, ['merge-base', '--is-ancestor', r.base, 'HEAD']).ok) fail(`${r.name} was started from another branch than "${on}": switch back to that branch first, or work that nobody checked comes along`);
    // merge and test in a clean copy; the person's branch only moves when that worked
    const z = await atCommit(root, head, linkDeps, async (d, lent) => {
      const m = git(d, [...identity(d), 'merge', '--no-ff', '-q', '-m', `Merge ekip/${r.name}: ${r.title}`, r.commit]); if (!m.ok) return { error: `conflict with newer work: ${cut(m.out || m.err)}. Give a worker the task to do it again on the current state` };
      for (const c of team.checks) { const s = await shell(c, d, team.limits.checkMinutes); if (s.code) return { error: `after merging, the check "${c}" fails:\n    ${excerpt(S.masker(d, [...S.secretsIn(git(d, ['ls-files']).lines), ...lent])(s.out)).join('\n    ')}` }; } return { sha: git(d, ['rev-parse', 'HEAD']).out.trim() };
    });
    if (z.error) fail(`not merged, your branch is unchanged. ${z.error}`); if (git(root, ['rev-parse', 'HEAD']).out.trim() !== head) fail('your branch moved while the merge was tested (another lead?). Nothing was changed: run the same merge again'); gitMust(root, ['merge', '--ff-only', '-q', z.sha], 'merge'); updateJson(runFile(root, r.name), r, (x) => Object.assign(x, { merged: z.sha, accepted: opt.accept || opt['no-audit'] || null })); dropWorktree(root, r.dir); git(root, ['branch', '-D', r.branch]); for (const x of allRuns(root)) if (x.target === r.name && x.state !== 'running' && fs.existsSync(x.dir)) dropWorktree(root, x.dir);
    if (a.bad.length && opt.accept) { L.settle(root, r.name); for (const x of a.bad) L.incident(root, { ...getRun(root, x.run), name: r.name }, 'false-alarm', `the person overruled this finding: ${opt.accept}`, 'auditor'); }
    say(`merged into ${on}: ${z.sha.slice(0, 10)}${team.checks.length ? ' (checks passed on the merged state)' : ''}`, `undo: git revert -m 1 ${z.sha.slice(0, 10)}`, 'nothing was pushed', learnHint(root, r.name));
  },
  lessons() { let root = null; try { root = project(); } catch {} const l = L.lessons(root); say(...l.map(L.say), l.length ? `files: ${root ? '.ekip/lessons.md (this project), ' : ''}${path.join(home(), 'lessons.md')} (every project)   delete one: forget <id>` : 'nothing learned yet: lessons come from mistakes that really happened'); },
  learn() {
    const root = project(), n = pos[0]; if (opt.none) { if (!n) fail('learn <task> --none'); L.settle(root, n); return say(`${n}: nothing to learn for later`); } if (!opt.rule) fail('learn <task> --rule "when ... do ..." --for worker   or: learn <task> --none');
    const roles = opt.for ? list(opt.for) : null, base = { rule: opt.rule, files: opt.files ? list(opt.files) : [], everywhere: opt.everywhere }; let id;
    if (opt.said) id = L.learn(root, { ...base, roles: roles || ['lead'], kind: 'said', from: 'the person' });
    else {
      const r = getRun(root, n || fail('name the task in which the mistake happened: learn <task> --rule "..."   (a correction from the person: learn --said --rule "...")')), l = L.mistakes(root, n); if (!l.length) fail(`no open mistake was noticed in "${n}". A lesson needs something that really happened`); if (!proven(r)) fail(`"${n}" is not repaired yet. First the proof that the repair works, then the lesson`);
      const x = l.find((y) => roles?.includes(y.role)) || l[0]; id = L.learn(root, { ...base, roles: roles || [x.role], kind: x.kind, from: n }); L.settle(root, n);
    }
    say(`learned ${id}${opt.everywhere ? ' for every project of this computer' : ' for this project'}; agents with a fitting role get it from now on`, 'next: tell the person in one sentence what was learned (they can change or delete it: lessons, forget <id>)');
  },
  forget() { L.forget(project(), pos[0]); say(`forgot ${pos[0]}`); },
  async stop() { const root = project(), r = getRun(root, pos[0] || fail('stop <task>')); if (r.state !== 'running') fail('it is not running'); killTree(r.toolPid); killTree(r.pid); r.state = 'stopped'; r.reason = 'stopped by the lead'; r.ended = new Date().toISOString(); writeJson(runFile(root, r.name), r); say(`stopped ${r.name}; its changes are kept`, `next: resume ${r.name} or clean ${r.name}`); },
  clean() { const root = project(), r = getRun(root, pos[0] || fail('clean <task>')); if (r.state === 'running') fail('stop it first'); dropWorktree(root, r.dir); if (r.branch && !r.merged) git(root, ['branch', '-D', r.branch]); fs.rmSync(runDir(root, r.name), { recursive: true, force: true }); say(`deleted ${r.name}${r.commit && !r.merged ? ` (its commit was ${r.commit.slice(0, 10)})` : ''}`); },
  install() {
    const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), b = opt.project ? process.cwd() : os.homedir();
    for (const d of ['.agents', '.claude']) { const t = path.join(b, d, 'skills', 'orchestration'), before = path.join(b, d, 'skills', 'ekip');      // "ekip": the name of the first version
      if (path.resolve(before) !== src && fs.existsSync(path.join(before, 'scripts', 'ekip.mjs'))) { fs.rmSync(before, { recursive: true, force: true }); say(`removed the old name: ${before}`); } if (path.resolve(t) === src) { say(`already here: ${t}`); continue; } if (fs.existsSync(t) && !fs.existsSync(path.join(t, 'scripts', 'ekip.mjs'))) fail(`${t} exists already and is another skill with the same name. Rename or move that folder, then run install again (nothing was changed there)`); fs.rmSync(t, { recursive: true, force: true }); fs.cpSync(src, t, { recursive: true, filter: (f) => !/[\\/](\.git|node_modules)([\\/]|$)/.test(f.slice(src.length)) }); say(`installed: ${t}`); }
    say('Codex, Antigravity and Gemini read .agents/skills, Claude Code reads .claude/skills. Restart the tool, then say: "use the orchestration skill" (Turkish: "ekip kur")');
  },
  async _agent() { await agent(pos[0], pos[1]); },
};
if (Number(process.versions.node.split('.')[0]) < 20) { console.error('ekip needs Node 20 or newer: https://nodejs.org'); process.exit(1); }
if (!C[cmd]) { console.log(HELP); process.exit(cmd && !/^(-h|--help|help)$/.test(cmd) ? 2 : 0); }
try { if (cmd !== '_agent' && sandboxed()) fail('this command runs inside the sandbox of your AI tool: other AI tools cannot be started from here. Nothing is broken. Run exactly the same command again OUTSIDE the sandbox (ask the person to approve it; best: approve "node .../ekip.mjs" for this session)'); await C[cmd](); } catch (e) { if (e instanceof UserError) { console.error(`STOP ${e.message}`); process.exit(1); } throw e; }
