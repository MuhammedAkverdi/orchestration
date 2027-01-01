// Files that may hold passwords or keys never get into the folder of an agent. This guards against accidents:
// an agent that searches the computer on purpose, or the git history, is not stopped by it.
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { git, gitMust, fail, inScope, sha1, writeText } from './util.mjs';

export function secretName(f) {
  const p = f.replace(/\\/g, '/').toLowerCase(), b = p.split('/').at(-1); if (/[._-](example|sample|template|dist|defaults?|schema)$|[._-](example|sample|template)\.[a-z]+$/.test(b)) return false;
  return /^\.env(\..+)?$|\.env$|^\.envrc$/.test(b) || /\.(pem|key|p12|pfx|jks|keystore|kdbx|ppk)$/.test(b) || /^id_(rsa|dsa|ecdsa|ed25519)$/.test(b) || /^[._]?(netrc|pgpass|pypirc|git-credentials|htpasswd)$|^\.npmrc$|^\.dockerconfigjson$/.test(b)
    || /^(client_secret.*|service[-_]?account.*|credentials|.*firebase-adminsdk.*)\.json$/.test(b) || /^(secrets?|credentials)\.(json|ya?ml|toml|ini|txt)$/.test(b) || /(^|\/)\.(aws|ssh|gnupg)\/|(^|\/)\.(kube|docker)\/config(\.json)?$/.test(p)
    || /^kubeconfig(\.ya?ml)?$|\.kubeconfig$|\.tfvars(\.json)?$|^google-services\.json$|^googleservice-info\.plist$/.test(b) || (/^(auth|token)\.json$/.test(b) && !/(^|\/)(locales?|i18n|l10n|lang(uage)?s?|translations?|messages|schemas?)\//.test(p));      // auth.json is also the usual name of a translation file
}
export const secretsIn = (files, visible = []) => files.filter((f) => secretName(f) && !inScope(f, visible));
// the same pattern for git grep -E and for JavaScript: only shapes that are almost surely real keys
const KEY = ['-----BEGIN [A-Z ]*PRIVATE KEY-----', 'AKIA[0-9A-Z]{16}', 'gh[pousr]_[A-Za-z0-9]{36}', 'github_pat_[A-Za-z0-9_]{60}', 'sk-(ant-|proj-)?[A-Za-z0-9_-]{32}', '[sr]k_live_[0-9a-zA-Z]{20}', 'AIza[0-9A-Za-z_-]{35}', 'xox[abprs]-[0-9A-Za-z-]{20}', 'npm_[A-Za-z0-9]{36}'].join('|');
// places that look like a key: { at: "file:line", id: file + fingerprint of that line }. The key itself is never printed or stored; a yes counts for exactly this line, not for the next key in the same file
const found = (f, n, text) => ({ at: `${f}:${n}`, id: `${f}#${sha1(text.trim()).slice(0, 12)}` });
export function keysAt(root, sha, visible = []) {
  const r = git(root, ['grep', '-nIE', '-e', KEY, sha, '--']); if (!r.ok && r.code !== 1) fail(`cannot look for passwords in the project: ${r.err}`);
  return r.lines.map((l) => /^[^:]+:(.+?):(\d+):(.*?)\r?$/.exec(l)).filter(Boolean).filter((m) => !secretsIn([m[1]], visible).length).map((m) => found(m[1], m[2], m[3]));
}
export function keysInFiles(dir, files) {
  const l = []; for (const f of files) try { if (secretName(f) || fs.statSync(path.join(dir, f)).size > 1e6) continue; const t = fs.readFileSync(path.join(dir, f), 'utf8'); if (t.includes('\0')) continue; const re = new RegExp(KEY); if (re.test(t)) t.split('\n').forEach((x, i) => re.test(x) && l.push(found(f, i + 1, x))); } catch {} return l;
}

// take them out of an agent's folder; git is told not to miss them, so they are neither committed nor deleted in the project
export function hide(dir, visible) {
  const l = secretsIn(git(dir, ['ls-files', '-z']).out.split('\0').filter(Boolean), visible); if (!l.length) return l;
  gitMust(dir, ['update-index', '-z', '--skip-worktree', '--stdin'], 'hiding secret files', { input: l.join('\0') + '\0' }); for (const f of l) fs.rmSync(path.join(dir, f), { force: true }); return l;
}
// the program's own checks run after the agent has ended: they may need the files
export function show(dir, l) { if (l.length) git(dir, ['checkout', '--ignore-skip-worktree-bits', '--', ...l.map((f) => `:(literal)${f}`)]); }

// those that are not in git (the usual .env): a fresh copy of the project does not have them, and the person's own tests would fail there
export const outsideGit = (root) => secretsIn([...new Set([['-i', '--directory'], []].flatMap((x) => git(root, ['ls-files', '-o', ...x, '--exclude-standard', '-z']).out.split('\0')))].filter((f) => f && !f.endsWith('/')));
export function lend(root, dir) { const l = []; for (const f of outsideGit(root)) try { const to = path.join(dir, f); if (fs.existsSync(to)) continue; fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(path.join(root, f), to); l.push(f); } catch {} return l; }
export const takeBack = (dir, l) => { for (const f of l) try { fs.rmSync(path.join(dir, f), { force: true, maxRetries: 5, retryDelay: 100 }); } catch {} };
// Variables of the person's computer that hold passwords or keys: by name, or because the value looks like a key. PWD is a folder; a proxy address is needed to reach the internet.
const ENV = /SECRET|PASSWORD|PASSWD|PASSPHRASE|TOKEN$|APIKEY$|(^|_)(KEY|PAT|CREDENTIALS?)$|_(PASS|PWD|AUTH)$|_KEY_(ID|BASE64|JSON|PEM)$/i;
const secretVar = (n, v) => ENV.test(n) || (new RegExp(KEY).test(v || '') && !/_PROXY$/i.test(n));
// what an agent's tool gets: everything but those. keep = the names its own tool needs to sign in (adapters.mjs)
export function agentEnv(env, keep = []) {
  const out = {}, removed = [], stays = (n) => keep.some((k) => (k instanceof RegExp ? k.test(n) : k === n.toUpperCase()));
  for (const [n, v] of Object.entries(env)) if ((secretVar(n, v) || /^AWS_/i.test(n)) && !stays(n)) removed.push(n); else out[n] = v; return { env: out, removed: removed.sort() };
}
// a failing check may print what it read: the values of those files and variables (and anything that looks like a key) are blacked out before the text is stored, shown or given to an agent
export function masker(dir, files, env = process.env) {
  const v = new Set(Object.entries(env).filter(([n, x]) => x?.length >= 8 && secretVar(n, x)).map(([, x]) => x)); for (const f of files) try { for (const l of fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/)) { const x = l.trim(), m = /^[^=:]{1,80}[=:]\s*(.+?),?$/.exec(x); const bare = (s) => s?.trim().replace(/^["']|["']$/g, ''); for (const s of [bare(m?.[1]), bare(m?.[1].replace(/\s+#.*$/, '')), x.length >= 20 && x]) if (s && s.length >= 4 && !/^(true|false|null|none|test|info|debug|error|warn|admin|root|development|production|localhost)$/i.test(s)) v.add(s); } } catch {}
  const l = [...v].sort((a, b) => b.length - a.length), re = new RegExp(`-----BEGIN [A-Z ]*PRIVATE KEY-----[\\s\\S]*?(-----END [A-Z ]*-----|$)|${KEY.replace(/\{(\d+)\}/g, '{$1,}')}`, 'g');
  const word = (x) => new RegExp(`(?<!\\w)${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w)`, 'g'); return (t) => l.reduce((s, x) => (x.length < 6 ? s.replace(word(x), '[hidden]') : s.replaceAll(x, '[hidden]')), t).replace(re, '[hidden]');
}

const SKIP = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__', '.ekip']);
export function walk(dir) {      // files of a folder that is no git project yet
  const out = [], go = (d, rel) => { let l = []; try { l = fs.readdirSync(d, { withFileTypes: true }); } catch {} for (const e of l) { if (SKIP.has(e.name)) continue; const r = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) go(path.join(d, e.name), r); else if (e.isFile()) out.push(r); if (out.length > 20000) fail(`this folder holds more than 20000 files - probably not one project. Open the folder of the project itself: ${dir}`); } };
  go(dir, ''); return out;
}
// "Desktop" or the home folder is no project: a team would get everything in it
export function noProject(dir) { const h = os.homedir(), d = path.resolve(dir), same = (x) => path.relative(x, d) === ''; return path.dirname(d) === d || same(h) || ['Desktop', 'Documents', 'Downloads', 'OneDrive', 'OneDrive/Desktop', 'OneDrive/Documents'].some((x) => same(path.join(h, x))); }
const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };      // short names on Windows, /var on macOS
export const isTop = (dir) => { const t = git(dir, ['rev-parse', '--show-toplevel']); return t.ok && path.relative(real(t.out.trim()), real(dir)) === ''; };
// the first local commit of a folder, without the files that may hold secrets
export function firstCommit(dir, who) {
  if (!isTop(dir)) gitMust(dir, ['init', '-q'], 'init'); const files = walk(dir), sec = secretsIn(files), gi = path.join(dir, '.gitignore'), cur = fs.existsSync(gi) ? fs.readFileSync(gi, 'utf8') : '';
  const deps = ['node_modules', '.venv', 'venv', '__pycache__'].filter((d) => d === '__pycache__' ? files.some((f) => f.endsWith('.py')) : d === 'node_modules' && files.some((f) => /(^|\/)package\.json$/.test(f)) ? true : fs.existsSync(path.join(dir, d))).map((d) => `${d}/`);
  const add = [...deps, ...sec.map((f) => `/${f.replace(/[\\*?[\]!# ]/g, '\\$&')}`)].filter((x) => !cur.split(/\r?\n/).includes(x)); if (add.length) writeText(gi, `${cur ? cur.replace(/\n*$/, '\n') : ''}${add.join('\n')}\n`);
  gitMust(dir, ['add', '-A'], 'add'); const left = secretsIn(git(dir, ['ls-files', '-z']).out.split('\0').filter(Boolean)); if (left.length) gitMust(dir, ['rm', '-q', '--cached', '--', ...left.map((f) => `:(literal)${f}`)], 'rm');
  gitMust(dir, [...who(dir), 'commit', '-q', '--allow-empty', '-m', 'start'], 'commit'); return sec;
}
