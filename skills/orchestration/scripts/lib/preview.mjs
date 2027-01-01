// Shows a result running, on this computer only: a small file server for plain pages, or the project's own "dev" / "start" command. A finished task runs in a clean copy of its commit, never in the person's folder.
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import net from 'node:net'; import os from 'node:os'; import { spawn } from 'node:child_process';
import { git, home, sha1, readJson, writeJson, killTree, alive, sleep, fail, cut, gitMust } from './util.mjs'; import { dropWorktree, excerpt, shell, atCommit } from './gate.mjs'; import { secretName, lend, masker, secretsIn, outsideGit } from './secrets.mjs';
import { drive, findBrowser, has as contains, proves } from './browser.mjs';
const MINUTES = 60, file = (root, key) => path.join(root, '.ekip', 'try', `${key}.json`), HERE = 'project';      // HERE: the person's folder as it is now
const keyOf = (name) => name || HERE, picture = (root, name) => path.join(root, '.ekip', 'try', `${keyOf(name)}.png`);

// how can this project be looked at?   { kind: 'command', cmd } | { kind: 'pages', at }
export function wayOf(dir, files, o = {}) {
  if (o.serve) return { kind: 'command', cmd: o.serve }; let s = {}; try { s = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).scripts || {}; } catch {}
  const has = (f) => fs.existsSync(path.join(dir, f)), pm = has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : 'npm', run = (n) => ({ kind: 'command', cmd: `${pm} run ${n}`, needs: !has('node_modules') && /"(dev)?[dD]ependencies"\s*:\s*\{\s*"/.test(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) });
  if (o.page) { const at = path.posix.normalize(o.page.replace(/\\/g, '/').replace(/^\/+/, '')); if (at.startsWith('..') || /^[a-z]:/i.test(at) || !has(at)) fail(`--page ${o.page}: no such file in this project`); return { kind: 'pages', at }; } if (s.dev) return run('dev'); if (s.start) return run('start');
  const at = files.filter((f) => /(^|\/)index\.html?$/i.test(f) && !/(^|\/)(node_modules|coverage|test|tests|vendor)\//.test(f)).sort((a, b) => a.split('/').length - b.split('/').length || a.length - b.length)[0]; return at ? { kind: 'pages', at } : null;
}

const MIME = { html: 'text/html', htm: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', txt: 'text/plain', md: 'text/plain', xml: 'text/xml', wasm: 'application/wasm', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav', pdf: 'application/pdf', webmanifest: 'application/manifest+json' };
function pages(base) {      // only files below base, no hidden ones, no password files, and only for this computer (Host: a strange web page must not read it)
  const real = fs.realpathSync.native(base), hidden = (rel) => rel.split(/[\\/]/).some((x) => x.startsWith('.') || /[. ]$|:/.test(x)) || secretName(rel); return http.createServer((q, r) => {
    const no = (c) => { r.writeHead(c, { 'content-type': 'text/plain' }); r.end(String(c)); }; if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(q.headers.host || '')) return no(403); if (!['GET', 'HEAD'].includes(q.method)) return no(405); if (/^(cross|same)-site$/.test(q.headers['sec-fetch-site'] || '') && q.headers['sec-fetch-mode'] !== 'navigate') return no(403);      // another page may link here, but not load files from here
    let p; try { p = decodeURIComponent(new URL(q.url, 'http://x').pathname); } catch { return no(400); } const rel = p.replace(/^\/+/, ''); if (p.includes('\0') || p.includes('\\') || (rel && hidden(rel.replace(/\/$/, '')))) return no(404);
    let f = path.join(real, rel); try { if (fs.statSync(f).isDirectory()) { if (!p.endsWith('/')) { r.writeHead(302, { location: `${encodeURI(p)}/` }); return r.end(); } f = path.join(f, fs.existsSync(path.join(f, 'index.html')) ? 'index.html' : 'index.htm'); } const t = fs.realpathSync.native(f), out = path.relative(real, t); /* the name of the file itself: a link or a short Windows name (ENV~1) can point to a hidden one */ if (hidden(out.replace(/(^|[\\/])node_modules[\\/]\.pnpm[\\/]/g, '$1')) || out.startsWith('..') || path.isAbsolute(out) || !fs.statSync(t).isFile()) return no(404);
      const type = MIME[path.extname(t).slice(1).toLowerCase()] || 'application/octet-stream'; r.writeHead(200, { 'content-type': /^text|javascript|json/.test(type) ? `${type}; charset=utf-8` : type, 'content-length': fs.statSync(t).size, 'cache-control': 'no-store', 'cross-origin-resource-policy': 'same-origin' }); if (q.method === 'HEAD') r.end(); else fs.createReadStream(t).on('error', () => r.destroy()).pipe(r); } catch { no(404); }
  });
}
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const answers = (url) => new Promise((ok) => { const r = http.get(url, { timeout: 2000 }, (x) => { x.resume(); ok(true); }); r.on('error', () => ok(false)); r.on('timeout', () => { r.destroy(); ok(false); }); });

// the detached process that keeps one preview alive
export async function serve(root, key) {
  const f = file(root, key), o = readJson(f), save = (x) => { const now = readJson(f); if (now?.id === o.id) writeJson(f, Object.assign(now, x)); }, mine = () => { try { return readJson(f)?.id === o.id; } catch { return true; } }; let c = null, out = '', server = null; save({ pid: process.pid });
  const end = (why) => { killTree(c?.pid); server?.close(); if (why) save({ failed: why }); if (o.copy) dropWorktree(root, o.dir); process.exit(0); }, until = Date.now() + o.minutes * 60000;
  if (o.way.kind === 'pages') { server = pages(path.join(o.dir, path.dirname(o.way.at))); server.on('error', (e) => end(e.message)); server.listen(0, '127.0.0.1', () => { const b = path.basename(o.way.at); save({ url: `http://127.0.0.1:${server.address().port}/${/^index\.html?$/i.test(b) ? '' : encodeURIComponent(b)}` }); }); }
  else {
    const mask = masker(o.dir, secretsIn([...git(o.dir, ['ls-files']).lines, ...(o.mask || [])])), port = await freePort(), add = (d) => { out = (out + d).slice(-20000); }; c = spawn(o.way.cmd, { cwd: o.dir, shell: true, windowsHide: true, detached: process.platform !== 'win32', env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', HOSTNAME: '127.0.0.1', BROWSER: 'none', NO_COLOR: '1', FORCE_COLOR: '0' }, stdio: ['ignore', 'pipe', 'pipe'] }); save({ child: c.pid });
    c.stdout.on('data', add); c.stderr.on('data', add); c.on('error', (e) => end(e.message)); c.on('exit', (code) => end(`"${o.way.cmd}" ended (exit ${code}) without showing a page:\n    ${excerpt(mask(out), 10).join('\n    ')}`));
    for (const t = Date.now() + 90000; ;) { const u = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::\d+)?[^\s'"]*/.exec(out.replace(/\x1b\[[0-9;]*m/g, ''))?.[0].replace('0.0.0.0', 'localhost').replace('[::]', 'localhost'), l = [u, `http://localhost:${port}/`].filter((x) => x && !x.startsWith('https')); let ok = null; for (const x of l) if (await answers(x)) { ok = x; break; } if (ok) { await sleep(800); /* its port may belong to another program: then ours ends now (see "exit") */ let open = false; for (const a of Object.values(os.networkInterfaces()).flat().filter((x) => x.family === 'IPv4' && !x.internal).slice(0, 4)) open ||= await answers(`http://${a.address}:${new URL(ok).port || 80}/`); save({ url: ok, open }); break; } /* open: the program of the project listens to the whole network, we cannot change that, only say it */ if (Date.now() > t) end(`"${o.way.cmd}" shows no page after 90 seconds:\n    ${excerpt(mask(out), 10).join('\n    ')}`); await sleep(400); }
  }
  for (;;) { await sleep(1500); if (Date.now() > until || !mine()) end(); }
}
export function live(root, name, sha) { const o = readJson(file(root, keyOf(name))); return o?.url && alive(o.pid) && Date.now() < o.until && (!sha || o.sha === sha) ? o : null; }
export const where = (o) => (o.open ? 'WARNING: this program answers to the whole network, other devices can open it too; it ends after about an hour' : 'only on this computer, for about an hour');
export function stop(root, name) {
  const f = file(root, keyOf(name)), o = readJson(f); if (!o) return false; fs.rmSync(f, { force: true });      // without its file the process ends by itself; the two lines below only make it quick
  if (o.pid && alive(o.pid) && Date.now() < o.until) { killTree(o.child); killTree(o.pid); } if (o.copy && fs.existsSync(o.dir)) try { dropWorktree(root, o.dir); } catch {} return true;
}
export async function start(root, name, sha, way, link) {
  const have = live(root, name, sha); if (have && JSON.stringify(have.way) === JSON.stringify(way) && way.kind === 'pages') return have; /* the project's own program starts fresh each time */ stop(root, name); const key = keyOf(name), copy = !!name; let dir = root, lent = [];
  if (way.needs) fail(`the packages of this project are not installed yet, "${way.cmd}" cannot run. Ask the person, then install them in the project folder (npm install)`);
  if (copy) { dir = path.join(home(), 'wt', `${path.basename(root).replace(/[^\w-]/g, '_').slice(0, 20)}-${sha1(root).slice(0, 6)}`, `${key}--try`); if (fs.existsSync(dir)) dropWorktree(root, dir); fs.mkdirSync(path.dirname(dir), { recursive: true }); git(root, ['worktree', 'prune']); gitMust(root, ['worktree', 'add', '--quiet', '--detach', dir, sha], 'worktree'); link(root, dir); lent = lend(root, dir); }
  const f = file(root, key), id = sha1(`${Date.now()}${Math.random()}`).slice(0, 12); writeJson(f, { id, key, sha, dir, copy, lent, mask: copy ? lent : outsideGit(root), way, minutes: MINUTES, until: Date.now() + MINUTES * 60000 }); spawn(process.execPath, [process.argv[1], '_serve', root, key], { cwd: root, detached: true, stdio: 'ignore', windowsHide: true }).unref();
  for (const t = Date.now() + 100000; Date.now() < t;) { const o = readJson(f); if (o?.url) return o; if (o?.failed) { stop(root, name); return o; } await sleep(200); } stop(root, name); return { failed: 'it did not start' };
}

// Tries a result the way the plan says. plan: { steps, cmd, serve, page }   -> what really happened; "proof" only when something was looked for and found
export async function attempt(root, name, sha, plan, link, minutes) {
  const steps = plan.steps || [], at = new Date().toISOString(), look = (ok) => ok && proves(steps); fs.mkdirSync(path.join(root, '.ekip', 'try'), { recursive: true });
  if (plan.cmd) {      // a program without pages: run it, read what it prints
    if (steps.some((s) => !['see', 'gone'].includes(s.what))) fail('with --cmd only the steps "see" and "gone" make sense');
    const go = async (d, lent) => { const r = await shell(plan.cmd, d, minutes), out = r.out.replace(/\x1b\[[0-9;]*m/g, '').replace(/\s+/g, ' '), mask = masker(d, [...secretsIn(git(d, ['ls-files']).lines), ...(lent || [])]), done = []; for (const s of steps) { const hit = contains(out, s.a), ok = s.what === 'see' ? hit : !hit; done.push({ step: s.text, ok, ...(ok ? {} : { why: s.what === 'see' ? `not in the output. It prints: ${cut(mask(out), 300) || '(nothing)'}` : 'it is in the output' }) }); if (!ok) break; } const ok = !r.code && done.every((x) => x.ok); return { ok, proof: look(ok), how: `"${plan.cmd}" was run`, done, errors: r.code ? [`it ended with exit ${r.code}: ${excerpt(mask(r.out), 6).join(' | ')}`] : [], notes: [], out: cut(mask(out), 400) }; };
    const z = name ? await atCommit(root, sha, link, go) : await go(root, outsideGit(root)); return z.error ? { ok: false, proof: false, sha, at, how: 'it could not be started', done: [], errors: [cut(z.error, 300)], notes: [] } : { sha, at, ...z };
  }
  const dir0 = root, files = name ? git(root, ['ls-tree', '-r', '--name-only', sha]).lines : git(root, ['ls-files', '-co', '--exclude-standard']).lines; let way;
  if (name) { const pkg = git(root, ['show', `${sha}:package.json`]); way = pkg.ok || plan.serve || plan.page ? null : wayOf(path.join(root, '.ekip', 'none'), files, plan); way ||= await atCommit(root, sha, link, (d) => wayOf(d, files, plan)); } else way = wayOf(dir0, files, plan);
  if (way?.error) fail(way.error); if (!way || (plan.light && way.kind !== 'pages')) /* light: only a look at plain pages, nothing is started for it */ return null; const p = await start(root, name, sha, way, link); if (p.failed) return { sha, at, ok: false, proof: false, how: 'it could not be started', done: [], errors: [p.failed], notes: [], way };
  const shot = picture(root, name); fs.rmSync(shot, { force: true }); const z = await drive({ url: p.url, steps, shot }), mask = masker(p.dir, [...secretsIn(git(p.dir, ['ls-files']).lines), ...(name ? p.lent : outsideGit(root))]); if (!z) return { sha, at, ok: !steps.length, proof: false, how: 'nobody has opened it: no Chrome or Edge was found on this computer', done: [], errors: [], notes: [], open: p.open, url: p.url, way, blind: true };
  return { sha, at, ok: z.ok, proof: look(z.ok), how: `opened in ${z.browser || 'a browser'}`, done: z.done.map((x) => (x.why ? { ...x, why: mask(x.why) } : x)), errors: z.errors.map(mask), notes: z.notes.map(mask), open: p.open, url: p.url, shot: z.shot, way };
}
export { findBrowser };
