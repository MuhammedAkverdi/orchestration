# Trying a result for real

Tests show that code does what a test says. A trial shows that the thing works for a person. It is also the only proof in a project without tests.

**Write the steps before the work starts**, from what the person asked for, not from the finished code. Two to six are enough: do the thing, then look for the result that only appears when it works.

```
--step "click Sepete ekle" --step "click Sepete ekle (2)" --step "see Toplam: 85 TL"
```

| Step | Does |
|---|---|
| `open /about.html` | opens another page of this project |
| `click Save` · `click Save (2)` | clicks what a person sees as "Save"; `(2)` = the second one |
| `type Name = Ali` | fills the field with that label, placeholder or name; also picks from a list, sets a date |
| `press Enter` | Enter, Tab, Escape, Space, Backspace, Delete, arrows |
| `see Total: 85` | waits up to 5 seconds until this text is on the page. **Only `see` proves something.** What a `type` step wrote into a field does not count; `Total: 5` is not found in `Total: 50` |
| `gone Loading` | waits until this text is no longer there |
| `wait 2` | seconds, at most 10; rarely needed |

Instead of a text, `#id`, `.class` or `[attribute]` works too. An uncaught error of the page makes the trial fail. It uses Chrome, Edge or Chromium of this computer in the background, with an empty profile; no browser → nobody has clicked, say so and let the person look.

**What is opened:** the project's `dev` or `start` command (package.json), otherwise the first `index.html`. Something else: `--page docs/demo.html` or `--serve "python -m http.server 8000"`.
**A program without pages:** `--cmd "node app.js 3 4" --step "see 7"`: it is run and its output is read.
**Not possible:** windows of other sites (pop-up logins), things inside an iframe, real payments, e-mails. Never put a password in a step.

- Give the same options to `run`; `go` then tries the work after the checks and before the audit. A trial that fails stops there: look who is wrong. The work → `resume <task> --note "..." --go`. Your step (a word was written differently) → `try <task> --step ...` with all steps again, then `go <task>`. Never bend a step until it passes: the text the person asked for decides.
- `try <task>` opens the finished work once more, `try` without a name shows the project as it is now. `--open` opens it in the person's own browser, `--stop` ends it. It ends by itself after about an hour. Plain pages can be reached from this computer only; the project's own program decides for itself, a `WARNING` says when it answers to the whole network: pass that on.
- Each trial runs in a clean copy of the finished work, with the person's `.env` files: it is the person's own program, like their own test.
