// Which tools exist here, who plays which role, and the suggestion the lead shows to the person.
import path from 'node:path'; import { ADAPTERS, provider } from './adapters.mjs'; import { capture, findBin, readJson, writeJson, updateJson, home, fail } from './util.mjs';
export const ROLES = {
  worker: { write: true, tier: 'mid', what: 'writes the code' }, tester: { write: true, tier: 'mid', what: 'writes tests only' },
  auditor: { write: false, tier: 'strong', what: 'looks for defects in the finished work' }, referee: { write: false, tier: 'strong', what: 'decides when worker and auditor disagree' },
  architect: { write: false, tier: 'strong', what: 'designs before the work starts' }, researcher: { write: false, tier: 'mid', what: 'finds facts and causes' },
};
export const LIMITS = { minutes: 30, idleMinutes: 8, steps: 90, sameError: 4, denials: 4, checkMinutes: 10 };

// A member: tool[@account][:model[:effort]][*n]   n = how many agents of this member may work at the same time
// A role:   members joined by "+" work side by side (auditors: each of them checks) ; after a "," comes the reserve for when all before are busy or at their limit
export function parseSpec(s) {
  const m = /^\s*(\w+)(?:@([\w-]+))?(?::([^:*]*))?(?::([^:*]*))?(?:\*(\d))?\s*$/.exec(String(s).trim()); if (!m) fail(`"${s}" is no team member - form: tool@account:model:effort*2 (only the tool is needed)`);
  const [, tool, account = '', model = '', effort = '', n = '1'] = m, a = ADAPTERS[tool]; if (!a) fail(`unknown tool "${tool}" in "${s}" - use ${Object.keys(ADAPTERS).join(', ')}`);
  if (account && accounts()[account]?.tool !== tool) fail(`no ${tool} account "${account}" - add it: account add ${account} --tool ${tool}`);
  if (!/^([a-z0-9][\w.\-\/@]*)?$/i.test(model)) fail(`model name "${model}" has characters that are not allowed`); if (n === '0') fail(`"${s}": at least *1`);
  if (effort && !a.efforts.includes(effort)) fail(a.efforts.length ? `effort for ${tool}: ${a.efforts.join(', ')}` : `${tool} has no effort setting (leave it out)`);
  const spec = [`${tool}${account ? `@${account}` : ''}`, model, effort].join(':').replace(/:+$/, ''); return { tool, account, model, effort, slots: Number(n), spec, full: spec + (n === '1' ? '' : `*${n}`) };
}
export const parseRole = (s) => String(s).split(',').map((g) => g.split('+').filter((x) => x.trim()).map((x) => parseSpec(x).full)).filter((g) => g.length);
export const roleText = (r) => r.map((g) => g.join(' + ')).join('  , reserve: ');
export const limitKey = (spec) => { const s = parseSpec(spec); return `${s.tool}${s.account ? `@${s.account}` : ''}/${provider(s.tool, s.model)}`; };      // one login, one maker = one quota

// accounts of this computer (never in a project): name -> { tool, home }
const accFile = () => path.join(home(), 'accounts.json');
export const accounts = () => readJson(accFile(), {});
export const saveAccounts = (fn) => updateJson(accFile(), {}, fn);
export function envOf(spec) { const s = parseSpec(spec); return { ...process.env, ...(s.account ? ADAPTERS[s.tool].account(accounts()[s.account].home) : {}) }; }

export function host(env = process.env) { if (env.EKIP_HOST) return env.EKIP_HOST; if (env.CODEX_THREAD_ID || env.CODEX_SANDBOX || env.CODEX_CI) return 'codex'; if (env.ANTIGRAVITY_AGENT || env.AGY_CLI) return 'agy'; if (env.GEMINI_CLI) return 'gemini'; if (env.CLAUDECODE) return 'claude'; return null; }      // claude last: its variable is inherited when another tool is opened from its terminal
export async function detect() {
  const acc = Object.entries(accounts());
  return Promise.all(Object.values(ADAPTERS).map(async (a) => {
    const bin = findBin(a.bin); if (!bin) return { tool: a.id, name: a.name, found: false, logins: [] };
    const look = async (account, dir) => { const env = { ...process.env, ...(dir ? a.account(dir) : {}) }, [l, q] = await Promise.all([a.login(bin, env).catch(() => ({ state: 'unknown' })), a.quota ? a.quota(bin, env).catch(() => null) : null]); return { account, ...l, quota: q }; };
    const [v, models, ...logins] = await Promise.all([capture(bin, ['--version']), a.models(bin).catch(() => []), look(''), ...acc.filter(([, x]) => x.tool === a.id).map(([n, x]) => look(n, x.home))]), m = /\d+\.\d+[\w.-]*/.exec(v.out + v.err);
    for (const l of logins) { const o = logins.find((x) => x !== l && x.who && x.who === l.who && (l.account ? !x.account || x.account < l.account : false)); if (o) l.sameAs = o.account || 'the normal login'; }
    return { tool: a.id, name: a.name, found: true, version: m ? m[0] : '?', login: logins.some((l) => l.state === 'ok') ? 'ok' : logins[0].state, logins, models, untested: !!a.untested };
  }));
}
export const mask = (w) => (w ? w.replace(/^(.{3})[^@]*/, '$1***') : '');
// suggestion only: the person decides. main = the tool that should write the code (default: the tool we run in).
// A free plan is small: it never gets the main work, only the last reserve.
export function suggest(found, main, lead) {
  const usable = found.filter((t) => t.found && t.login !== 'missing'); if (!usable.length) return null;
  const free = (t) => t.logins.filter((l) => l.state !== 'missing').every((l) => l.free), paid = usable.filter((t) => !free(t)), ok = paid.length ? paid : usable;
  const ids = (t) => { const l = t.logins.filter((x) => x.state !== 'missing' && !x.sameAs && !x.free), n = l.filter((x) => x.account); return n.length ? n.map((x) => `@${x.account}`) : ['']; };      // named accounts are used before the normal login (same person)
  const mk = (t, tier, acc) => { const a = ADAPTERS[t.tool], x = a.tiers(t.models || []); return [t.tool + acc, x[tier] || '', x[`${tier}Effort`] || ''].join(':').replace(/:+$/, ''); };
  const w = ok.find((t) => t.tool === main) || ok.find((t) => t.tool === lead) || ok[0], prov = (t) => ADAPTERS[t.tool].provider, all = (t, tier) => ids(t).map((a) => mk(t, tier, a)), one = (t, tier) => [mk(t, tier, ids(t)[0])];
  const other = ok.find((t) => t !== w && prov(t) !== prov(w)) || w, third = ok.find((t) => ![prov(w), prov(other)].includes(prov(t))) || other, last = usable.find((t) => !ok.includes(t));
  const res = (g, ...more) => [g, ...more.filter((x, i) => x.join() !== g.join() && more.findIndex((y) => y.join() === x.join()) === i)], spare = last ? [one(last, 'strong')] : [];      // somebody for the case that the first one is at its limit or does not start
  return { worker: res(all(w, 'mid'), ...(other !== w ? [one(other, 'mid')] : [])), tester: [one(w, 'mid')], auditor: res(one(other, 'strong'), ...(third !== other ? [one(third, 'strong')] : []), ...spare, one(w, 'strong')), referee: res(one(third, 'strong'), ...spare), architect: [one(w, 'strong')], researcher: [one(w, 'mid')] };
}
// provider > model > session: how much a reviewer differs from the author
export function independence(a, b) { const x = parseSpec(a), y = parseSpec(b); if (provider(x.tool, x.model) !== provider(y.tool, y.model)) return 'provider'; return x.model !== y.model ? 'model' : 'session'; }

// Every lead tool has its own team: the person can use one team in Claude Code and another one in Antigravity.
// project: .ekip/teams/<lead>.json, computer: ~/.ekip/teams/<lead>.json. The files without a tool name are shared by all tools (also: made by version 0.2).
const named = (dir, lead, shared) => (lead ? path.join(dir, 'teams', `${lead}.json`) : path.join(dir, shared));
export const teamFile = (root, lead) => named(path.join(root, '.ekip'), lead, 'team.json');
export const defaultFile = (lead) => named(home(), lead, 'default-team.json');
export const otherTeams = (root, lead) => Object.keys(ADAPTERS).filter((x) => x !== lead && readJson(teamFile(root, x)));
export const defaultTeam = (lead) => { const own = lead && readJson(defaultFile(lead)), t = own || readJson(defaultFile()); return t ? { ...t, shared: !own } : null; };
// version 0.4.0 took the yes to the team for a yes to the keys it had found: such approvals (team files of version 1) do not count, the person is asked
export const keysOkOf = (t) => (t?.version >= 2 ? t.keysOk || [] : []);
export function findTeam(root, lead) {      // own team, else the shared one
  const own = lead && readJson(teamFile(root, lead)), t = own || readJson(teamFile(root)); if (!t) return null;
  t.keysOk = keysOkOf(t); return own ? t : { ...t, lead: lead || t.lead, shared: true };
}
export function loadTeam(root, lead = host()) {
  const o = otherTeams(root, lead), t = findTeam(root, lead) || (!lead && o.length === 1 ? readJson(teamFile(root, o[0])) : null);
  if (!t) fail(o.length ? `no team for ${lead || 'this tool'} in this project yet (${o.join(' and ')} has one). Run "start": it proposes the same team; an own one: references/setup.md` : 'no team yet: run "start" first (see SKILL.md, step 1)');
  t.keysOk = keysOkOf(t); t.limits = { ...LIMITS, ...t.limits }; for (const r of Object.keys(t.roles)) t.roles[r] = t.roles[r].map((g) => [g].flat()); return t;
}
// "agy@a1:gemini-4-neon-medium" -> "Gemini 4 Neon": the name a person knows
export function nice(spec) {
  const s = parseSpec(spec), a = ADAPTERS[s.tool], l = s.model.split(/[-_]/).filter(Boolean); while (l.length > 1 && /^(low|medium|high|xhigh|max|minimal)$/.test(l.at(-1))) l.pop(); if (!l.length) return a.name;
  const w = l.map((x) => (x === 'gpt' ? 'GPT' : x[0].toUpperCase() + x.slice(1))).join(' ').replace(/(\d) (?=\d+\b)/g, '$1.'); return s.tool === 'claude' && !/claude/i.test(w) ? `Claude ${w}` : w;
}
export const slotsOf = (group) => group.reduce((n, s) => n + parseSpec(s).slots, 0);
export function saveTeam(root, t, forAll) {
  for (const r of Object.keys(ROLES)) { if (!t.roles[r]?.length) fail(`role "${r}" has nobody - give --${r} tool:model`); t.roles[r] = t.roles[r].map((g) => [g].flat().map((s) => parseSpec(s).full)); }
  const { shared, ...x } = t; writeJson(teamFile(root, forAll ? null : t.lead), x); return { ...x, shared: !!forAll };      // a change to the shared team becomes the own team of this tool, the other tools keep theirs
}
