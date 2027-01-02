// Models by API key: any service with the usual "OpenAI compatible" address (GET /models, POST /chat/completions). Such a service is no program and never leads; its models can be members of a team.
// ~/.ekip/services.json { id: { name, url, models, at, gone } } - no keys in there. ~/.ekip/keys/<id>: the key, on Windows encrypted for this user of this computer, elsewhere readable only for the owner.
// The key is typed in by the person in the panel. It goes to that address and nowhere else: not to an agent, a project, a log or the chat.
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import https from 'node:https';
import { home, readJson, writeText, updateJson, capture, fail, UserError, WIN } from './util.mjs';
const FILE = () => path.join(home(), 'services.json'), KEY = (id) => path.join(home(), 'keys', id);
export const services = () => readJson(FILE(), {});
const no = (code, text) => { const e = new UserError(text); e.code = code; throw e; };

// well known services, only to spare people the address; in alphabetical order, none is recommended
export const PRESETS = [
  ['anthropic', 'Anthropic (Claude)', 'https://api.anthropic.com/v1', 'https://platform.claude.com/settings/keys'], ['deepseek', 'DeepSeek', 'https://api.deepseek.com/v1', 'https://platform.deepseek.com/api_keys'],
  ['gemini_api', 'Google Gemini', 'https://generativelanguage.googleapis.com/v1beta/openai', 'https://aistudio.google.com/apikey'], ['grok', 'Grok (xAI)', 'https://api.x.ai/v1', 'https://console.x.ai'], ['groq', 'Groq', 'https://api.groq.com/openai/v1', 'https://console.groq.com/keys'],
  ['kimi', 'Kimi (Moonshot)', 'https://api.moonshot.ai/v1', 'https://platform.moonshot.ai/console/api-keys'], ['mistral', 'Mistral', 'https://api.mistral.ai/v1', 'https://console.mistral.ai/api-keys'], ['openai', 'OpenAI', 'https://api.openai.com/v1', 'https://platform.openai.com/api-keys'],
  ['openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1', 'https://openrouter.ai/keys'], ['zai', 'Z.ai (GLM)', 'https://api.z.ai/api/paas/v4', 'https://z.ai/manage-apikey/apikey-list'],
].map(([id, name, url, keys]) => ({ id, name, url, keys }));

const PS = (job) => `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $t=[Console]::In.ReadToEnd().Trim(); ${job}`, dp = (job, input) => capture('powershell', ['-NoProfile', '-NonInteractive', '-Command', PS(job)], { input, timeout: 30000 });
async function keep(id, key) {
  let t = JSON.stringify({ plain: key }); if (WIN && key) { const r = await dp("[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($t),$null,'CurrentUser'))", key); if (r.code !== 0 || !/^[\w+/=]{40,}$/.test(r.out.trim())) fail('the key could not be stored safely on this computer (PowerShell did not answer)'); t = JSON.stringify({ dpapi: r.out.trim() }); }
  const d = path.dirname(KEY(id)); fs.mkdirSync(d, { recursive: true, mode: 0o700 }); if (!WIN) fs.chmodSync(d, 0o700); const tmp = `${KEY(id)}.${process.pid}.tmp`; fs.writeFileSync(tmp, t, { mode: 0o600 }); fs.renameSync(tmp, KEY(id));
}
export const hasKey = (id) => fs.existsSync(KEY(id));
export async function keyOf(id) {
  const o = readJson(KEY(id)); if (!o) return null; if (!o.dpapi) return o.plain ?? null;
  const r = await dp("[Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($t),$null,'CurrentUser'))", o.dpapi); return r.code === 0 && r.out.trim() ? r.out.trim() : null;
}

// One request. No redirect is followed: the key goes only to the address the person gave.
export function call(url, key, body, { timeout = 30000 } = {}) {
  return new Promise((done) => {
    const u = new URL(url), h = { accept: 'application/json', 'user-agent': 'orchestration', ...(key ? { authorization: `Bearer ${key}` } : {}), ...(key && u.hostname === 'api.anthropic.com' ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' } : {}) }, data = body === undefined ? null : Buffer.from(JSON.stringify(body)); if (data) { h['content-type'] = 'application/json'; h['content-length'] = data.length; }
    const q = (u.protocol === 'http:' ? http : https).request(u, { method: data ? 'POST' : 'GET', headers: h, agent: false }, (r) => { const l = []; let n = 0; r.on('data', (d) => { n += d.length; if (n > 64e6) q.destroy(new Error('the answer is too large')); else l.push(d); }); r.on('error', (e) => end({ code: 0, error: e.message })); r.on('end', () => { const text = Buffer.concat(l).toString('utf8'); let json = null; try { json = JSON.parse(text); } catch {} end({ code: r.statusCode, json, text, headers: r.headers }); }); });
    const t = setTimeout(() => q.destroy(new Error(`no answer within ${Math.round(timeout / 1000)} seconds`)), timeout); let over = false; const end = (x) => { if (over) return; over = true; clearTimeout(t); done(x); }; q.on('error', (e) => end({ code: 0, error: e.code ? `${e.code} ${e.message}` : e.message })); q.end(data);
  });
}
export const said = (r) => { const e = r.json?.error ?? r.json?.[0]?.error ?? r.json?.detail ?? r.json?.message; return String(typeof e === 'string' ? e : e?.message || (e ? JSON.stringify(e) : '') || r.error || r.text || '').slice(0, 400); };

const local = (u) => ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
function address(t) { let u; try { u = new URL(String(t || '').trim()); } catch { no('bad_url', 'the address has to begin with https://'); } if (!(u.protocol === 'https:' || (u.protocol === 'http:' && local(u))) || u.username || u.password) no('bad_url', 'the address has to begin with https:// (http:// only for this computer)'); return `${u.origin}${u.pathname}`.replace(/\/+$/, '').replace(/\/(chat\/completions|completions|responses|models)$/, ''); }
// what cannot work as an agent does not belong in the list
const OTHER = /embed|rerank|whisper|(^|[-_/])(tts|stt|ocr|asr)([-_/]|$)|speech|audio|transcri|imagine|image|dall-?e|sora|veo|video|moderation|guard|realtime/i;
async function look(url, key) {
  let r = await call(`${url}/models`, key); if (r.code === 404 && !/\/v\d+\w*(\/|$)/.test(url)) { const x = await call(`${url}/v1/models`, key); if (x.code !== 404 && x.code !== 0) { r = x; url += '/v1'; } }
  if (r.code === 401 || r.code === 403 || (r.code === 400 && /api.?key|credential/i.test(said(r)))) no('bad_key', 'the service did not accept this key'); const l = r.json?.data || r.json?.models || (Array.isArray(r.json) ? r.json : null); if (r.code !== 200 || !Array.isArray(l)) no('no_service', `no model service answered at ${url}${r.error ? ` (${r.error})` : r.code ? ` (answer ${r.code})` : ''}`);
  if (key && new URL(url).hostname === 'openrouter.ai' && [401, 403].includes((await call(`${url}/key`, key)).code)) no('bad_key', 'the service did not accept this key');      // its model list is public, so the list proves nothing about the key
  const good = l.filter((m) => m && /^[a-z0-9][\w.\-\/@:+]{0,150}$/i.test(m.id || m.name || '')).map((m) => ({ id: m.id || m.name, at: Number(m.created) || 0, tools: !Array.isArray(m.supported_parameters) || m.supported_parameters.includes('tools') })).filter((m) => m.tools && !OTHER.test(m.id)); if (!good.length) no('no_models', 'the service shows no model that can be used here');
  return { url, models: [...new Set(good.sort((a, b) => b.at - a.at || a.id.localeCompare(b.id)).map((m) => m.id))].slice(0, 1000) };
}
const clean = (key) => { const k = String(key ?? '').trim(); if (k && !/^[\x21-\x7e]{1,2000}$/.test(k)) no('bad_key', 'this does not look like a key'); return k; };
export async function addService(o, taken) {
  const p = PRESETS.find((x) => x.id === o.preset), url = address(p ? p.url : o.url), key = clean(o.key); if (!key && !local(new URL(url))) no('no_key', 'a key is needed');
  const name = p ? p.name : String(o.name || '').replace(/[\x00-\x1f<>"]/g, '').trim().slice(0, 40) || new URL(url).hostname, l = await look(url, key), base = (p ? p.id : name.normalize('NFKD').toLowerCase().replace(/ı/g, 'i').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')).slice(0, 24) || 'api';
  let id; await updateJson(FILE(), {}, (all) => { for (let n = 1; ; n++) { id = n === 1 ? base : `${base}${n}`; if (taken(id)) continue; if (all[id] && !all[id].gone) continue; if (all[id] && all[id].url !== l.url) continue; break; } all[id] = { name: id === base || !p ? name : `${name} ${id.slice(base.length)}`, url: l.url, models: l.models, at: Date.now() }; }); try { await keep(id, key); } catch (e) { updateJson(FILE(), {}, (all) => { all[id].gone = true; }); throw e; } return id;
}
const known = (id) => { const s = Object.hasOwn(services(), id) && services()[id]; if (!s || s.gone) no('unknown', 'unknown service'); return s; };
export async function changeKey(id, key) { const s = known(id), k = clean(key); if (!k && !local(new URL(s.url))) no('no_key', 'a key is needed'); const l = await look(s.url, k); await keep(id, k); updateJson(FILE(), {}, (all) => { Object.assign(all[id], { models: l.models, at: Date.now() }); }); return id; }
export async function refreshService(id) { const s = known(id), l = await look(s.url, await keyOf(id)); updateJson(FILE(), {}, (all) => { Object.assign(all[id], { models: l.models, at: Date.now() }); }); return id; }
// the name stays known, so that an old team with it can still be read
export function dropService(id) { known(id); fs.rmSync(KEY(id), { force: true }); updateJson(FILE(), {}, (all) => { all[id].gone = true; }); }
