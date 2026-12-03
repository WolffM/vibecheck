# src/audit/lanes/consistency.ts

Single-lane finding (below the corroboration gate — one signal, weigh accordingly) · firing: deadcode · 6 lanes applicable · anchor `c240ff18bf99`

### deadcode — 5 of 7 exported items unconsumed

| item | line | action |
|---|---|---|
| `CONSISTENCY_CATEGORIES` | 32 | un-export — used inside this file |
| `copyArtifactBase` | 50 | un-export — used inside this file |
| `findCycleMembers` | 67 | un-export — used inside this file |
| `CategoryFinding` | 161 | un-export — used inside this file |
| `ConsistencyLaneEntry` | 169 | un-export — used inside this file |

Items marked *un-export* are live code — only their `export` keyword is unconsumed. Remove the keyword; deleting the symbol would break this file.

### If this finding is wrong or accepted

```
vibecheck wontfix|noise|justify "deadcode:src/audit/lanes/consistency.ts" --reason "..."
```
