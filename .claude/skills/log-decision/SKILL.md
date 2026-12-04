---
name: log-decision
description: Add a numbered design decision (Dn) to .worklog/README.md and tag commits with its trailer. Use whenever a real choice between alternatives is made (architecture, data, testing, tooling, interface, agent setup).
---

# Log a decision

1. Open `.worklog/README.md` and find the highest existing `### Dn.` heading. The new one is `D(n+1)`.
2. Insert the entry before `## Anything else`, using the template fields: When (day 1-5), Area, Context, Options considered (at least two), Choice, Why (include trade-offs), Agent's role (what was asked, where the human steered or overruled), Commits, Looking back.
3. Keep it to a few lines per field and the whole file under 200 lines. No names, emails or paths.
4. Commit the entry together with the first code that carries the decision out (or before it).
5. End every commit message that carries it out with a last line `Decision: Dn` (one line per decision).
6. Afterwards, fill the Commits field with short hashes from `git log --grep="Decision: Dn" --oneline`.

Never squash, rebase or force-push: that breaks the link between the log and the history.
