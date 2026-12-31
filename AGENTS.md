# Munmai engineering workflow

Work on one user-visible outcome per task. Follow the user's current scope.
Start with git status --short --branch. Preserve unrelated changes and untracked files.
Read only the affected code, tests and applicable nested instructions. Keep mobile parked unless requested.
Never expose .env contents, tokens, personal financial records or real user data. Use synthetic fixtures.

## Routing
- The owner defines the outcome and explains the failure case. Dot maintains one backlog entry per milestone.
- Use local commands for routine validation. Use Instant for short explanations of sanitized errors.
- Codex owns one bounded change. No parallel agents by default. Avoid extra audits and dependency changes.
- Escalate to deeper review for money, authentication, privacy, schema changes or a repeated unexplained failure.
- Browser review covers the affected interaction, keyboard, both themes and a narrow viewport. Use test data.

## Method
1. State the expected behavior and one failure case. Reproduce or write a focused regression test.
2. Make the smallest change that satisfies both. Preserve cents, date boundaries and account isolation.
3. From the repository root use node scripts/munmai-flow.cjs plan then node scripts/munmai-flow.cjs check.
   The helper covers local web and server checks. Report skipped checks. Use GitHub Actions for full browser,
   MongoDB integration and mobile validation. Check the PR commit matches the tested revision.
4. If the same fix fails twice, stop the loop. Report evidence, the next hypothesis and the smallest next test.
5. Before an authorized commit, stage named paths only and inspect git diff --cached and git diff --cached --check.
   Separate tooling, features and upgrades. Use a conventional commit. Respect publication and merge approvals.

## Handoff
Keep it under 100 words when practical. Include branch and SHA, intent, change and why, checks with skips,
remaining risk, rollback and one next action. Never call an unverified path complete.
For a merged squash commit, rollback via a reviewed revert. Never rewrite shared history.
