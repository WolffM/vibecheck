# src/audit/runners/scc.ts

Single-lane finding (below the corroboration gate — one signal, weigh accordingly) · firing: deadcode · 5 lanes applicable · anchor `c240ff18bf99`

### deadcode — 2 of 4 exported items unconsumed

| item | line | action |
|---|---|---|
| `SCC_PINNED_VERSION` | 13 | delete after verification |
| `SccFileMetrics` | 15 | un-export — used inside this file |

Items marked *un-export* are live code — only their `export` keyword is unconsumed. Remove the keyword; deleting the symbol would break this file.

### If this finding is wrong or accepted

```
vibecheck wontfix|noise|justify "deadcode:src/audit/runners/scc.ts" --reason "..."
```
