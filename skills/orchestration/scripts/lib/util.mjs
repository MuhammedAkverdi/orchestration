// Shared helpers. Node >= 20, standard library only.
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import crypto from 'node:crypto';
import { spawnSync, spawn } from 'node:child_process';
export const WIN = process.platform === 'win32';
export class UserError extends Error {}                       // expected problem: print the message, no stack
export const fail = (m) => { throw new UserError(m); };
// Windows refuses to open a file in the moment when another process replaces it: that is no broken file, a moment later it is there
export const readJson = (f, d = null) => { for (let i = 0; ; i++) { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { if (e.code === 'ENOENT') return d; if (['EPERM', 'EACCES', 'EBUSY'].includes(e.code) && i < 40) { sleepSync(25); continue; } throw new UserError(`${f} is not readable JSON: ${e.message}`); } } };
export function writeText(f, t) { fs.mkdirSync(path.dirname(f), { recursive: true }); const tmp = `${f}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`; fs.writeFileSync(tmp, t);
  for (let i = 0; ; i++) { try { fs.renameSync(tmp, f); return; } catch (e) { if (i > 100) { fs.rmSync(tmp, { force: true }); throw e; } sleepSync(50); } } }      // Windows: a reader or a virus scanner may hold the file for a moment
export const writeJson = (f, o) => writeText(f, JSON.stringify(o, null, 2) + '\n');
// one writer at a time for a shared file (two agents may end at the same moment); a lock older than 20 s belongs to a dead process
export function locked(f, fn) {
  const l = `${f}.lock`; fs.mkdirSync(path.dirname(f), { recursive: true });
  for (const t = Date.now(); ;) { try { fs.closeSync(fs.openSync(l, 'wx')); break; } catch (e) { if (!['EEXIST', 'EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e; try { if (Date.now() - fs.statSync(l).mtimeMs > 20000) fs.rmSync(l, { force: true }); } catch {} if (Date.now() - t > 40000) fail(`cannot lock ${f}: delete ${l} if no ekip command is running`); sleepSync(40); } }
  try { return fn(); } finally { fs.rmSync(l, { force: true }); }
}
export const updateJson = (f, d, fn) => locked(f, () => { const o = readJson(f, d); if (o) { fn(o); writeJson(f, o); } return o; });
export const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');
export const cut = (s, n = 300) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n)}... [${s.length} chars]` : s; };
// Windows may give a short name (C:\\Users\\AB12~1\\...): AI tools compare paths and then refuse their own folder
export const tempDir = (prefix) => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
export const home = () => process.env.EKIP_HOME || path.join(os.homedir(), '.ekip');

export function git(dir, args, opt = {}) {
  const r = spawnSync('git', ['-c', 'core.quotepath=false', ...args], { cwd: dir, encoding: 'utf8', windowsHide: true, maxBuffer: 256 << 20, ...opt });
  return { ok: !r.error && r.status === 0, code: r.status, out: r.stdout || '', err: (r.stderr || r.error?.message || '').trim(), lines: (r.stdout || '').split('\n').filter(Boolean) };
}
export function gitMust(dir, args, what, opt) { const r = git(dir, args, opt); if (!r.ok) fail(`git ${what || args[0]} failed: ${cut(r.err || r.out)}`); return r; }

// Some AI tools run commands inside a sandbox: then nothing can be started, or nothing outside the project can be written.
export function sandboxed() {
  const no = (e) => ['EPERM', 'EACCES', 'EROFS'].includes(e?.code); if (process.env.EKIP_TEST_SANDBOX || no(spawnSync(process.execPath, ['--version'], { windowsHide: true, stdio: 'ignore' }).error)) return true;
  try { fs.mkdirSync(home(), { recursive: true }); const f = path.join(home(), `.write-${process.pid}`); fs.writeFileSync(f, ''); fs.rmSync(f, { force: true }); return false; } catch (e) { return no(e); }
}
// PATH lookup without a shell; .ps1 shims are skipped, .cmd shims are resolved in command()
export function findBin(name) {
  if (path.isAbsolute(name)) return fs.existsSync(name) ? name : null; const exts = WIN ? ['.exe', '.cmd', '.bat'] : [''];
  for (const d of (process.env.PATH || '').split(path.delimiter)) for (const x of exts) {
    if (!d) continue; const f = path.join(d.replace(/^"|"$/g, ''), name + x);
    try { if (fs.statSync(f).isFile()) { if (!WIN) fs.accessSync(f, fs.constants.X_OK); return f; } } catch {}
  }
  return null;
}
// npm installs CLIs on Windows as .cmd files: start the script behind them with node, so arguments never pass through cmd.exe
export function command(bin, args) {
  if (!WIN || !/\.(cmd|bat)$/i.test(bin)) return [bin, args, {}];
  const t = fs.readFileSync(bin, 'utf8'), js = /"%(?:~dp0|dp0%)\\?([^"%]+\.(?:c|m)?js)"/i.exec(t), exe = /"%(?:~dp0|dp0%)\\?([^"%]+\.exe)"\s+%\*/i.exec(t);
  if (js) return [process.execPath, [path.join(path.dirname(bin), js[1]), ...args], {}];
  if (exe) return [path.join(path.dirname(bin), exe[1]), args, {}];
  const bad = args.find((a) => /["%&|<>^\r\n]/.test(a)); if (bad) fail(`cannot start ${bin} safely (argument with special characters)`);
  return [process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${[bin, ...args].map((x) => (/[\s()]/.test(x) ? `"${x}"` : x)).join(' ')}"`], { windowsVerbatimArguments: true }];
}
export function capture(bin, args, { timeout = 20000, env, cwd, input } = {}) {
  return new Promise((done) => {
    let out = '', err = '', over = false; let c;
    try { const [b, a, o] = command(bin, args); c = spawn(b, a, { ...o, cwd, env: env || process.env, windowsHide: true, detached: !WIN, stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { return done({ code: -1, out: '', err: e.message }); }
    const t = setTimeout(() => { over = true; killTree(c.pid); }, timeout);
    c.stdout.on('data', (d) => (out += d)); c.stderr.on('data', (d) => (err += d)); c.stdin.on('error', () => {}); c.stdin.end(input ?? '');
    c.on('error', (e) => { clearTimeout(t); done({ code: -1, out, err: e.message }); }); c.on('close', (code) => { clearTimeout(t); done({ code: over ? -2 : code, out, err }); });
  });
}
export function killTree(pid) { if (!pid) return; if (WIN) spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); else { try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch {} } } }
export const alive = (pid) => { if (!pid) return false; try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// scope patterns: "src/a.js", "src/" (everything below), "src/*.js" (one level), "src/**" (all levels)
export function inScope(file, globs) {
  return globs.some((g) => {
    g = g.replace(/\\/g, '/').replace(/^\.\//, ''); if (g.endsWith('/')) g += '**';
    const re = g.split(/(\*\*\/|\*\*|\*|\?)/).map((p) => (p === '**/' ? '(?:.*/)?' : p === '**' ? '.*' : p === '*' ? '[^/]*' : p === '?' ? '[^/]' : p.replace(/[.+^${}()|[\]\\]/g, '\\$&'))).join('');
    return new RegExp(`^${re}$`, WIN ? 'i' : '').test(file);
  });
}
export const isTestFile = (f) => /(^|\/)(tests?|specs?|__tests__)\/|[._-](test|spec)\.[a-z0-9]+$|(^|\/)test_[^/]+$|_test\.[a-z0-9]+$/i.test(f);
