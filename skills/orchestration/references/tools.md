# Tools and typical problems

A team member is written `tool@account:model:effort*2`. Only the tool is needed (`claude`, `codex`). `@account` = a second login (`E account`), `*2` = two agents of this member at the same time. In a role: `a + b` side by side, `, c` reserve.

**Several accounts:** each named account has its own login folder, so logins cannot mix. The logins stay on this computer in `~/.ekip/accounts` (or where the person said) and are never copied into a project. Accounts must belong to the person or be shared with permission, and the rules of the provider apply: mention it once when they add one.
**Several agents of one account:** faster, but they share one quota. More than 3 rarely helps: the lead has to read and merge everything.

| Tool | Command | Models | Effort | Notes |
|---|---|---|---|---|
| Claude Code | `claude` | `sonnet`, `opus`, `haiku` (always the newest) or a full name | low ... max | exact command permissions |
| Codex CLI | `codex` | from `detect` | low ... xhigh | own sandbox, no network for the agent; runs without the person's `config.toml` |
| Antigravity CLI | `agy` | from `detect`; the effort is part of the name | - | has Claude models too: `agy:claude-...` counts as Anthropic for the audit |
| Gemini CLI | `gemini` | its default, or a full name | - | built from the documentation. Google moved personal accounts to Antigravity; it needs an API key or a company login. Trust it only after `doctor` says OK |

| You see | Meaning | Do |
|---|---|---|
| `login missing` / state `auth` | not logged in | the person runs `claude`, `codex login`, `agy login` or `gemini` once |
| state `model` | this account may not use that model | `detect`, then `role <role>=...` |
| state `limited` | quota or server limit; the login rests for that company's models | `resume` takes the next member or the reserve; or wait |
| `no team for ... in this project yet` | every lead tool has its own team | `start` |
| `this looks like a real password or key` | every agent would see it; the yes to the team is no yes to this | a second, separate question: name the place, never the key. Move it out first (into a `.env` file, commit, they change the key), or they say it is harmless → `setup --keys-ok`. That covers exactly the places they were told; until then no agent starts |
| a worker says a check failed because `.env` is missing | such files are kept back from agents; the program runs the checks itself with them | nothing, the verdict counts |
| state `timeout` | silent for too long: a reading agent (auditor, referee, architect, researcher) 5 minutes, with effort `high` or more 8; a worker or tester 8. Or the whole run took more than 30 minutes (`--minutes`) | `go` takes the next auditor by itself; a worker: smaller task, or `resume` |
| state `budget` / `loop` / `denied` | too many steps, same error, refused commands | smaller task, better brief, add the command with `--check` |
| `DANGER: it can write in read-only mode` | the tool ignores its read-only switch | never use it as auditor or referee |
| `the trial did not work` | the steps did not lead to the text that was looked for, or the page has an error | the work is wrong: `resume`; your step is wrong: `try <task> --step ...` ([try.md](try.md)) |
| `packages ... are not installed` | the project's own start command needs them | ask the person, then install them in the project folder |
| check fails, "also fails WITHOUT this change" | the project was broken before | repair that first as its own task |
| `not merged ... conflict` | newer work changed the same lines | new task on the current state; never repair conflicts by guessing |

**Passwords and keys in the variables of this computer:** before an agent starts, the program takes out every variable that is named like a secret (`*_API_KEY`, `*_KEY`, `*_TOKEN`, `*SECRET*`, `*PASSWORD*`, `*_CREDENTIALS`, `AWS_*` ...) or holds something that looks like a key. What the tool needs for its own login stays, and the agent's tool can read it:
Claude Code `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN` and its refresh token, the client certificate key; `AWS_*`, Google or Foundry credentials only when that cloud is switched on · Codex `OPENAI_API_KEY`, `CODEX_API_KEY`, `CODEX_ACCESS_TOKEN` (not passed on to the commands it runs) · Antigravity and Gemini `GEMINI_API_KEY`, `GOOGLE_API_KEY`; Gemini also the Google credentials when Vertex or GCA is switched on. Proxy addresses (`*_PROXY`) stay. The program's own checks run with all variables, like your own tests.

**What counts as a real key in a file:** the shapes of private keys, AWS, GitHub, GitLab, OpenAI/Anthropic, Stripe, Google, Slack, npm, SendGrid and JWT; an address with a password in it (`scheme://user:pass@host`); a quoted value behind `password`, `secret`, `token`, `api_key`. Examples (`changeme`, `your-password`, `user:password@`, `example.com`) do not count. In test files the last two kinds are not reported: passwords there are nearly always made up. It finds the usual accidents, not everything. What an agent or its tool prints is stored with such text blacked out.

**Files:** team of each tool `.ekip/teams/<tool>.json` (the default for new projects: `~/.ekip/teams/<tool>.json`); one team for all tools `.ekip/team.json`. Lessons: `.ekip/lessons.md` and `~/.ekip/lessons.md`, at most 20 lines each, an agent gets at most 5 that fit its role and files.

**How strong is the audit?** `provider` (another company) > `model` (same company, other model) > `session` (same model, new session). Small studies of 2026 point the same way: a fresh session beats a second look in the same chat, and a strong model of another company finds errors the first one misses. No reviewer finds everything; tests stay the first proof.

**Add a tool:** one object in `scripts/lib/adapters.mjs`, then `doctor`.
