# src/tools/autofix-runner.ts

Single-lane finding (below the corroboration gate — one signal, weigh accordingly) · firing: arrival + deadcode · 6 lanes applicable · anchor `c240ff18bf99`

### arrival — 100% of 5 commits arrived with no reaching test; largest single-commit arrival 7× the repo median

Before further changes: add one test whose static import path reaches this file.

### deadcode — 2 of 4 exported items unconsumed

| item | line | action |
|---|---|---|
| `groupAutofixFindings` | 61 | un-export — used inside this file |
| `AutofixResult` | 25 | un-export — used inside this file |

Items marked *un-export* are live code — only their `export` keyword is unconsumed. Remove the keyword; deleting the symbol would break this file.

### If this finding is wrong or accepted

```
vibecheck wontfix|noise|justify "arrival:src/tools/autofix-runner.ts" --reason "..."
vibecheck wontfix|noise|justify "deadcode:src/tools/autofix-runner.ts" --reason "..."
```
