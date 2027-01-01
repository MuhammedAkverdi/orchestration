// What does a password or key inside a text look like? Used for the files of a project, for variables and to black out output.
// HARD: shapes that one maker gives to its keys. SOFT: an address with a password in it, and password = "...": only with a value that does not look like an example.
const HARD = ['-----BEGIN [A-Z ]*PRIVATE KEY-----', 'AKIA[0-9A-Z]{16}', 'gh[pousr]_[A-Za-z0-9]{36}', 'github_pat_[A-Za-z0-9_]{60}', 'glpat-[A-Za-z0-9_-]{20}', 'sk-(ant-|proj-)?[A-Za-z0-9_-]{32}', '[sr]k_live_[0-9a-zA-Z]{20}', 'AIza[0-9A-Za-z_-]{35}', 'GOCSPX-[A-Za-z0-9_-]{24}',
  'xox[abprs]-[0-9A-Za-z-]{20}', 'npm_[A-Za-z0-9]{36}', 'SG\\.[A-Za-z0-9_-]{16,}\\.[A-Za-z0-9_-]{32,}', 'eyJ[A-Za-z0-9_-]{10,1000}\\.eyJ[A-Za-z0-9_-]{10,8000}\\.[A-Za-z0-9_-]{20,}'].join('|');
const NAMES = 'pass(word|wd|phrase)|pwd|secret|token|api[_-]?key|(s|ş)ifre|parola', hard = (flags, src = HARD) => new RegExp(`(?:(?<![A-Za-z0-9])|(?<=\\\\[nrt]))(?:${src})`, flags);      // also behind a \\n and inside \\" ... \\": the logs are JSON
const URL_PW = /\b([a-z][a-z0-9+.-]{1,20}:\/\/([^\s/:@"'`<>{}$()]*):)([^\s/@"'`<>{}$()]{3,})(?=@([^\s/"'`<>{}$]+))/gi, ASSIGN = new RegExp(`((${NAMES})\\\\{0,3}["']?\\s*(?:=>|:=|={1,3}|:)\\s*\\\\{0,3})(["'\`])([^"'\`\\s]{8,}?)(?=\\\\{0,3}\\5)`, 'giu'), ONE = hard('');
// a first, wide look for "git grep -iE"; seen() below decides. No upper limits here: macOS allows 255 at most
export const GREP = `${HARD.replace(/,\d+\}/g, ',}')}|://[^/ ]*:[^/ ]+@|(${NAMES})["']?[ \t]*(=>|:=|={1,3}|:)[ \t]*["'\`][^"'\` ]{8}`;

// "changeme", "your-password", "<token>", "xxxx", the same word as the user name: an example, not a secret
const example = (v, user) => v.toLowerCase() === user?.toLowerCase() || /^(.)\1*$/.test(v) || /^(my|your|the|some|new|old|db|user|admin|root|test|fake|dummy)?[-_.]?(pass|passwd|password|pwd|secret|token|key|api[-_]?key|parola|(s|ş)ifre)[-_]?(here|value)?$/iu.test(v)
  || /^(change|replace|insert|enter|put[-_]|your[-_]|%[a-z(]|\[hidden)/i.test(v) || /example|placeholder|changeme|dummy|redacted|xxxx|\*\*\*|\.\.\./i.test(v);
const sample = (user, pw, host) => example(pw, user) || /(^|\.)example\.(com|org|net)\b|\.(example|invalid)\b/i.test(host);
function real(name, v) {
  if (example(v) || /\$\{|\{\{|\$\(|^(process\.env|os\.environ|[a-z]+:\/\/|\.{0,2}\/|#)/i.test(v) || !/[0-9!@#$%^&*+=?~]/.test(v)) return false;      // words only: a label or the name of a field
  return /pass|pwd|ifre|parola/iu.test(name) || (v.length >= 16 && /\d/.test(v) && /[a-z]/i.test(v) && !/^[a-z0-9]+([-_.:][a-z]+)+([-_.:][a-z0-9]+)*$/.test(v));      // token: "color-blue-500" is a name
}
// soft = false for test files: the passwords in there are made up nearly always, and everybody would learn to click the warning away
export function seen(t, soft = true) { return ONE.test(t) || (soft && ([...t.matchAll(URL_PW)].some((m) => !sample(m[2], m[3], m[4])) || [...t.matchAll(ASSIGN)].some((m) => real(m[2], m[6])))); }
// a private key without its end: only the lines that look like a key go, never the rest of a report
const PEM = /-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----(?:[A-Za-z0-9+/=\s\\:,-]{0,16000}?-----END [A-Z ]{0,40}-----|(?:(?:\s|\\+[nr])*[A-Za-z0-9+/=]{20,})*)/g;
export const blackOut = (t) => t.replace(PEM, '[hidden]').replace(hard('g', HARD.replace(/\{(\d+)\}/g, '{$1,}')), '[hidden]')
  .replace(URL_PW, (m, a, user, pw, host) => (sample(user, pw, host) ? m : `${a}[hidden]`)).replace(ASSIGN, (m, a, name, x, y, q, v) => (real(name, v ?? '') ? `${a}${q}[hidden]` : m));
