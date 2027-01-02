// Uses a finished page like a person does: opens it in the Chrome or Edge of this computer, clicks, types, looks. No packages: the browser is driven through two pipes.
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { spawn } from 'node:child_process';
import { fail, findBin, killTree, sleep, tempDir, WIN, cut } from './util.mjs';

export function findBrowser() {
  if (process.env.EKIP_BROWSER) return process.env.EKIP_BROWSER === 'none' ? null : process.env.EKIP_BROWSER; const h = os.homedir(), has = (l) => l.find((f) => fs.existsSync(f)) || null;
  if (WIN) return has([process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean).flatMap((d) => ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe', 'Chromium\\Application\\chrome.exe'].map((x) => path.join(d, x))));
  if (process.platform === 'darwin') return has(['/Applications', path.join(h, 'Applications')].flatMap((d) => ['Google Chrome', 'Microsoft Edge', 'Chromium'].map((x) => `${d}/${x}.app/Contents/MacOS/${x}`)));
  for (const n of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge']) { const b = findBin(n); if (b) return b; } return null;
}

// open /path | click Text [(2)] | type Field = text | press Enter | see text | gone text | wait 2       a target is the text a person sees, or #id .class [attr]
export function parseStep(s) {
  const m = /^\s*(open|click|type|press|see|gone|wait)\s+([\s\S]+?)\s*$/i.exec(s); if (!m) fail(`step "${s}": use open /path, click Text, type Field = text, press Enter, see text, gone text, wait 2`);
  const what = m[1].toLowerCase(); let a = m[2], n = 1, v; if (what === 'type') { const i = a.indexOf('='); if (i < 1) fail(`step "${s}": form: type Field = text`); v = a.slice(i + 1).trim(); a = a.slice(0, i).trim(); }
  const k = (what === 'click' || what === 'type') && /^([\s\S]+?)\s+\((\d{1,2})\)$/.exec(a); if (k) { a = k[1]; n = Number(k[2]) || 1; } a = a.replace(/^(["'])([\s\S]*)\1$/, '$2'); if (what === 'wait' && !(Number(a) > 0 && Number(a) <= 10)) fail(`step "${s}": wait 1 to 10 seconds`);
  return { text: s.trim(), what, a, n, v };
}
export const proves = (steps) => steps.some((x) => x.what === 'see');      // only something that was looked for and found proves anything; "gone" is also true on an empty page

// comparing texts like a person: spaces and capitals do not matter (also Turkish i/ı), but "Toplam: 5" is not in "Toplam: 50" ("50.00" is 50). These four also run inside the page.
function norm(s) { return String(s ?? '').normalize('NFC').replace(/[\s\u00a0\u202f]+/g, ' ').trim(); }
function forms(s) { return [norm(s).toLowerCase(), norm(s).toLocaleLowerCase('tr')]; }
function eq(a, b) { const x = forms(a), y = forms(b); return x[0] === y[0] || x[1] === y[1]; }
export function has(a, b) { const y = forms(b); return forms(a).some((t, i) => { const w = y[i], d = /\d/; for (let k = t.indexOf(w); w && k >= 0; k = t.indexOf(w, k + 1)) { if (!(d.test(w[0]) && /\d[.,]?$/.test(t.slice(0, k))) && !(d.test(w.at(-1)) && /^[.,]?\d/.test(t.slice(k + w.length).replace(/^[.,]0{1,2}(?!\d)/, '')))) return true; } return false; }); }

// runs inside the page
const PAGE = `(() => {
  ${[norm, forms, eq, has].join('\n')}
  const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && (!e.checkVisibility || e.checkVisibility()); };
  const names = (e) => [e.innerText, e.getAttribute('aria-label'), e.title, /^(button|submit|reset)$/.test(e.type) ? e.value : '', ...[...e.querySelectorAll('img[alt]')].map((i) => i.alt)].filter((x) => norm(x));
  const fields = (e) => [...[...(e.labels || [])].map((l) => l.innerText), e.getAttribute('aria-label'), e.placeholder, e.name, e.id].filter((x) => norm(x));
  const pick = (want, n, type) => {
    let l; if (/^[#.\\[]/.test(want)) { try { l = [...document.querySelectorAll(want)].filter(seen); } catch { return { why: 'this is no valid selector' }; } }
    else { const all = [...document.querySelectorAll(type ? 'input:not([type=hidden]),textarea,select,[contenteditable]:not([contenteditable=false])' : 'a,button,summary,label,input,select,option,[role],[onclick],[tabindex]')].filter(seen), of = type ? fields : names;
      l = all.filter((e) => of(e).some((x) => eq(x, want))); if (!l.length) l = all.filter((e) => of(e).some((x) => has(x, want))); if (!l.length && !type) l = [...document.body.querySelectorAll('*')].filter((e) => seen(e) && eq(e.innerText, want)); l = l.filter((e) => !l.some((o) => o !== e && e.contains(o))); }
    if (!l.length) return { why: 'not found on the page' }; if (l.length < n) return { why: 'only ' + l.length + ' of it on the page' }; return { e: l[n - 1], count: l.length };
  };
  window.__ekip = {
    // what a "type" step has written (own) does not count as seen, also when the page comes back with the filled form: it would prove nothing
    text: (own = []) => { if (!document.body) return ''; const mine = (v) => own.some((x) => eq(x, v)), lists = [...document.querySelectorAll('select')].filter(seen), l = [...document.querySelectorAll('[contenteditable]:not([contenteditable=false])')].filter((e) => mine(e.innerText)).concat(lists), was = l.map((e) => [e.style.getPropertyValue('display'), e.style.getPropertyPriority('display')]); for (const e of l) e.style.setProperty('display', 'none', 'important'); const t = document.body.innerText; l.forEach((e, i) => e.style.setProperty('display', ...was[i]));
      return norm(t + ' ' + lists.flatMap((e) => (e.multiple || e.size > 1 ? [...e.options] : [...e.selectedOptions]).map((o) => o.text).filter((x) => !mine(x))).join(' ') + ' ' + [...document.querySelectorAll('input,textarea')].filter((e) => seen(e) && e.type !== 'password' && !mine(e.value)).map((e) => e.value).join(' ')); }, has: (t, own) => has(window.__ekip.text(own), t),
    at: (want, n, type) => { const p = pick(want, n, type); if (!p.e) return { why: p.why }; const e = p.e; e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }); const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, o = document.elementFromPoint(x, y);
      if (e.disabled) return { why: 'it is switched off (disabled)' }; if (o && o !== e && !e.contains(o) && !o.contains(e) && !(e.labels && [...e.labels].some((z) => z.contains(o)))) return { why: 'something lies over it: <' + o.tagName.toLowerCase() + (o.id ? ' id=' + o.id : '') + '>' }; return { x, y, count: p.count }; },
    set: (want, n, v) => { const e = pick(want, n, true).e, fire = () => { for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true })); }; if (e.tagName === 'SELECT') { const o = [...e.options].find((x) => eq(x.text, v) || x.value === v); if (!o) return { why: 'the list has no "' + v + '"' }; e.value = o.value; fire(); return { done: true }; }
      if (/^(date|time|month|week|datetime-local|color|range)$/.test(e.type)) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, v); fire(); return e.value ? { done: true } : { why: 'the field does not take this value' }; } e.focus(); if (e.select) e.select(); else document.execCommand('selectAll'); return {}; },
  };
})()`;
const KEYS = { enter: ['Enter', 13, '\r'], tab: ['Tab', 9], escape: ['Escape', 27], space: [' ', 32, ' '], backspace: ['Backspace', 8], delete: ['Delete', 46], arrowup: ['ArrowUp', 38], arrowdown: ['ArrowDown', 40], arrowleft: ['ArrowLeft', 37], arrowright: ['ArrowRight', 39] };

// -> { ok, browser, done: [{ step, ok, why }], errors: [uncaught errors of the page], notes, shot }
export async function drive({ url, steps, shot, seconds = 120, size = [1280, 900] }) {
  const bin = findBrowser(); if (!bin) return null; const prof = tempDir('ekip-b-'), c = spawn(bin, ['--headless=new', '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-background-networking', '--mute-audio', '--hide-scrollbars', `--window-size=${size.join(',')}`, `--user-data-dir=${prof}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true, detached: !WIN });
  let id = 0, buf = [], gone = null; const open = new Map(), z = { ok: false, browser: '', done: [], errors: [], notes: [], shot: null }, over = Date.now() + seconds * 1000, end = (why) => { gone ||= why; for (const f of open.values()) f({ error: { message: why } }); open.clear(); };
  c.on('error', (e) => end(e.message)); c.on('exit', () => end('the browser closed')); c.stdio[3].on('error', () => {}); const timer = setTimeout(() => { end(`more than ${seconds} seconds`); killTree(c.pid); }, seconds * 1000);
  const on = (m) => {
    if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; z.errors.push(cut(`${d.exception?.description?.split('\n')[0] || d.text}${d.url ? ` (${d.url.replace(/^https?:\/\/[^/]+/, '')}:${d.lineNumber + 1})` : ''}`, 240)); }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') z.notes.push(cut(`the page reports an error: ${m.params.args.map((a) => a.value ?? a.description ?? '').join(' ')}`, 240));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && !/favicon\.ico/.test(m.params.entry.url || '')) z.notes.push(cut(`${m.params.entry.text} ${m.params.entry.url || ''}`, 240));
    if (m.method === 'Page.javascriptDialogOpening') { z.notes.push(`a message box said: ${cut(m.params.message, 160)}`); cmd('Page.handleJavaScriptDialog', { accept: true }).catch(() => {}); }
  };
  c.stdio[4].on('data', (d) => { for (let i; (i = d.indexOf(0)) >= 0; d = d.subarray(i + 1)) { const t = Buffer.concat([...buf, d.subarray(0, i)]).toString('utf8'); buf = []; let m; try { m = JSON.parse(t); } catch { continue; } if (m.id) { open.get(m.id)?.(m); open.delete(m.id); } else on(m); } if (d.length) buf.push(d); });
  let S; const cmd = (method, params = {}) => new Promise((yes, no) => { if (gone) return no(new Error(gone)); const n = ++id; open.set(n, (m) => (m.error ? no(new Error(m.error.message)) : yes(m.result))); c.stdio[3].write(`${JSON.stringify({ id: n, method, params, ...(S ? { sessionId: S } : {}) })}\0`); });
  const js = async (x) => { for (let i = 0; ; i++) try { const r = await cmd('Runtime.evaluate', { expression: `(window.__ekip || ${PAGE}, ${x})`, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; } catch (e) { if (gone || i > 20 || !/context|navigat|Cannot find|Inspected target/i.test(e.message)) throw e; await sleep(150); } };      // a new page is loading
  const settle = async () => { await sleep(200); for (const t = Date.now() + 15000; Date.now() < t;) { if (await js('document.readyState') === 'complete') return; await sleep(100); } }, until = async (f, ms = 5000) => { for (const t = Date.now() + ms; ;) { const r = await f(); if (r || Date.now() > t) return r; await sleep(150); } };
  const go = async (u) => { const r = await cmd('Page.navigate', { url: new URL(u, url).href }); if (r.errorText) throw new Error(`cannot open ${u}: ${r.errorText}`); await settle(); };
  const own = [], act = {
    async open(x) { const u = new URL(x.a, url); if (u.origin !== new URL(url).origin) throw new Error('only pages of this project can be opened'); await go(u.href); },
    async click(x) { const p = await until(async () => { const q = await js(`__ekip.at(${JSON.stringify(x.a)}, ${x.n}, false)`); return q.why ? null : q; }) || await js(`__ekip.at(${JSON.stringify(x.a)}, ${x.n}, false)`); if (p.why) throw new Error(p.why); for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await cmd('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 }); await settle(); },
    async type(x) { if (x.v) own.push(x.v); const q = `${JSON.stringify(x.a)}, ${x.n}`, p = await until(async () => { const r = await js(`__ekip.at(${q}, true)`); return r.why ? null : r; }) || await js(`__ekip.at(${q}, true)`); if (p.why) throw new Error(p.why); const s = await js(`__ekip.set(${q}, ${JSON.stringify(x.v)})`); if (s.why) throw new Error(s.why); if (!s.done) { if (!x.v) { for (const type of ['keyDown', 'keyUp']) await cmd('Input.dispatchKeyEvent', { type, key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46 }); } else await cmd('Input.insertText', { text: x.v }); } await settle(); },
    async press(x) { const k = KEYS[x.a.toLowerCase()]; if (!k) throw new Error(`keys: ${Object.keys(KEYS).join(', ')}`); for (const type of ['keyDown', 'keyUp']) await cmd('Input.dispatchKeyEvent', { type, key: k[0], code: k[0] === ' ' ? 'Space' : k[0], windowsVirtualKeyCode: k[1], ...(k[2] && type === 'keyDown' ? { text: k[2] } : {}) }); await settle(); },
    async see(x) { if (!await until(() => js(`__ekip.has(${JSON.stringify(x.a)}, ${JSON.stringify(own)})`))) throw new Error(`not on the page. It shows: ${cut(await js(`__ekip.text(${JSON.stringify(own)})`), 300) || '(nothing)'}`); },
    async gone(x) { if (!await until(async () => !(await js(`__ekip.has(${JSON.stringify(x.a)}, ${JSON.stringify(own)})`)))) throw new Error('it is still on the page'); },
    async wait(x) { await sleep(Math.min(Number(x.a) * 1000, Math.max(0, over - Date.now()))); },
  };
  try {
    z.browser = (await cmd('Browser.getVersion')).product.split('/')[0].replace('HeadlessChrome', 'Chrome').replace(/^Edg$/, 'Edge'); const t = await cmd('Target.createTarget', { url: 'about:blank' }); S = (await cmd('Target.attachToTarget', { targetId: t.targetId, flatten: true })).sessionId;
    for (const x of ['Page.enable', 'Runtime.enable', 'Log.enable']) await cmd(x); await go(url); z.ok = true;
    for (const x of steps) { try { await act[x.what](x); z.done.push({ step: x.text, ok: true }); } catch (e) { z.done.push({ step: x.text, ok: false, why: cut(e.message, 500) }); z.ok = false; break; } }
    if (shot) try { const p = await cmd('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(shot, Buffer.from(p.data, 'base64')); z.shot = shot; } catch {}
  } catch (e) { z.ok = false; z.errors.push(cut(e.message, 300)); }
  if (z.errors.length) z.ok = false; z.notes = [...new Set(z.notes)].slice(0, 8); z.errors = [...new Set(z.errors)].slice(0, 8); clearTimeout(timer);
  try { S = undefined; await Promise.race([cmd('Browser.close'), sleep(1500)]); } catch {} for (let i = 0; i < 20 && c.exitCode === null; i++) await sleep(100); if (c.exitCode === null) killTree(c.pid); try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {} return z;
}
