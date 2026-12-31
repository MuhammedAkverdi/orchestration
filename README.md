# orchestration

**Turn the AI coding tool you already use into the lead of a small AI team.**
You choose who writes the code, who checks it and who decides in a dispute: Claude Code, Codex, Antigravity, Gemini. One tool with one model is enough.

[Türkçe](#türkçe)

## Install

You need [Node.js 20+](https://nodejs.org), [git](https://git-scm.com) and at least one AI command line tool where you are signed in (`claude`, `codex`, `agy` or `gemini`).

```
npx -y github:MuhammedAkverdi/orchestration install
```

Or let your AI do it. Paste this into it:

> Install this skill for me: https://github.com/MuhammedAkverdi/orchestration

The command copies the skill to `~/.agents/skills` (Codex, Antigravity, Gemini) and `~/.claude/skills` (Claude Code). Restart your tool afterwards. The same command updates it. In your projects it keeps its files in a folder named `.ekip` (Turkish for *team*); git ignores it.

## Use

Open your AI tool in a project and say:

> build a team

1. It finds your tools and logins and shows a suggestion. **Quick:** accept it. **Detailed:** choose every role yourself: several workers, several auditors, several accounts, a reserve for when a limit is reached.
2. Say what you want done.
3. It splits the work, starts the agents, checks the result and asks you before anything reaches your branch.

The AI you talk to is the lead. A small worker model with a strong auditor from another company is a good start.

## Why the result is more reliable

An AI saying "it works" does not count here.

- **Own copy for every agent.** Each works in its own git worktree. Your folder stays as it is.
- **Checks decide.** Your test command and a list of allowed files are checked by the program, not by an AI. Nothing to prove it → `unverified`, never `pass`.
- **Blind audit.** The auditor sees the task and the change, not who made it and not the author's report. A FAIL cannot be repeated away.
- **Merge after your yes.** It is tried and tested in a clean copy first. Nothing is ever pushed.

No reviewer finds everything. Look at important changes yourself.

## Good to know

- **Your quota:** every agent uses your own subscriptions.
- **Your files:** agents of other companies receive files of the project. You are asked in every project before the first one starts. Keep secrets out of the project.
- **Your logins** stay on your computer. The skill sends nothing anywhere itself and has no telemetry. If you use several accounts, follow the rules of the provider.
- **Checks run on your computer**, like your own tests, including code an agent has just written.

## State of testing

| | |
|---|---|
| Claude Code, Codex, Antigravity as workers and auditors | used in real tasks (Windows) |
| Claude Code as lead | real tasks from start to merge |
| Codex as lead | setup works; starting agents needs your approval in Codex |
| Antigravity as lead | finds the skill; not used for a whole task yet |
| Gemini CLI | **experimental**, built from its documentation |
| Windows, Linux, macOS | automatic tests with a simulated AI tool |

Problems and ideas: [issues](https://github.com/MuhammedAkverdi/orchestration/issues). Tests: `npm test`. A new tool is one object in [`adapters.mjs`](skills/orchestration/scripts/lib/adapters.mjs).

## Türkçe

**Kullandığın yapay zekâyı küçük bir ekibin lideri yapar.** Kodu kim yazacak, kim denetleyecek, anlaşmazlıkta kim karar verecek, sen seçersin. Tek araç, tek model de yeter.

**Kurulum:** [Node.js 20+](https://nodejs.org), [git](https://git-scm.com) ve giriş yaptığın en az bir araç (`claude`, `codex`, `agy`, `gemini`) gerekir.

```
npx -y github:MuhammedAkverdi/orchestration install
```

Ya da yapay zekâna şunu yaz: *"Bu skill'i bana kur: https://github.com/MuhammedAkverdi/orchestration"*. Sonra aracı kapatıp aç.

**Kullanım:** Aracını proje klasöründe aç, **"ekip kur"** yaz. Hızlı kurulumda öneriyi kabul edersin; ayrıntılı kurulumda kaç işçi, kaç denetçi, hangi hesaplar, hepsini seçersin. Sonra işini söyle.

- Her ajan projenin ayrı bir kopyasında çalışır. Sonucu yapay zekânın sözü değil, senin test komutun ve işi kimin yazdığını bilmeyen bir denetçi belirler.
- Sen "evet" demeden hiçbir şey ana dalına girmez, hiçbir şey internete gönderilmez.
- Ajanlar senin kotanı harcar. Başka şirketlerin ajanları proje dosyalarını görür; her projede önce sana sorulur.
- Gemini CLI desteği deneyseldir.

## License

[MIT](LICENSE)
