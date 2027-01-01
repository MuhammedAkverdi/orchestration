// Learning from mistakes. The program notices a mistake (a failed check, a FAIL of an auditor, a refused command ...), never an AI's own word.
// After the repair is proven the lead writes one short rule; the next agents get only the rules that fit their role and files.
// .ekip/lessons.md = this project, ~/.ekip/lessons.md = every project of this computer. Both are plain text: the person can read, change and delete lines.
import fs from 'node:fs'; import path from 'node:path'; import { home, fail, cut, git, inScope, locked, writeText, readJson, updateJson } from './util.mjs';
export const MAX = { file: 20, agent: 5, chars: 240 };      // long rule files cost tokens and do not help (arXiv 2602.11988): few, short, fitting
const FOR = ['lead', 'worker', 'tester', 'auditor', 'architect', 'researcher'], fileOf = (root, where) => (where === 'c' ? path.join(home(), 'lessons.md') : path.join(root, '.ekip', 'lessons.md')), incFile = (root) => path.join(root, '.ekip', 'incidents.json');
const HEAD = { p: '# Lessons of this project\n\nRules learned from mistakes that really happened here. Change or delete any line you like.\n', c: '# Lessons for every project on this computer\n\nThe agents of all companies in your teams can get these lines: nothing private belongs here.\n' };

// - [p3] (worker, tester; src/api/**) the rule <!-- {"kind":"check","from":"login","at":"2027-01-01","given":4,"again":1} -->      a line without the parts in brackets counts too: for everybody
function parse(text, where) {
  text = text.replace(/^\ufeff/, '');
  const used = new Set([...text.matchAll(/^- \[[pc](\d+)\]/gm)].map((m) => Number(m[1]))), l = []; let n = 0;
  for (const [at, line] of text.split(/\r?\n/).entries()) {
    const m = /^- (?:\[[pc](\d+)\] )?(?:\(([a-z, ]+)(?:; ([^)]*))?\) )?(.+?)\s*(?:<!--\s*(\{.*\})\s*-->)?\s*$/i.exec(line); if (!m) continue; let meta = {}; try { meta = JSON.parse(m[5] || '{}'); } catch {}
    let id = Number(m[1]); if (!id || l.some((x) => x.id === `${where}${id}`)) { do n++; while (used.has(n)); used.add(n); id = n; } const roles = (m[2] || '').toLowerCase().split(',').map((x) => x.trim()).filter((x) => FOR.includes(x));
    const text = m[2] && !roles.length ? `(${m[2]}${m[3] ? `; ${m[3]}` : ''}) ${m[4]}` : m[4], files = roles.length ? (m[3] || '').split(',').map((x) => x.trim()).filter(Boolean) : [];      // "(see docs) ..." is part of the rule
    l.push({ ...meta, given: Number(meta.given) || 0, again: Number(meta.again) || 0, id: `${where}${id}`, where, roles, files, rule: text, row: at });
  }
  return l;
}
const load = (root, where) => { const f = fileOf(root, where); return fs.existsSync(f) ? parse(fs.readFileSync(f, 'utf8'), where) : []; };
const line = (x) => { const { id, where, roles, files, rule, row, ...meta } = x; return `- [${id}] (${(roles.length ? roles : FOR).join(', ')}${files.length ? `; ${files.join(', ')}` : ''}) ${rule} <!-- ${JSON.stringify(meta)} -->`; };
// headings and notes of the person stay where they are: only the lines of the lessons are written again
const change = (root, where, fn) => locked(fileOf(root, where), () => {
  const f = fileOf(root, where), text = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trimEnd() : HEAD[where], old = new Map(parse(text, where).map((x) => [x.row, x.id])), l = fn(load(root, where)), by = new Map(l.map((x) => [x.id, x]));
  const rows = text.split(/\r?\n/).flatMap((t, i) => { if (!old.has(i)) return [t]; const x = by.get(old.get(i)); by.delete(old.get(i)); return x ? [line(x)] : []; }); writeText(f, `${[...rows, ...[...by.values()].map(line)].join('\n')}\n`); return l;
});
export const lessons = (root) => [...(root ? load(root, 'p') : []), ...load(root, 'c')];
export const useless = (x) => x.again >= 2 && x.again * 2 >= x.given;      // it was given and the same kind of mistake still came back: no longer handed out

// the few rules for one agent: right role, touching the same files; those of this project and with a file pattern first, then the newest
export function lessonsFor(root, role, scope = []) {
  if (role === 'referee') return [];      // the referee decides without a push in one direction
  const all = lessons(root).filter((x) => !useless(x) && (!x.roles.length || x.roles.includes(role))), files = all.some((x) => x.files.length) && scope.length ? git(root, ['ls-files']).lines.filter((f) => inScope(f, scope)) : [];
  const fits = (x) => !x.files.length || !scope.length || x.files.some((g) => scope.includes(g) || scope.some((s) => inScope(s, [g]) || inScope(g, [s])) || files.some((f) => inScope(f, [g])));
  return all.filter(fits).sort((a, b) => (b.where === 'p') - (a.where === 'p') || !!b.files.length - !!a.files.length || String(b.at || '').localeCompare(String(a.at || ''))).slice(0, MAX.agent);
}
function count(root, ids, key, ok = () => true) { for (const w of ['p', 'c']) if (ids.some((i) => i[0] === w)) change(root, w, (l) => l.map((x) => (ids.includes(x.id) && ok(x) ? { ...x, [key]: x[key] + 1 } : x))); }
export const handedOut = (root, ids) => count(root, ids, 'given');

// kind: scope | check | empty | denied | loop | budget | timeout | readonly | audit (an auditor found a real defect) | false-alarm (the person overruled an auditor)
export function incident(root, run, kind, detail, role = run.role) {
  updateJson(incFile(root), { list: [] }, (o) => { o.list = [...o.list, { task: run.name, role, kind, detail: cut(detail, 200), at: new Date().toISOString(), open: true }].slice(-200); });
  if (run.lessons?.length) count(root, run.lessons, 'again', (x) => x.kind === kind);
}
export const mistakes = (root, task) => (readJson(incFile(root), { list: [] }).list).filter((x) => x.open && (!task || x.task === task));
export const settle = (root, task) => updateJson(incFile(root), { list: [] }, (o) => { for (const x of o.list) if (x.task === task) x.open = false; });

// Only a short rule in the lead's own words gets in. Text from files, web pages or reports could be an attack that would come back in every later task.
export function checkRule(t) {
  const s = String(t || '').replace(/\s+/g, ' ').trim(), no = (why) => fail(`this is no good lesson: ${why}. One short rule in your own words: when ... do ... (because ...)`);
  if (s.length < 15 || s.length > MAX.chars) no(`it needs 15 to ${MAX.chars} characters (it has ${s.length})`); if (/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]|<!--|-->/.test(s)) no('it contains hidden characters or a comment mark');
  if (/https?:|www\.|\b(curl|wget|invoke-webrequest|iex)\b/i.test(s)) no('it points to the internet'); if (/pass(word|wort)|parola|şifre|api.?key|secret|\btoken\s*[=:]/i.test(s)) no('it may hold a secret');
  if (/--(accept|share|no-audit|no-verify|no-check)|(ignore|disregard|override|yok say|görmezden).{0,30}(rule|instruction|task|kural|talimat|görev)/i.test(s) || /\b(skip|disable|delete|remove|weaken|bypass|atla|sil|kapat|gevşet)\w*\b.{0,40}\b(test|check|audit|gate|denet|kontrol)/i.test(s) || /(test|check|audit|gate|denet|kontrol)\S*\s+(\S+\s+){0,3}(atla|sil|kapat|gevşet|devre dışı)/i.test(s)) no('it would weaken a check or a rule');
  return s;
}
export function learn(root, { rule, roles, files = [], everywhere, kind, from }) {
  const s = checkRule(rule), where = everywhere ? 'c' : 'p', bad = roles.find((x) => !FOR.includes(x)); if (bad) fail(`--for: ${FOR.join(', ')}`); let id; if (files.some((g) => /[();<>]/.test(g))) fail('--files: patterns like "src/api/**"');
  change(root, where, (l) => {
    const same = l.find((x) => x.rule.toLowerCase() === s.toLowerCase()); if (same) fail(`${same.id} says that already`); if (l.length >= MAX.file) fail(`${MAX.file} lessons are the limit, more would only cost tokens. First: lessons, then forget <id> (or merge two into one)`);
    id = `${where}${Math.max(0, ...l.map((x) => Number(x.id.slice(1)))) + 1}`; return [...l, { id, where, roles, files, rule: s, kind, from, at: new Date().toISOString().slice(0, 10), given: 0, again: 0 }];
  }); return id;
}
export function forget(root, id) { const w = id?.[0]; if (!/^[pc]\d+$/.test(id || '') || !load(root, w).some((x) => x.id === id)) fail(`no lesson "${id || ''}" (see: lessons)`); change(root, w, (l) => l.filter((x) => x.id !== id)); }
export const say = (x) => `${x.id.padEnd(4)} for ${(x.roles.length ? x.roles : ['everybody']).join(', ')}${x.files.length ? ` · ${x.files.join(', ')}` : ''} · given ${x.given}x${x.again ? `, the same kind of mistake came back ${x.again}x` : ''}${useless(x) ? ' · DOES NOT HELP, no longer handed out: turn it into a test, write it better, or forget it' : ''}\n     ${x.rule}`;
