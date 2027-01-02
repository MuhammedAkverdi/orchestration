// One adapter per AI tool. To add a tool: add an object with the same fields and a test with recorded output lines.
//   account(dir)       -> environment that makes the tool use the login stored in dir (a second account)
//   keeps(env)         -> names of secret variables the tool needs for its OWN login; every other password or key of the computer is taken out before an agent starts (secrets.mjs)
//   signin             -> arguments that start the login for the person
//   login(bin, env)    -> { state: 'ok' | 'missing' | 'unknown', who, free } ; free = small free plan, not for the main work
//   quota(bin, env)    -> optional: percent left per provider, without using quota
//   models()           -> model names the person can choose (may be empty: then only the tool's own default)
//   signout            -> arguments that end the login of the person (missing: the tool has no command for it)
//   family(models)     -> what a person can choose from: [{ id, efforts, first, on }] ; id = model without its effort, first = effort taken first ('' = the tool decides), on = shown until the person chooses in the settings
//   inName             -> the effort is a part of the model name (model-high)
//   start(ctx)         -> { args, input } ; ctx = { prompt, model, effort, write, commands, runDir, minutes }
//   shell: true        -> the tool reads and edits through shell commands inside its own sandbox (no command list possible)
//   parse(json)        -> events: { step, edit, denied, error, text, fatal, ok, usage: { new, cached, out } }
// Facts marked "seen" were checked with the real tool on 2026-12-31.
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { fileURLToPath } from 'node:url'; import { capture, WIN, writeText, readJson } from './util.mjs'; import { services, hasKey } from './services.mjs';
const on = (v) => !!v && !/^(0|false|no|off)$/i.test(v);
const first = (l, ...res) => { for (const re of res) { const m = l.find((x) => re.test(x)); if (m) return m; } return ''; };

const LEVELS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
// "gemini-4-neon-high" -> { id: 'gemini-4-neon', effort: 'high' }
export const level = (m) => { const x = /^(.+)-(\w+)$/.exec(m); return x && LEVELS.includes(x[2]) ? { id: x[1], effort: x[2] } : { id: m, effort: '' }; };

const claude = {
  id: 'claude', name: 'Claude Code', bin: 'claude', provider: 'anthropic', efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
  account: (d) => ({ CLAUDE_CONFIG_DIR: d }), signin: ['auth', 'login'], signout: ['auth', 'logout'],
  keeps: (e) => ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_OAUTH_REFRESH_TOKEN', 'CLAUDE_CODE_CLIENT_KEY', 'CLAUDE_CODE_CLIENT_KEY_PASSPHRASE',      // code.claude.com/docs/en/env-vars; the cloud logins only when they are switched on
    ...(on(e.CLAUDE_CODE_USE_BEDROCK) || on(e.CLAUDE_CODE_USE_MANTLE) || on(e.CLAUDE_CODE_USE_ANTHROPIC_AWS) ? [/^AWS_/i, 'ANTHROPIC_AWS_API_KEY'] : []), ...(on(e.CLAUDE_CODE_USE_VERTEX) || on(e.CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD) ? ['GOOGLE_APPLICATION_CREDENTIALS'] : []), ...(on(e.CLAUDE_CODE_USE_FOUNDRY) ? ['ANTHROPIC_FOUNDRY_API_KEY', 'ANTHROPIC_FOUNDRY_AUTH_TOKEN'] : [])],
  async login(bin, env) { const r = await capture(bin, ['auth', 'status'], { env }); try { const o = JSON.parse(r.out); return { state: o.loggedIn ? 'ok' : 'missing', who: o.email, free: /free/i.test(o.subscriptionType || '') }; } catch { return { state: 'unknown' }; } },
  async models() { return ['sonnet', 'opus', 'haiku']; },                       // aliases that always point to the newest version
  tiers: (l) => ({ mid: !l.length || l.includes('sonnet') ? 'sonnet' : l[0], strong: !l.length || l.includes('opus') ? 'opus' : l[0] }), family: (l) => l.map((id) => ({ id, efforts: id === 'haiku' ? [] : claude.efforts, first: '', on: id !== 'haiku' })),
  start({ prompt, model, effort, write, commands, runDir }) {
    const tools = write ? ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Bash'] : ['Read', 'Glob', 'Grep'];
    const set = path.join(runDir, 'claude-settings.json');                       // exact command rules; ( ) and \ must be escaped inside a rule
    writeText(set, JSON.stringify({ permissions: { allow: write ? commands.map((c) => `Bash(${c.replace(/[\\()]/g, '\\$&')})`) : [] } }));
    return { input: prompt, args: ['-p', '--output-format', 'stream-json', '--verbose', '--strict-mcp-config', '--disable-slash-commands', ...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : []),
      '--permission-mode', write ? 'acceptEdits' : 'default', '--settings', set, '--tools', ...tools] };
  },
  parse(o) {
    const e = [];
    if (o.type === 'assistant') for (const c of o.message?.content || []) { if (c.type === 'tool_use') e.push({ step: c.name, edit: /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(c.name) }); else if (c.type === 'text') e.push({ step: 'text' }); }
    if (o.type === 'user') for (const c of o.message?.content || []) if (c?.type === 'tool_result' && c.is_error) { const t = typeof c.content === 'string' ? c.content : JSON.stringify(c.content); e.push(/requires approval|permission|not allowed|denied/i.test(t) ? { denied: t } : { error: t }); }
    if (o.type === 'result') { const u = o.usage || {}; e.push({ text: o.result || '', ok: !o.is_error, fatal: o.is_error ? `${o.subtype || ''} ${o.result || ''}` : null, usage: { new: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0), cached: u.cache_read_input_tokens || 0, out: u.output_tokens || 0 } }); }
    if (o.type === 'rate_limit_event' && o.rate_limit_info?.status === 'rejected') e.push({ fatal: 'usage limit reached', until: o.rate_limit_info.resetsAt ? o.rate_limit_info.resetsAt * 1000 : null });
    return e;
  },
};

const codexHome = (env = process.env) => env.CODEX_HOME || path.join(os.homedir(), '.codex');
const codex = {
  id: 'codex', name: 'Codex CLI', bin: 'codex', provider: 'openai', shell: true, efforts: ['low', 'medium', 'high', 'xhigh'],
  account: (d) => ({ CODEX_HOME: d }), signin: ['login'], signout: ['logout'], keeps: () => ['OPENAI_API_KEY', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN'],
  async login(bin, env) {
    const r = await capture(bin, ['login', 'status'], { env }), z = { state: r.code === 0 ? 'ok' : r.code === 1 ? 'missing' : 'unknown' };
    try { const c = JSON.parse(Buffer.from(readJson(path.join(codexHome(env), 'auth.json')).tokens.id_token.split('.')[1], 'base64url')); z.who = c.email; z.free = c['https://api.openai.com/auth']?.chatgpt_plan_type === 'free'; } catch {}      // only the name and plan inside the login file
    return z;
  },
  async models(bin, env) { return (readJson(path.join(codexHome(env), 'models_cache.json'))?.models || []).filter((m) => m.visibility === 'list').map((m) => m.slug); },
  tiers: (l) => ({ mid: l[0] || '', strong: l[0] || '', midEffort: 'medium', strongEffort: 'high' }), family: (l) => (l.length ? l.map((id, i) => ({ id, efforts: codex.efforts, first: 'medium', on: i < 2 })) : [{ id: '', efforts: codex.efforts, first: '', on: true }]),
  start({ prompt, model, effort, write }) {
    // seen: without the person's config the run is lean and cannot break on a stale model name; on Windows the sandbox
    // must then be named, or every command is "blocked by policy". seen: the sandbox keeps .git read-only (we commit).
    return { input: prompt, args: ['exec', '--json', '--ephemeral', '--ignore-user-config', '-s', write ? 'workspace-write' : 'read-only', '-c', 'shell_environment_policy.ignore_default_excludes=false',      // seen: without it every command gets all keys and tokens, also Codex's own
      ...(WIN ? ['-c', 'windows.sandbox=unelevated'] : []), ...(model ? ['-m', model] : []), ...(effort ? ['-c', `model_reasoning_effort=${effort}`] : []), '-'] };
  },
  parse(o) {
    const i = o.item || {};
    if (o.type === 'item.completed') {
      if (i.type === 'agent_message') return [{ step: 'text', text: i.text }];
      if (i.type === 'file_change') return [{ step: 'edit', edit: true }];
      if (i.type === 'command_execution') return [{ step: 'command' }, ...(i.exit_code && /blocked by policy|rejected/i.test(i.aggregated_output || '') ? [{ denied: i.aggregated_output }] : [])];
      return i.type && !/reasoning|error/.test(i.type) ? [{ step: i.type }] : [];
    }
    if (o.type === 'turn.completed') { const u = o.usage || {}; return [{ ok: true, usage: { new: (u.input_tokens || 0) - (u.cached_input_tokens || 0), cached: u.cached_input_tokens || 0, out: u.output_tokens || 0 } }]; }
    if (o.type === 'turn.failed' || o.type === 'error') return [{ fatal: o.error?.message || o.message || 'turn failed' }];
    return [];
  },
};

const agy = {
  id: 'agy', name: 'Antigravity CLI', bin: 'agy', provider: 'google', efforts: [], inName: true,                // effort is part of the model name
  account: (d) => ({ HOME: d, USERPROFILE: d, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1', GIT_CONFIG_GLOBAL: process.env.GIT_CONFIG_GLOBAL || path.join(os.homedir(), '.gitconfig') }), signin: ['login'], signout: ['logout'], keeps: () => ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],      // seen: the login follows the home folder
  async login(bin, env) { const r = await capture(bin, ['login', '--status'], { env }); return { state: r.code === 0 ? 'ok' : r.code === 1 ? 'missing' : 'unknown', who: /[\w.+-]+@[\w.-]+\w/.exec(r.out)?.[0] }; },
  async quota(bin, env) {      // tab separated: group, window, percent, reset. Claude and Gemini models have separate quotas
    const r = await capture(bin, ['usage'], { env, timeout: 30000 }), q = {}; for (const l of r.out.split('\n')) { const [g, , p] = l.split('\t'), n = parseInt(p, 10); if (!(n >= 0)) continue; for (const k of /gemini/i.test(g) ? ['google'] : ['anthropic', 'openai']) q[k] = Math.min(q[k] ?? 100, n); } return Object.keys(q).length ? q : null;
  },
  async models(bin, env) { const r = await capture(bin, ['models'], { timeout: 30000, env }); return r.out.split('\n').map((l) => l.split(/\s/)[0]).filter((x) => /^[a-z][\w.-]*-[\w.-]+$/.test(x)); },
  tiers: (l) => ({ mid: first(l, /neon-medium$/, /flash.*medium$/, /medium$/), strong: first(l, /carbon-medium$/, /pro.*(medium|high)$/, /high$/) }),
  family: (l) => {      // Claude and GPT models have an own, smaller quota here: shown only when the person turns them on
    const g = new Map(), good = [first(l, /neon-medium$/, /flash.*medium$/, /medium$/), first(l, /carbon-medium$/, /pro.*(medium|high)$/), first(l, /hydrogen-high$/, /hydrogen/)].filter((m) => m && !/claude|gpt/.test(m)).map((m) => level(m).id); for (const m of l) { const { id, effort } = level(m); if (!g.has(id)) g.set(id, []); if (effort) g.get(id).push(effort); }
    return g.size ? [...g].map(([id, e]) => ({ id, efforts: LEVELS.filter((x) => e.includes(x)), first: /hydrogen/.test(id) && e.includes('high') ? 'high' : e.includes('medium') ? 'medium' : e[0] || '', on: good.includes(id) })) : [{ id: '', efforts: [], first: '', on: true }];
  },
  maxPrompt: WIN ? 24000 : 100000,                                             // the prompt is a command line argument
  start({ prompt, model, write, commands, runDir, minutes }) {
    const args = ['-p', prompt, '--mode', write ? 'accept-edits' : 'plan', '--output-format', 'stream-json', '--print-timeout', `${minutes}m`, ...(model ? ['--model', model] : [])];
    if (write && commands.length) { const f = path.join(runDir, 'agy-settings.json'); writeText(f, JSON.stringify({ permissions: { allow: commands.map((c) => `command(${c})`) } })); args.push('--settings', f); }
    return { args, input: '', env: { AGY_CLI_DISABLE_AUTO_UPDATE: '1' } };
  },
  parse(o) {
    if (o.event === 'step_update') {
      const s = o.step_update || {}, e = [], n = s.tool_name || s.step_type;
      if (s.state === 'ERROR' || s.error) { const t = `${s.error || ''} ${s.tool_info?.error?.message || ''}`; e.push(/permission|not allowed|denied|cannot prompt/i.test(t) ? { denied: t } : { error: `${n} ${t} ${JSON.stringify(s.tool_info?.parameters || '')}` }); }
      else if (s.state === 'DONE' && s.step_type !== 'user_input') e.push({ step: n, edit: /edit|write|replace/i.test(s.tool_name || '') });
      return e;
    }
    if (o.event === 'result') { const r = o.result || {}, u = r.usage || {}, cut = !(r.response || '').trim() && r.denied_actions?.length, ok = r.status === 'SUCCESS' && !cut;      // seen: one refused command ends the run at once, with SUCCESS and an empty answer
      return [{ text: r.response || '', ok, fatal: ok ? null : cut ? 'permission denied: a command that is not allowed ended the run' : `${r.status} ${r.error || ''}`, usage: { new: u.input_tokens || 0, cached: u.cache_read_tokens || 0, out: u.output_tokens || 0 } }]; }
    return [];
  },
};

const gemini = {
  id: 'gemini', name: 'Gemini CLI', bin: 'gemini', provider: 'google', efforts: [], untested: true,    // built from the official docs and --help; not run with a login yet
  account: (d) => ({ HOME: d, USERPROFILE: d }), signin: [], keeps: (e) => ['GEMINI_API_KEY', 'GOOGLE_API_KEY', ...(e.GOOGLE_GENAI_USE_VERTEXAI || e.GOOGLE_GENAI_USE_GCA ? ['GOOGLE_APPLICATION_CREDENTIALS', 'GOOGLE_CLOUD_ACCESS_TOKEN'] : [])],
  async login(bin, env = process.env) { const z = (state) => ({ state }); if (env.GEMINI_API_KEY || env.GOOGLE_GENAI_USE_VERTEXAI || env.GOOGLE_GENAI_USE_GCA) return z('ok'); const s = readJson(path.join(env.USERPROFILE || env.HOME || os.homedir(), '.gemini', 'settings.json')); return z(s?.security?.auth?.selectedType || s?.selectedAuthType ? 'ok' : 'missing'); },
  async models() { return []; }, tiers: () => ({ mid: '', strong: '' }), family: () => [{ id: '', efforts: [], first: '', on: true }],
  start({ prompt, model, write, commands }) {
    return { input: prompt, args: ['-p', 'Carry out the task given on standard input.', '--skip-trust', '--output-format', 'stream-json', '--approval-mode', write ? 'auto_edit' : 'plan', ...(write && commands.length ? ['--allowed-tools', commands.map((c) => `run_shell_command(${c})`).join(',')] : []), ...(model ? ['-m', model] : [])] };
  },
  parse(o) {
    if (o.type === 'message' && o.role !== 'user') return [{ textPart: o.content || '' }];
    if (o.type === 'tool_use') return [{ step: o.tool_name, edit: /write|edit|replace/i.test(o.tool_name || '') }];
    if (o.type === 'tool_result' && o.status === 'error') { const t = JSON.stringify(o.error || o.output || ''); return [/denied|not allowed|policy|permission/i.test(t) ? { denied: t } : { error: t }]; }
    if (o.type === 'error' && o.severity !== 'warning') return [{ fatal: o.message || JSON.stringify(o) }];
    if (o.type === 'result') { const s = o.stats || {}, ok = o.status !== 'error'; return [{ ok, fatal: ok ? null : JSON.stringify(o.error || 'error'), usage: { new: (s.input_tokens || 0) - (s.cached || 0), cached: s.cached || 0, out: s.output_tokens || 0 } }]; }
    return [];
  },
};

export const ADAPTERS = { claude, codex, agy, gemini };
if (process.env.EKIP_FAKE) { const m = await import('file:///' + path.resolve(process.env.EKIP_FAKE).replace(/\\/g, '/')); Object.assign(ADAPTERS, m.default); }      // tests

// A model service with an API key (services.mjs): no program of its own, our small agent works with it. ":" in a model name would end the name in "tool:model:effort", so it is written as "~".
const service = (id, s) => ({
  id, name: s.name, api: true, gone: !!s.gone, bin: process.execPath, provider: id, efforts: ['low', 'medium', 'high', 'xhigh'], account: () => ({}), signin: [], keeps: () => [],
  async login() { return { state: !s.gone && hasKey(id) ? 'ok' : 'missing', who: '' }; }, async models() { return s.models.map((m) => m.replaceAll(':', '~')); }, tiers: () => ({ mid: '', strong: '' }),
  family: (l) => l.map((m) => ({ id: m, efforts: ['low', 'medium', 'high', 'xhigh'], first: '', on: false })),      // nothing is on before the person says so: every model costs money
  start: ({ prompt, model, effort, write, commands, minutes }) => ({ input: prompt, args: [path.join(path.dirname(fileURLToPath(import.meta.url)), 'apiagent.mjs'), id, model.replaceAll('~', ':'), effort || '-', write ? '1' : '0', String(minutes), JSON.stringify(commands || [])] }),
  parse: (o) => (o.wait || o.note ? [] : [o]),
});
export function syncServices() { const all = services(); for (const [id, a] of Object.entries(ADAPTERS)) if (a.api && !all[id]) delete ADAPTERS[id]; for (const [id, s] of Object.entries(all)) if (!ADAPTERS[id] || ADAPTERS[id].api) ADAPTERS[id] = service(id, s); }
syncServices();

// who trained the model: this decides how independent a reviewer is, not which tool runs it
export function provider(tool, model = '') { const m = model.toLowerCase(); if (/claude|sonnet|opus|haiku/.test(m)) return 'anthropic'; if (/(^|\/)(gpt|o\d)|codex/.test(m)) return 'openai'; if (/gemini|gemma/.test(m)) return 'google'; const o = /(^|[-_/])(grok|deepseek|qwen|mistral|kimi|glm|llama)/.exec(m); if (o) return o[2]; return ADAPTERS[tool]?.provider || tool; }

// read only from the tool's own errors, never from the agent's text
export function classify(t) {
  if (/authentication required|not authenticated|not logged in|login required|please run \/login|invalid api key|401 unauthorized|set an auth method|oauth (session|token).*(expired|refresh)|not eligible/i.test(t)) return 'auth';
  if (/resource_exhausted|rate.?limit|usage limit|quota|too many requests|\b429\b|\b503\b|capacity|overloaded/i.test(t)) return 'limited';
  if (/model.*(not supported|not found|does not exist|not available)|unknown model|invalid model|model_not_found|cannot use tools, so it cannot work here/i.test(t)) return 'model';
  if (/^permission denied: /i.test(t)) return 'denied';
  return 'failed';
}
