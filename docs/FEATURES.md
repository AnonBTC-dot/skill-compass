# Features and where the ideas come from

We studied similar open-source projects and took **ideas only**. No code or content was copied.
The most-starred one, roadmap.sh, is licensed for personal use only.

| Project                                                                 | Stars (Dec 2026) | Idea we adopted                                                                                                    |
| ----------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------ |
| [roadmap.sh](https://github.com/nilbuild/developer-roadmap)             | ~373k            | Every step has a status: done, in progress or skipped. An AI tutor knows your roadmap. A short quiz checks a step. |
| [JobMatchAI](https://github.com/wadekarg/JobMatchAI)                    | 42               | Paste a job posting and get the skill gaps against your profile.                                                   |
| [ai-career-copilot](https://github.com/Programmergyt/ai-career-copilot) | 29               | An agent workflow that goes from job description to gaps to plan.                                                  |
| [DevCompass](https://github.com/HeshMaddage/DevCompass)                 | —                | Prerequisites, time estimates and a practice project per stage.                                                    |

## Our feature set

Core capabilities (required by the brief):

1. **Skill profile:** skills with levels 1-5, years of experience, a goal (role, stack or project) and a daily time budget.
2. **Gap analysis:** starts from the skill graph. Goal skills plus their ancestors as prerequisites. The user can add or remove skills. It also shows what is already covered.
3. **Learning path:** steps in prerequisite order with hour estimates. Estimates are discounted for transferable skills ("you know Vue.js, so React.js is faster") and for years of experience.
4. **Progress check:** each step is todo, in progress, done or skipped. The check gives the next unblocked step, percent done, hours left and an ETA in days. Changing the goal replans and keeps finished work.
5. **Agent feature (Claude):**
   - Goal from text: paste a job posting or a project idea, and the agent maps it to skills in the graph.
   - Path coach: explains the order, what to skip and why, and adds a practice task per step.
   - Order debate: challenge the order ("Docker before SQL?") and the agent argues back or agrees, within the prerequisite rules.
   - Every agent answer says whether it came from the LLM or from the deterministic fallback, and why.

Extensions (tie-breakers):

- **Standup mode:** the next 20-minute session, which still works after a missed day.
- **Step quiz:** the agent writes three questions to confirm a step is done. There is a fallback self-check.
- **Fault injection:** a switch that makes the LLM time out, error or return garbage, to show the fallback live.
- **Export:** the learning path as Markdown.
