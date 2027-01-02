// The team panel: a small page in its own window. It shows the accounts of this computer, lets the person choose the team of each app one by one, and shows who is working.
// Only this computer, one window, one key: the address works once, then a cookie that no other page gets. The program behind it is the same as in the chat (team.mjs): one team file, two ways to change it.
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import crypto from 'node:crypto'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { ADAPTERS, provider } from './adapters.mjs'; import { ROLES, accounts, detect, apiTools, suggest, catalog, chooseModels, member, part, mask, nice, parseSpec, findTeam, defaultTeam, defaultFile, saveTeam, slotsOf } from './team.mjs';
import { home, readJson, writeJson, updateJson, killTree, sleep, fail, UserError, WIN } from './util.mjs'; import { allRuns } from './run.mjs'; import { findBrowser } from './browser.mjs'; import { PRESETS, services, addService, changeKey, refreshService, dropService } from './services.mjs';
const APPS = ['claude', 'agy', 'codex', 'gemini'], COMPANY = { claude: 'Anthropic', agy: 'Google', codex: 'OpenAI', gemini: 'Google' }, companyOf = (x) => COMPANY[x] || ADAPTERS[x]?.name || x, FILE = () => path.join(home(), 'panel.json'), PAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'panel', 'index.html');
const SHOW = [['worker', true, true, true], ['auditor', true, true, true], ['tester', false, false, true], ['referee', false, false, false], ['architect', false, false, false], ['researcher', false, false, false]].map(([id, many, need, basic]) => ({ id, many, need, basic }));

// the logins a person would count: a named account instead of the normal login when both are the same person
const logins = (t) => t.logins.filter((l) => l.account || !t.logins.some((x) => x.account && x.state === 'ok' && x.sameAs === 'the normal login')).map((l) => ({ id: l.account, who: mask(l.who), login: l.state, free: !!l.free, sameAs: t.logins.some((x) => x.account === l.sameAs) ? l.sameAs : null, quota: l.quota || null }));
// One person = app + account + model. "spec" is the member with the level that is taken first, "efforts" the same member with every other level. more = members of saved teams: they stay visible, also when their model is switched off or their account is signed out.
export function peopleOf(found, more = []) {
  const l = new Map(), put = (tool, account, m, log) => { const key = `${tool}@${account}:${m.id}`; if (!l.has(key)) { const spec = member(tool, account, m.id, m.first); l.set(key, { spec, app: tool, name: nice(spec), account, free: !!log?.free, quota: log?.quota?.[provider(tool, m.id)] ?? null, off: !log || log.state === 'missing', ...(ADAPTERS[tool].api ? { api: true } : {}), effort: m.first, efforts: m.efforts.map((e) => ({ id: e, spec: member(tool, account, m.id, e) })) }); } return l.get(key); };
  const log = (t, a) => t?.logins.find((x) => x.account === a); for (const t of found.filter((x) => x.found && (x.api || APPS.includes(x.tool)))) for (const a of logins(t).filter((x) => x.login === 'ok' && !x.sameAs)) for (const m of catalog(t.tool, t.models || []).filter((x) => x.on)) put(t.tool, a.id, m, log(t, a.id));
  for (const x of more) { const p = part(x), t = found.find((y) => y.tool === p.tool), m = catalog(p.tool, t?.models || []).find((y) => y.id === p.id) || { id: p.id, efforts: ADAPTERS[p.tool].efforts, first: p.effort }, o = put(p.tool, p.account, m, log(t, p.account)), spec = parseSpec(x).spec; if (o.spec !== spec && !o.efforts.some((e) => e.spec === spec)) o.efforts.push({ id: p.effort, spec }); }
  return [...l.values()];
}
// Asking every tool takes several seconds: what was found last time is shown at once (names already masked), and looked up again behind it. After a login always fresh.
const SEEN = () => path.join(home(), 'found.json'); let asking = null;
// also called by "start", so that the window opens with the accounts at once
export const seen = (l, since = Date.now()) => { const at = Date.now(), old = readJson(SEEN()), was = old?.found || [], out = old?.out || {}, m = l.filter((t) => !t.api).map((t) => { const logins = t.logins.map((x) => (out[`${t.tool}@${x.account}`] > since ? { ...x, state: 'missing', who: '', quota: null } : x)).map((x) => (x.state === 'unknown' && was.find((y) => y.tool === t.tool)?.logins.find((y) => y.account === x.account && y.state === 'ok')) || { ...x, who: mask(x.who) }); return { ...t, logins, login: logins.some((x) => x.state === 'ok') ? 'ok' : t.login }; }); writeJson(SEEN(), { at, for: JSON.stringify(accounts()).length, found: m, out }); return m; };
// after signing out: what was known about this login must not come back when the next look gets no answer
export const forget = (tool, account) => updateJson(SEEN(), {}, (o) => { o.found ||= []; (o.out ||= {})[`${tool}@${account || ''}`] = Date.now();      /* a look that began before this moment does not count for this login */
  const t = o.found.find((x) => x.tool === tool), l = t?.logins.find((x) => x.account === (account || '')); if (l) { Object.assign(l, { state: 'missing', who: '', quota: null }); t.login = t.logins.some((x) => x.state === 'ok') ? 'ok' : 'missing'; } });
const look = (since = Date.now()) => (asking ||= detect().then((l) => seen(l, since)).finally(() => { asking = null; }));
export async function tools(fresh) { const o = readJson(SEEN()), ok = !fresh && o && Date.now() - o.at < (o.found.some((t) => t.login === 'unknown') ? 10000 : 12 * 3600000) && o.for === JSON.stringify(accounts()).length; if (!ok) return look(); if (Date.now() - o.at > 60000) look().catch(() => {}); return o.found; }
export async function state(ctx) {
  const found = [...await tools(ctx.fresh?.()), ...await apiTools()], teams = Object.fromEntries(APPS.map((a) => [a, (ctx.root && findTeam(ctx.root, a)) || (defaultTeam(a)?.shared === false ? defaultTeam(a) : null)])), first = (r) => (r?.[0] || []).map((s) => parseSpec(s).spec), flat = (t) => Object.fromEntries(Object.keys(ROLES).map((r) => [r, first(t.roles[r])]));
  const people = peopleOf(found, Object.values(teams).filter(Boolean).flatMap((t) => Object.values(flat(t)).flat())), near = (s) => { const w = parseSpec(s).spec; return people.some((x) => x.spec === w || x.efforts.some((e) => e.spec === w)) ? w : null; }, only = (o) => Object.fromEntries(Object.entries(o).map(([r, l]) => [r, [...new Set(l.map(near).filter(Boolean))]]));
  return { here: APPS.includes(ctx.here) ? ctx.here : null, project: ctx.root ? { name: path.basename(ctx.root), fresh: !!ctx.newHistory?.() } : null, roles: SHOW, people, secrets: ctx.secrets || [], presets: PRESETS.map(({ id, name, keys }) => ({ id, name, keys })),
    services: found.filter((t) => t.api).map((t) => ({ id: t.tool, name: t.name, company: t.name, url: services()[t.tool].url, login: t.login, catalog: catalog(t.tool, t.models).map((m) => ({ id: m.id, name: nice(member(t.tool, '', m.id, '')), on: m.on })) })),
    apps: APPS.filter((id) => id !== 'gemini' || ctx.here === id || teams[id] || found.find((x) => x.tool === id)?.login === 'ok').map((id) => { const t = found.find((x) => x.tool === id), ls = t.found ? logins(t) : [], s = t.found ? suggest(found, null, id) : null; return { id, name: id === 'codex' ? 'Codex' : id === 'agy' ? 'Antigravity' : ADAPTERS[id].name, company: COMPANY[id], found: t.found, login: ls.some((l) => l.login === 'ok') ? 'ok' : ls.some((l) => l.login === 'unknown') ? 'unknown' : 'missing', free: ls.length > 0 && ls.every((l) => l.free), accounts: ls.map(({ quota, ...x }) => x), models: [...new Set(people.filter((p) => p.app === id).map((p) => p.name))], catalog: t.found ? catalog(id, t.models || []).map((m) => ({ id: m.id, name: nice(member(id, '', m.id, '')), on: m.on })) : [], canAdd: t.found && ADAPTERS[id].signin.length > 0, team: teams[id] ? { roles: flat(teams[id]), follows: !ctx.root || !!teams[id].follow } : null, suggestion: s ? only(flat({ roles: s })) : null }; }) };
}

// what the person chose -> a complete team. Nobody else gets in: empty roles and stand-ins are filled only with people chosen here, also when an older team had more.
export function complete(app, roles) {
  const r = Object.fromEntries(Object.keys(ROLES).map((x) => [x, [...new Set((roles?.[x] || []).map((s) => parseSpec(String(s)).spec))]])); for (const s of SHOW) if (s.need && !r[s.id].length) fail(`nobody is chosen for "${s.id}"`); for (const s of SHOW) if (!s.many && r[s.id].length > 1) fail(`only one for "${s.id}"`);
  const fill = { tester: r.worker[0], referee: r.auditor[0], architect: r.auditor[0], researcher: r.worker[0] }, stand = { worker: [], tester: r.worker, auditor: [], referee: r.auditor, architect: r.auditor, researcher: r.worker }; for (const [x, s] of Object.entries(fill)) if (!r[x].length) r[x] = [s];
  return Object.fromEntries(Object.entries(r).map(([x, l]) => [x, [l, ...stand[x].filter((s) => !l.includes(s)).map((s) => [s])]]));
}
export function save(ctx, o) {
  if (!APPS.includes(o?.app)) fail('unknown app'); o.where ||= 'everywhere'; if (!['everywhere', 'project'].includes(o.where)) fail('where: everywhere or project'); if (o.where === 'project' && !ctx.root) fail('there is no open project');
  const before = (ctx.root && findTeam(ctx.root, o.app)) || defaultTeam(o.app), old = Object.fromEntries(Object.entries(before?.roles || {}).map(([r, g]) => [r, g.flat()])), roles = Object.fromEntries(Object.entries(complete(o.app, o.roles)).map(([r, g]) => [r, g.map((l) => l.map((s) => old[r]?.find((x) => parseSpec(x).spec === s) || s))])),      /* "*2" (two agents of one member) was chosen in the chat: kept */
    n = Math.min(8, slotsOf(roles.worker[0])), tools = [...new Set(Object.values(roles).flat(2).map((s) => parseSpec(s).tool))].filter((x) => x !== o.app);
  if (ctx.root) {
    const open = tools.filter((x) => !(before?.share || []).includes(x) || !findTeam(ctx.root, o.app)); if (open.length && o.share !== true) fail(`the person has not agreed that files of this project go to ${open.map(companyOf).join(', ')}`);
    ctx.prepare(o.app, { roles, maxParallel: n, follow: o.where === 'everywhere', share: tools });
  }
  if (o.where === 'everywhere') writeJson(defaultFile(o.app), { roles, maxParallel: n }); return { ok: true };
}

// what is going on in the projects of this computer, newest first
export function runs(ctx) {
  const l = []; for (const root of [...new Set([ctx.root, ...readJson(path.join(home(), 'projects.json'), { list: [] }).list])].filter((x) => x && fs.existsSync(path.join(x, '.ekip', 'runs')))) {
    let all; try { all = allRuns(root); } catch { continue; } const by = (r) => r.target && all.find((x) => x.name === r.target), at = (r) => Date.parse(r.ended || r.started) || 0, busy = all.filter((r) => r.state === 'running'), one = (r, now, specs) => l.push({ project: path.basename(root), app: r.lead, task: r.name, now, specs: specs.map((s) => parseSpec(s).spec), at: at(r) });
    for (const r of busy.filter((x) => !x.target)) one(r, 'work', [r.spec]); for (const t of new Set(busy.map(by).filter(Boolean))) one(t, 'check', busy.filter((x) => x.target === t.name).map((x) => x.spec));
    for (const r of all.filter((x) => x.write && x.state === 'done' && !x.merged && !busy.some((b) => b.target === x.name))) { if (r.trying && Date.now() - r.trying < 180000) one(r, 'try', []); else if (r.ready && r.ready === r.commit && Date.now() - at(r) < 6 * 3600000) one(r, 'done', []); }
  } const rank = { work: 0, check: 0, try: 0, done: 1 }; return l.sort((a, b) => rank[a.now] - rank[b.now] || b.at - a.at).slice(0, 12).map(({ at, ...x }) => x);
}

export const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 30"><g fill="#ff9248"><circle cx="7" cy="12" r="4"/><path d="M0 26c0-5 3-8 7-8s7 3 7 8z"/></g><g fill="#3fd39b"><circle cx="23" cy="12" r="4"/><path d="M16 26c0-5 3-8 7-8s7 3 7 8z"/></g><path d="M5.500 29c0-7 4-11 9.500-11s9.500 4 9.500 11z" fill="#62a8ff" stroke="#1a1338" stroke-width="1.500"/><circle cx="15" cy="10.500" r="5.600" fill="#62a8ff" stroke="#1a1338" stroke-width="1.500"/></svg>';
// Sits in the corner near the clock, where the icon is; keeps the program alive while the window is open.
// The early pulse tells a reload from a closed window; a page without its program is useless and closes itself.
const EXTRA = "(()=>{let n=0;const t=()=>fetch('/api/pulse',{headers:{'x-ekip':'1'}}).then(()=>{n=0},()=>{if(++n>1)close()});setTimeout(t,1500);setInterval(t,4000);addEventListener('pagehide',()=>navigator.sendBeacon('/api/bye'));if(matchMedia('(display-mode: standalone)').matches||!window.menubar.visible)try{moveTo(screen.availLeft+screen.availWidth-outerWidth-12,screen.availTop+screen.availHeight-outerHeight-12)}catch{}})()";
const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
export function server(ctx) {
  const key = crypto.randomBytes(24).toString('hex'), cookie = crypto.randomBytes(24).toString('hex'), name = `ekip${crypto.randomBytes(3).toString('hex')}`, z = { key, last: Date.now(), bye: 0, opened: false }; let used = false, cache = null;
  z.http = http.createServer(async (q, r) => {
    const head = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cross-origin-resource-policy': 'same-origin' }, send = (c, t, type = 'text/plain; charset=utf-8', h = {}) => { r.writeHead(c, { ...head, 'content-type': type, ...h }); r.end(t); }, json = (c, o) => send(c, JSON.stringify(o), 'application/json');
    try {
      const host = `127.0.0.1:${z.http.address().port}`; if (q.headers.host !== host) return send(403, '403'); const u = new URL(q.url, `http://${host}`), site = q.headers['sec-fetch-site'], mine = (q.headers.cookie || '').split(/;\s*/).some((c) => c.startsWith(`${name}=`) && same(c.slice(name.length + 1), cookie));
      if (u.pathname === '/' && u.searchParams.has('k')) { if (used || !same(u.searchParams.get('k'), key)) return send(403, '403'); used = true; return send(302, '', 'text/plain', { location: '/', 'set-cookie': `${name}=${cookie}; HttpOnly; SameSite=Strict; Path=/` }); }
      if (!mine) return u.pathname === '/' && used && site === 'none' ? send(403, 'This address works only once. Open the panel again from the icon or the chat.') : send(403, '403'); z.last = Date.now();
      if (q.method === 'GET' && u.pathname === '/') { z.opened = true; z.bye = 0; const n = crypto.randomBytes(12).toString('base64'); return send(200, fs.readFileSync(PAGE, 'utf8').replace('<head>', '<head><link rel="icon" href="/icon.svg">').replace(/<script>/g, `<script nonce="${n}">`).replace('</body>', `<script nonce="${n}">${EXTRA}</script></body>`), 'text/html; charset=utf-8', { 'content-security-policy': `default-src 'none'; script-src 'nonce-${n}'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` }); }
      if (q.method === 'GET' && u.pathname === '/icon.svg') return send(200, ICON, 'image/svg+xml'); if (q.method === 'POST' && u.pathname === '/api/bye' && (!q.headers.origin || q.headers.origin === `http://${host}`)) { z.bye = Date.now(); return send(204, ''); }
      if (!u.pathname.startsWith('/api/')) return send(404, '404'); if (q.headers['x-ekip'] !== '1' || (site && site !== 'same-origin') || (q.headers.origin && q.headers.origin !== `http://${host}`)) return json(403, { error: '403' });
      let b = ''; for await (const d of q) { b += d; if (b.length > 20000) return json(413, { error: '413' }); } const body = () => { try { return JSON.parse(b); } catch { fail('no valid request'); } };
      if (q.method === 'GET') { if (u.pathname === '/api/pulse') return json(200, { ok: true }); if (u.pathname === '/api/runs') return json(200, { runs: runs(ctx) }); if (u.pathname === '/api/state') { cache ||= state(ctx).finally(() => { cache = null; }); return json(200, await cache); } }
      if (q.method === 'POST' && u.pathname === '/api/team') { const o = save(ctx, body()); z.saved = true; ctx.saved?.(); return json(200, o); } if (q.method === 'POST' && /^\/api\/service(\/(refresh|remove))?$/.test(u.pathname)) { const o = body() || {}, own = (id) => !!ADAPTERS[id] && !ADAPTERS[id].api; if (u.pathname === '/api/service/refresh') await refreshService(String(o.id)); else if (u.pathname === '/api/service/remove') ctx.dropService(String(o.id)); else return json(200, { ok: true, id: o.id ? await changeKey(String(o.id), o.key) : await addService(o, own) }); return json(200, { ok: true }); }
      if (q.method === 'POST' && u.pathname === '/api/models') { const o = body() || {}, t = (await apiTools()).find((x) => x.tool === o.app); if (t) { if (!Array.isArray(o.on)) fail('no valid request'); chooseModels(t.tool, t.models, o.on.map(String)); return json(200, { ok: true }); } }
      if (q.method !== 'POST' || !['/api/login', '/api/logout', '/api/account', '/api/models'].includes(u.pathname)) return json(404, { error: '404' }); const o = body(); if (!APPS.includes(o?.app) || (o.account && accounts()[o.account]?.tool !== o.app)) fail('unknown account');
      if (u.pathname === '/api/models') { const t = (await tools()).find((x) => x.tool === o.app); if (!Array.isArray(o.on)) fail('no valid request'); chooseModels(o.app, t?.models || [], o.on.map(String)); return json(200, { ok: true }); }
      z.login = Date.now(); if (u.pathname === '/api/account') return json(200, { ok: true, account: await ctx.add(o.app) }); if (u.pathname === '/api/login') await ctx.login(o.app, o.account || null); else await ctx.logout(o.app, o.account || null); return json(200, { ok: true });
    } catch (e) { json(e instanceof UserError ? 400 : 500, { error: e instanceof UserError ? e.message : 'something went wrong, please try again', ...(e.code && e instanceof UserError ? { code: e.code } : {}) }); if (!(e instanceof UserError)) ctx.log?.(e); }
  }); return z;
}

// The detached process behind one window. It alone starts and ends its browser: nobody ever kills a process by a number from a file (after a crash that number can belong to another program).
// panel.json says who is in charge: another id or no file = this one ends. beat = it is alive.
export async function keep(ctx) {
  const z = server(ctx), id = ctx.id, save = (x) => updateJson(FILE(), {}, (o) => { if (o.id === id) Object.assign(o, x); }); ctx.fresh = () => z.login && Date.now() - z.login < 200000; ctx.saved = () => save({ saved: Date.now() }); await new Promise((ok) => z.http.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${z.http.address().port}/?k=${z.key}`, bin = ctx.window && findBrowser(); let w = null; if (!ctx.window) save({ url }); else if (!bin) ctx.openUrl(url);
  else { w = spawn(bin, [`--app=${url}`, '--window-size=446,760', `--user-data-dir=${path.join(home(), 'panel-window')}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', ...(WIN ? [] : ['--password-store=basic'])], { stdio: 'ignore', detached: !WIN }); w.on('error', () => { w = null; ctx.openUrl(url); }); }
  if (w) await sleep(150); save({ ready: true, own: !!w, beat: Date.now() }); const t0 = Date.now(), end = () => { save({ closed: Date.now() }); if (w && w.exitCode === null) killTree(w.pid); process.exit(0); };
  for (let n = 1; ; n++) { await sleep(500); const now = Date.now(); if (z.opened ? (z.bye && now - z.bye > 4000 && z.last <= z.bye + 300) || now - z.last > 120000 : now - t0 > 90000) end(); const o = readJson(FILE(), {}); if (o.id !== id) { if (w && w.exitCode === null) killTree(w.pid); process.exit(0); } if (n % 8 === 0) save({ beat: now }); }
}
const beats = (o) => !!o.ready && !o.closed && Date.now() - o.beat < 20000;
export const live = () => { const o = readJson(FILE(), {}); return beats(o) ? o : null; };
export function close() { const was = !!live(); updateJson(FILE(), {}, (o) => { for (const k of Object.keys(o)) delete o[k]; }); return was; }
export async function open(root, here) {
  if (close()) await sleep(700); if (!WIN) try { fs.chmodSync(home(), 0o700); } catch {} const id = crypto.randomBytes(6).toString('hex'); writeJson(FILE(), { id, root, here, window: true }); spawn(process.execPath, [process.argv[1], '_panel', id], { cwd: root || home(), detached: true, stdio: 'ignore', windowsHide: true }).unref();
  for (const t = Date.now() + 15000; ;) { const o = readJson(FILE(), {}); if (o.ready) return { id, own: o.own }; if (Date.now() > t) fail('the panel did not start'); await sleep(60); }
}
// waits until the person has saved a team or closed the window
export async function wait(id, seconds) { for (const t = Date.now() + seconds * 1000; Date.now() < t;) { const o = readJson(FILE(), {}); if (o.id !== id) return 'closed'; if (o.saved) return 'saved'; if (!beats(o)) return 'closed'; await sleep(500); } return 'open'; }
