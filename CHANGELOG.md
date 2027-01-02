# Changelog

Written from the commit history.

## 0.6.0

Choose your team yourself
- The first time nobody is chosen for you any more: the lead says which accounts this computer has, then you choose in a small window, in the chat, or take the suggestion.
- `panel`: a colourful window near the clock. It shows Claude Code, Antigravity and Codex with their accounts, lets you seat everybody one by one, asks which companies may get the files, and shows who is working.
- Choose how hard each member thinks. Settings: add an account, sign out, switch models on and off. More than three apps: the row slides.
- Add models with an API key: Grok, DeepSeek, OpenRouter, your own server or any OpenAI compatible address. They work like every other member; the key stays on your computer.
- `models` and `account logout` do the same in the chat.
- An app that answers late is no longer called "not signed in".
- "In every project": one team for each app; projects that took it follow later changes.
- `tray on` (Windows): an icon near the clock opens the panel and hops when a result waits for you.

## 0.5.0

See it, then decide
- A result is really used before anybody is asked: the lead writes steps before the work starts (`--step "click Add to cart" --step "see Total: 50"`), and the program does them in the Chrome or Edge of this computer, in a clean copy. Programs without pages are run and their output is read (`--cmd`). `go` does this before the audit; what does not work stops there.
- This is also the proof for projects without tests. Only a `see` that was found counts, never what a step has typed itself.
- `try <task>` shows a finished result running, `try` shows the project as it is now. Plain pages are served to this computer only; for a project with its own `dev` or `start` command that command is used.
- Before the question "Shall I add it to your project?" the lead gets a list of facts: own tests, what was really used, the second opinion, the address and a picture.
- `undo` takes a task out of the project again, `redo` brings it back; both are tested in a clean copy first.
- New guide: `references/try.md`.

## 0.4.1

Passwords and keys
- Variables of the computer that hold passwords or keys (`*_API_KEY`, `*_TOKEN`, `*SECRET*`, `*PASSWORD*`, `AWS_*` and others) are taken out before an agent starts. Each tool keeps what its own login needs; Codex no longer passes keys on to the commands it runs.
- `start --yes` no longer approves key-like text. It needs a second, separate yes (`setup --keys-ok`); no agent starts before. Approvals that 0.4.0 gave by itself do not count any more: you are asked again.
- More file names are kept back: `.npmrc`, `kubeconfig`, `.kube/config`, `*.tfvars`, `google-services.json`, `GoogleService-Info.plist`, `.docker/config.json`, `auth.json`, `token.json`.
- More kinds of keys are found: GitLab, Google OAuth, SendGrid, JWT, addresses with a password in them, and `password = "..."`. Examples and names are not reported.
- `start` warns about password files in the git history, and agents are told not to read old versions.
- What an agent or its tool prints is stored with keys blacked out.

Other
- The Turkish README has the same information as the English one: empty folders and the state of testing.
- The README puts the measured token savings first; the cost section in Turkish has its own heading.
- Gemini CLI no longer carries the label "experimental"; it is still described as built from its documentation.
- The guide says how long a silent agent is waited for.
- The tests no longer depend on variables from outside.

## 0.4.0

- `start`: shows who works, who checks and who gets the files; one yes sets everything up, also in an empty folder or one without git.
- `.env`, keys and credentials are kept out of an agent's folder; the program's own checks can use them, and their values are blacked out in the output.
- Key-like text in a normal file stops the run until the person decides.
- A member that cannot work is passed over, the next one goes on.
- Choosing the team in detail moved to `references/setup.md`.

## 0.3.0

- Every lead tool has its own team (`.ekip/teams/<tool>.json`); the shared files of 0.2 still work.
- `go` / `--go`: wait, reserve, blind audit and result in one command.
- Lessons from proven repairs in `.ekip/lessons.md`: few, short, by role and file.
- `resume --scope`; a reading agent that tried a command gets one more chance; an audit without a verdict is shown.

## 0.2.0

- The skill is called `orchestration` (before: `ekip`).

## 0.1.0

- First version: turns the AI coding tool you use into the lead of a small AI team.
