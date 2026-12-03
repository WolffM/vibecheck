# src/audit/lanes/smells.ts

Single-lane finding (below the corroboration gate — one signal, weigh accordingly) · firing: deadcode · 6 lanes applicable · anchor `c240ff18bf99`

### deadcode — 3 of 5 exported items unconsumed

| item | line | action |
|---|---|---|
| `ANY_DENSITY_SCALE` | 16 | un-export — used inside this file |
| `buildSmellsLane` | 37 | un-export — used inside this file |
| `SmellsLaneEntry` | 20 | un-export — used inside this file |

Items marked *un-export* are live code — only their `export` keyword is unconsumed. Remove the keyword; deleting the symbol would break this file.

### If this finding is wrong or accepted

```
vibecheck wontfix|noise|justify "deadcode:src/audit/lanes/smells.ts" --reason "..."
```
