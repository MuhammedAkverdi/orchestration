// The gate: evidence only, no AI opinion. Three answers: pass | fail | unverified. Anything it cannot read is a fail.
import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process';
import { git, sha1, inScope, isTestFile, cut, killTree, tempDir, WIN } from './util.mjs'; import { secretName, show, hide, masker, lend, takeBack } from './secrets.mjs';

export function mainPrint(root) {        // fingerprint of the person's own folder (HEAD left out: a merge there is normal)
  const a = git(root, ['status', '--porcelain', '-uall']), b = git(root, ['diff', 'HEAD']); if (!a.ok || !b.ok) return null;
  const un = a.lines.filter((l) => l.startsWith('??')).slice(0, 500).map((l) => { try { const s = fs.statSync(path.join(root, l.slice(3).replace(/^"|"$/g, ''))); return `${l}${s.size}${s.mtimeMs}`; } catch { return l; } });
  const deps = []; for (const d of ['node_modules', '.venv', 'venv']) for (const s of ['', '.package-lock.json', '.bin', 'Lib/site-packages']) try { const x = fs.statSync(path.join(root, d, s)); deps.push(`${d}/${s} ${x.mtimeMs}`); } catch {}      // linked into the worktrees: an "install" there would hit the person's packages
  return { files: sha1(a.out + b.out + un.join('\n')), deps: sha1(deps.join()) };
}
export function changedFiles(dir, base) {
  const a = git(dir, ['diff', '--name-only', '--no-renames', base]), b = git(dir, ['ls-files', '--others', '--exclude-standard']);
  return a.ok && b.ok ? { ok: true, files: [...new Set([...a.lines, ...b.lines])].sort() } : { ok: false, files: [], err: a.err || b.err };
}
export function shell(cmd, cwd, minutes) {      // exit code decides; output only for the excerpt
  return new Promise((done) => {
    let out = '', over = false; const env = { ...process.env, CI: '1' }; for (const k of Object.keys(env)) if (/^(NODE_TEST_CONTEXT|NODE_OPTIONS)$/.test(k)) delete env[k];
    const c = spawn(cmd, { cwd, shell: true, windowsHide: true, detached: !WIN, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const t = setTimeout(() => { over = true; killTree(c.pid); }, minutes * 60000), add = (d) => { out += d; if (out.length > 4e6) out = out.slice(-2e6); };
    c.stdout.on('data', add); c.stderr.on('data', add); c.on('error', (e) => { clearTimeout(t); done({ code: -1, out: e.message }); });
    c.on('close', (code) => { clearTimeout(t); done({ code: over ? -2 : code ?? -1, out: over ? `${out}\nstopped after ${minutes} minutes` : out }); });
  });
}
export function excerpt(out, n = 25) { const l = out.replace(/\x1b\[[0-9;]*m/g, '').split(/\r?\n/).filter((x) => x.trim()), bad = l.filter((x) => /fail|error|not ok|assert|expected|✖|×/i.test(x)).slice(0, n); return [...new Set([...bad, ...l.slice(-8)])].slice(0, n + 8).map((x) => x.slice(0, 220)); }

// temporary clean checkout of one commit; fn(dir) runs in it
export async function atCommit(root, sha, link, fn) {
  const dir = tempDir('ekip-'); fs.rmdirSync(dir);
  const w = git(root, ['worktree', 'add', '--detach', '--quiet', dir, sha]); if (!w.ok) return { error: w.err };
  try { link(root, dir); return await fn(dir, lend(root, dir)); } finally { dropWorktree(root, dir); }
}
export function dropWorktree(root, dir) {      // remove dependency links first: never follow them into the person's folder
  for (const d of ['node_modules', '.venv', 'venv']) { const p = path.join(dir, d); try { if (fs.lstatSync(p).isSymbolicLink()) { try { fs.unlinkSync(p); } catch { fs.rmdirSync(p); } } } catch {} }
  git(root, ['worktree', 'remove', '--force', dir]); if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); git(root, ['worktree', 'prune']);
}

export async function gate(run, team, link) {
  const issues = [], notes = [], checks = [], dir = run.dir, c = changedFiles(dir, run.base);
  if (!c.ok) issues.push(`cannot read the changes: ${cut(c.err)}`);
  if (!run.write) { if (c.files.length || git(dir, ['rev-parse', 'HEAD']).out.trim() !== run.base) issues.push(`a read-only role changed files: ${c.files.join(', ')}`); }
  else {
    if (c.ok && !c.files.length) issues.push('nothing was changed');
    for (const f of c.files) if (!inScope(f, run.scope)) issues.push(`outside the scope: ${f}`);
    if (run.role === 'tester') for (const f of c.files) if (!isTestFile(f)) issues.push(`the tester changed a file that is no test: ${f}`);
    if (run.role !== 'tester') { const old = git(dir, ['diff', '--name-only', '--no-renames', '--diff-filter=MD', run.base]).lines.filter(isTestFile); if (old.length) notes.push(`existing tests were changed or deleted - read this diff: ${old.join(', ')}`); }
    for (const f of c.files) if (secretName(f) && !inScope(f, team.visible || [])) issues.push(`a file that may hold secrets was made or changed: ${f}`);
    if (c.files.length) { show(dir, run.hidden || []); const lent = lend(run.root, dir), mask = masker(dir, [...(run.hidden || []), ...lent]); try { for (const cmd of run.checks) {
      const r = await shell(cmd, dir, team.limits.checkMinutes); checks.push({ cmd, code: r.code, tail: r.code ? excerpt(mask(r.out)) : [] });
      if (r.code) {
        const b = await atCommit(run.root, run.base, link, (d) => shell(cmd, d, team.limits.checkMinutes));
        issues.push(`check failed (exit ${r.code}): ${cmd}${b.code ? ' - it also fails WITHOUT this change' : ''}`);
      }
    } } finally { takeBack(dir, lent); if (run.hidden?.length) hide(dir, team.visible); } }
  }
  if (checks.length) {      // files that the checks themselves produced (caches, reports) are not the agent's work
    const after = changedFiles(dir, run.base), extra = after.files.filter((f) => !c.files.includes(f)); if (!after.ok) issues.push(`cannot read the changes after the checks: ${cut(after.err)}`);
    const known = new Set(git(dir, ['ls-files']).lines); for (const f of extra) if (known.has(f)) issues.push(`a check changes a project file: ${f}`); else fs.rmSync(path.join(dir, f), { force: true });
  }
  const was = run.mainPrint, now = mainPrint(run.root), touched = !was || !now || now.files !== was.files; if (was && now && now.deps !== was.deps) issues.push('the installed packages of the project (node_modules or venv) were changed during the run - they are shared with your own folder: install them again there, then resume');
  if (touched) notes.push('your own project folder changed while the agent worked (you, the lead or the agent) - look at "git status" there');
  let verdict = issues.length ? 'fail' : 'pass';
  if (verdict === 'pass' && run.write && !run.checks.length) { verdict = 'unverified'; notes.push('no check command is set, so nothing proves that this works'); }
  if (verdict === 'pass' && touched) verdict = 'unverified';
  return { verdict, issues, notes, checks, files: c.files };
}
