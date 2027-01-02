# Choosing the team in the chat

The panel (`E panel --wait`) does the same with pictures. Here in the chat: **one role per question**, with your question tool if you have one, and your suggestion marked. Always begin with the accounts: "You are signed in to Claude Code as ann***, to Antigravity with three accounts, Codex is a free account."

1. Who writes the code? (several are fine) 2. Who checks it? (best from another company) 3. Who writes tests? "The same as the writer" is a good answer. 4. These companies get the files of this project: ... All right? 5. In every project, or only here?

How hard somebody should think (low, medium, high ...) is a part of the member: `claude:opus:high`, `agy@a1:gemini-4-neon-high`. Ask only when the person brings it up; the suggestion is fine for most work. "I only use Neon" → `E models agy gemini-4-neon`.

Then `E setup --worker "..." --auditor "..." --tester "..." --share`, with `--default` for every project. Referee, architect and researcher take the suggestion unless the person asks. The team belongs to **this tool**: Claude Code can have another team than Antigravity. The rest of this page is for special wishes.

1. `E detect` shows installed tools, logins (accounts), plans, free quota, models and a suggestion.
2. The lead is the tool they talk to. Another lead → `E setup --lead <tool>` prints how to go on there.
3. Ask in small portions (2-4 questions at a time, with your question tool if you have one), only with tools, accounts and models that `detect` found, always with your suggestion marked. Skip what is already clear from the person's words.
   1. **Accounts:** "These logins were found: ... Is there another account of the same tool you want to use?" → `E account add <name> --tool <tool>`, then `E account login <name>`; the person signs in alone; `E account` then shows who it is, and `account confirm <name>` is needed when that is somebody else than before. Two names with `SAME PERSON` are one quota: say so.
   2. **Main workers:** who, and *how many at the same time*? Three ways to have several: different accounts, different tools, or one account several times (`*3` - all three use the same quota, so it is faster, not more).
   3. **Reserve:** who takes over when the workers reach their limit?
   4. **Auditors:** who, and one or two? Two = each checks every task and both must pass: finds more, costs double. Best from another company than the workers.
   5. **Referee, tester, architect, researcher:** one list with the suggestion; change only what the person wants.
   6. **Proof:** the test command (`detect` suggests one; none found → offer to have tests written as the first task; a syntax check proves nothing).
   - A `FREE plan` gets no main work: reserve only. Only one tool or model: say honestly that the same model can miss its own mistakes and that they should look at results too.
4. **May the files of this project go to these companies?** Say which ones (`setup` names them). Asked in every project; without a yes no agent starts; after the yes: `E setup ... --share`.
5. **Where should this team work?** Only here → `E setup ...`. In every new project → add `--default`. For all tools they open → add `--all-tools`.

   Example: `E setup --worker "agy@a:m1 + agy@b:m1*2, claude:sonnet" --auditor "claude:opus + codex" --check "npm test"` (only what was chosen; the rest is filled with the suggestion). `+` side by side, `*2` twice at the same time, `,` reserve.
6. Show the team in plain words. `E doctor` tries every member for real (about 2 minutes, a little quota): useful after such a choice. Replace what is `BROKEN` together with the person.

**Another tool has a team here:** `E start` proposes that one. An own one → the steps above, the other tool keeps its team. Copy by hand: `E setup --like <tool>`.

**Later changes:** "make X the worker", "add a second auditor" → `E role auditor="claude:opus + codex"`. A default team exists → ask "only here or everywhere?"; everywhere → then also `E setup --default`. `E team` shows everybody, `E account` all logins with the quota that is left.

**Files with passwords:** `.env`, `*.pem`, `*.key`, `credentials.json` and the like never reach an agent; the program's own checks can use them. Harmless ones that the agents need (test certificates) → `E setup --visible "test/certs/**"`, after the person's yes. This guards against accidents. It does not stop an agent that looks for them on purpose, on the computer or in the git history: a key that was ever committed should be changed. `start` warns when password files are in the history, and every agent is told not to read old versions; that is a rule for the agent, not a lock.
