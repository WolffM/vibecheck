# src/audit/config.ts

Single-lane finding (below the corroboration gate — one signal, weigh accordingly) · firing: deadcode · 6 lanes applicable · anchor `c240ff18bf99`

### deadcode — 3 of 5 exported items unconsumed

| item | line | action |
|---|---|---|
| `DEFAULT_AUDIT_CONFIG` | 45 | un-export — used inside this file |
| `ResolvedLaneConfig` | 10 | un-export — used inside this file |
| `ResolvedDuplicationLaneConfig` | 14 | un-export — used inside this file |

Items marked *un-export* are live code — only their `export` keyword is unconsumed. Remove the keyword; deleting the symbol would break this file.

### If this finding is wrong or accepted

```
vibecheck wontfix|noise|justify "deadcode:src/audit/config.ts" --reason "..."
```
