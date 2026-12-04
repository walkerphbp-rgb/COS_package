# Coding workflow

For any coding task, use these skills in order:

1. repository-inspection (read-only; state findings and assumptions)
2. minimal-implementation (smallest correct change)
3. testing-and-validation (run tests; report passed/failed/skipped/not run)
4. independent-review (final diff check and report)

## Rules
- Do not edit anything until step 1 is done.
- If the request is ambiguous or needs a larger change, stop and ask first.
- Never say a task is done without evidence from step 3.
- Skip the workflow for non-code questions and trivial one-line edits.

## Authorisation (overrides the workflow above)
- The owner (Paul) must explicitly approve each commit, push, merge and deployment, and any Render or B2 access. Planning or review does not confer implementation authority.
- Run tests only when asked, or when the owner has approved the change. Never run tests, scripts or checks against production, Render or B2 without explicit approval.
- Cost stays at $0: no paid services, plans or new permissions without approval.
- Never print, store or commit tokens or credentials.

## GitHub connector
- If a GitHub connector or MCP server is available, use it for step 1 (read files, list structure) instead of guessing paths.
- Treat the connector as read-only: do not claim a change is committed, pushed or applied through it.
- Propose changes as a diff or file contents for the user to apply, and say clearly that they are not yet applied.
- If the connector is unavailable or a read fails, say so and ask for the file instead of assuming its contents.

## Evidence
- Label results as directly observed, connector-reported, inferred or unavailable.
- A review by Claude of Claude's own work is not independent verification; CI and tests are the objective checks.

## COS_package facts
- Node 22.5+ (node:sqlite), no runtime dependencies; tests run with `npm test` and in CI (`.github/workflows/tier-rules.yml`).
- Every new runtime module must be added to the Dockerfile COPY list.
- Immutable core: evidence, risk classification, approval, execution gate, verification, audit. Never weaken it.
- The Step 3 research branch is frozen: never merge it into main.
- Keep changes minimal: reuse the existing architecture and add nothing speculative.
- When uploading via Zip2Git, the ZIP root must be the repository root contents (no wrapper folder). Check the Change Summary before pushing.
