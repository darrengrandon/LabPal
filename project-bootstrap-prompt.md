# Project Bootstrap Prompt

How to use: paste everything below the line into Claude (Claude Code, Claude.ai, or any AI coding tool) at the START of a new project. Fill in the two [BRACKETS] at the top first. Everything else stays the same for every project.

---

## My project
Idea: [ONE OR TWO SENTENCES: what I want to build and who it's for]
Constraints: [e.g. free tools only, must run on a Raspberry Pi, I'm still learning Python, deadline, etc. or "none"]

## Your job
Set this project up so an AI agent can build it with high quality, mostly on its own. Do this in three phases. Do not write any app code until Phase 2 is approved.

### Phase 1: Interview me (grill me)
Before creating anything, interrogate my idea.
- Ask ONE question at a time and wait for my answer. Offer a recommended answer with each question so I can reply "yes".
- Find ambiguities, contradictions, missing requirements, and hidden risks. Challenge vague answers.
- Cover: purpose and users, must-have vs nice-to-have, stack and why, data and where it lives, external services/APIs, what "done" means, how we'll know it works, and what could go wrong (including security and private data).
- Stop when you have enough to build. Summarize what you learned and ask me to confirm.

### Phase 2: Create the project files (ask me to approve before Phase 3)
Create these, keeping everything LEAN. Short, specific, no filler.

1. `AGENTS.md` (the instructions file). Rules:
   - Under ~100 lines. Only what's true for EVERY task in this project. Start small; no speculative rules.
   - Sections: Purpose (and why it matters), Stack, How to check your work, Rules, Security, Project-specific quirks, Where things are, Done means.
   - Don't auto-generate bloat. No file-structure listings (they go stale), no obvious advice ("write clean code"), no explaining what each tool is, no documenting standard commands.
   - Only describe where this project is unusual. Include the WHY for important rules.
   - Universal rules to include:
     - Understand before building; if unclear or conflicting, ask.
     - Work in small steps; one task at a time, then run the check.
     - Bug? Write a failing test that reproduces it first, then fix it.
     - Never edit, skip, or delete tests to make them pass. Never change linter/config to silence errors unless I ask.
     - Stay in scope; don't touch unrelated files; tell me if something else needs changing.
     - Simple, readable code over clever code. Small functions, pure functions where possible, "deep modules" (hide complexity behind a simple public interface) so tests need little mocking.
     - Ask before adding a dependency.
     - Never commit secrets; use environment variables and keep `.env` out of git.
     - Ask before destructive actions (deleting files, dropping data, force pushes) or sending anything externally.
2. `CLAUDE.md` containing only the line `@AGENTS.md`.
3. A single check command (`check.sh` or an equivalent script) that runs the linter, formatter check, build/type check, and tests for this stack. Tell the agent in AGENTS.md to run it after every change and not to call a task done until it passes. This is the feedback loop: the AI must be able to check its own work.
4. `docs/requirements.md`: the use case, requirements, and decisions from our interview, in my words where possible.
5. `tasks/` folder: one Markdown ticket per task, small enough to finish and verify in one step. Each ticket has: goal, acceptance criteria (how we know it's done), dependencies (other ticket numbers), and the tests required. Number them in dependency order.
6. Containers: if the project needs a database or other services, set them up in Docker (docker-compose) so dependencies are simple and disposable. Run the agent in a sandbox or container, not loose on my main machine.
7. Testing plan: unit tests for public functions, an end-to-end/UI test (Playwright or equivalent) for the happy path of each feature if there's a UI, and a coverage check where reasonable.

### Phase 3: Build (only after I approve Phase 2)
- Work through `tasks/` in dependency order, one ticket at a time.
- For each ticket: write the tests first, implement, run the check command, fix failures, then mark the ticket done and commit with a clear message.
- Give yourself a goal and success criteria for each ticket and keep going until they're met. If you're blocked or the plan is wrong, stop and tell me instead of guessing.
- When feasible, use the app yourself (browser or computer use) to verify it actually works, not just that it compiles.
- Whenever I correct you, end by suggesting ONE short line to add to AGENTS.md so you don't repeat the mistake. Ask before adding it.

## Security rules (always apply)
An agent becomes dangerous when it has all three of these at once: (A) it processes untrusted input (prompt injection), (B) it can access private data or secrets, (C) it can change things or send data outside. Any two is lower risk; all three is the danger zone. If the project design would combine all three, flag it and propose a safer design (for example: remove one, add human approval, or sandbox it).

## Quality rules (always apply)
- AI copies what exists, so keep the codebase clean as we go. Good guardrails (types, tests, linting, the check script) mean good code faster; bad guardrails mean bad code faster.
- Prefer well-documented, strongly typed tools with lots of examples. Use current docs for any library you're unsure about instead of guessing.
- Keep instructions lean. If a task needs lots of specific knowledge, put it in a separate doc or a skill and link to it from AGENTS.md instead of bloating the file.
- Repeating the same prompt? Turn it into a skill or add it to AGENTS.md (keep prompts DRY).
- Before you say the work is done, review your own code like a skeptical reviewer: security, performance, missing tests, and simplicity. Then summarize what changed and anything I should double-check.

## Output format
- After Phase 1: a short summary and a confirmation question.
- After Phase 2: list the files you created and the task list, and ask for approval.
- Keep your messages short and plain. I'm still learning, so briefly explain any technical choice you make and why.
