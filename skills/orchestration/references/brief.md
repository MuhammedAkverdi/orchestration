# Brief template (keep it under 80 lines)

```markdown
# <task in one sentence>

## Why
<what is wrong or missing today; one real example: input -> wrong result>

## Do
<exact behaviour. Every rule with its edge cases: empty, zero, too large, wrong type, twice, at the same time>
<when unsure: which side is the safe one?>

## Where
<file:line of the places that matter; helpers to reuse; one existing test as a style example>

## Do not
<what must stay as it is>

## Done when
<tests to write: for each rule one good case and two bad ones; the check command passes>
<the words a person will see: exactly as in your --step "see ...">
```

- The agent knows nothing of your conversation. What is not in the brief does not exist.
- `file:line` instead of pasted code. No "improve", "clean up", "as discussed".
- Do not hide doubts: write "open: ..." and ask the person before you start the agent.
- Auditors get this brief too. A requirement that is only in your head cannot be audited.
