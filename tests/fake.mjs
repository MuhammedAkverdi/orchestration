// A fake AI tool: the brief holds one line "FAKE {json}" that says what the "agent" does. No quota, no network.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const me = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === me) {
  let t = ''; for await (const c of process.stdin) t += c; const say = (o) => console.log(JSON.stringify(o)), a = process.argv.slice(2);
  const l = [...t.matchAll(/^FAKE (\{.*\})$/gm)], role = /You are the (\w+)/.exec(t)?.[1], f = l.map((x) => JSON.parse(x[1])).filter((x) => !x.role || x.role === role).at(-1) || {};
  if (process.env.FAKE_SEEN) fs.writeFileSync(path.join(process.env.FAKE_SEEN, `${role}-${a[0]}.txt`), t); if (process.env.FAKE_SEEN) fs.writeFileSync(path.join(process.env.FAKE_SEEN, `env-${role}.json`), JSON.stringify(process.env)); if (process.env.FAKE_SEEN) fs.appendFileSync(path.join(process.env.FAKE_SEEN, 'who.txt'), `${role} ${process.env.FAKE_ACC || 'main'} ${a[0]}\n`);
  for (const [n, c] of Object.entries(f.write || {})) { fs.mkdirSync(path.dirname(path.resolve(n)), { recursive: true }); c === null ? fs.rmSync(n) : fs.writeFileSync(n, c); say({ step: 'edit', edit: true }); }
  for (let i = 0; i < (f.steps || 0); i++) say({ step: 'x' }); for (let i = 0; i < (f.errors || 0); i++) say({ error: 'same trouble' }); for (let i = 0; i < (f.denials || 0); i++) say({ denied: 'permission' });
  if (f.see) f.report = f.see.map((x) => `${x}=${fs.existsSync(x)}`).join(' ') + '\n' + (f.report || '');
  if (f.denyFirst && !/Your first attempt ended/.test(t)) f.fatal = 'permission denied: command node --test';
  if (f.sleep) await new Promise((r) => setTimeout(r, f.sleep)); if (f.late) fs.writeFileSync(f.late, 'x'); if (f.fatal || (f.limit && a[0] === f.limit)) { say({ fatal: f.fatal || process.env.FAKE_LIMIT_SAYS || '429 rate limit exceeded' }); process.exit(1); }
  if (/^You audited a code change/.test(t)) f.say = process.env.FAKE_VERDICT || 'VERDICT: FAIL';
  say({ ok: true, text: f.say ?? `noise\nBEGIN_REPORT\n${f.report || 'did it'}\nEND_REPORT`, usage: { new: 1000, cached: 2000, out: 30 } });
}
const gone = (id, env) => path.join(process.env.EKIP_HOME || '.', `out-${id}-${env.FAKE_ACC || 'main'}`);
if (process.argv[2] === 'logout') { fs.writeFileSync(gone(process.argv[3], process.env), ''); process.exit(0); }
const mk = (id, provider) => ({ id, name: id, bin: 'node', provider, efforts: ['low', 'high'], account: (d) => ({ FAKE_ACC: path.basename(d).replace(/^\w+-/, '') }), signin: ['login'], signout: [me, 'logout', id], keeps: () => [`${id.toUpperCase()}_API_KEY`], async login(bin, env = process.env) { const s = fs.existsSync(gone(id, env)) ? 'missing' : process.env[`FAKE_${id.toUpperCase()}`] || 'ok'; if (s === 'missing') return { state: s }; return { state: s === 'free' ? 'ok' : s, free: s === 'free', who: `${env.FAKE_ACC || 'main'}@x.y`.replace(/twin\d*/, 'main').replace(/^swap/, process.env.SWAPPED ? 'thief' : 'swap') }; },
  ...(id === 'agy' ? { async quota(bin, env) { return { google: Number(process.env[`Q_${env.FAKE_ACC || 'main'}`] || 80), anthropic: 100 }; } } : {}), async models() { return ['m1', 'm2', 'm3']; }, tiers: (l) => ({ mid: l.includes('m1') ? 'm1' : l[0], strong: l.includes('m2') ? 'm2' : l[0] }), family: () => [{ id: 'm1', efforts: ['low', 'high'], first: '', on: true }, { id: 'm2', efforts: ['low', 'high'], first: '', on: true }, { id: 'm3', efforts: [], first: '', on: false }],
  start: ({ prompt, model }) => ({ input: prompt, args: [me, model || 'default'] }), parse: (o) => [o] });
export const level = (m) => ({ id: m, effort: '' });
export default { claude: mk('claude', 'anthropic'), codex: mk('codex', 'openai'), agy: mk('agy', 'google'), gemini: mk('gemini', 'google') };
