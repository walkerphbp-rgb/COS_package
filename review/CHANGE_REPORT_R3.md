# COS_package — Round 3 Change Report (documentation-only)

Date applied: 2026-11-28. Responds to: Team A Round 2 Inspection Findings.
Scope: `SECURITY_BOUNDARIES.md` and `GENERAL_CHIEF_OF_STAFF_FINAL_SPEC.md` only.

## Input limitation (please read first)
The Round 2 ZIP supplied to this pass contained only `SECURITY_BOUNDARIES.md`, `GENERAL_CHIEF_OF_STAFF_FINAL_SPEC.md` and `render.example.yaml`. These were NOT supplied: `CHANGE_REPORT.md`, `02_changes_vs_round1.diff`, `06_archive_integrity_report_r2.txt`, `mission_chain.js`, and any Test 16/17 evidence files. Consequences:
- This report is a standalone Round 3 addendum. The original `CHANGE_REPORT.md` was not edited; merge this into it if Team A wants one file.
- The `mission_chain.js` line 43 reference (item 1) comes from Team A's findings and was not re-checked against the source.
- No Test 16/17 evidence could be recovered, so items 2 and 6 are resolved by qualification, not by new evidence.

## Corrections
| # | Finding | Resolution | Where |
|---|---|---|---|
| 1 | `INJECTION_PATTERNS` location | Now `mission_chain.js` line 43 (per change report; not re-verified here). Test 17 file kept only as the historical scenario runner. | SEC §4 |
| 2 | Test 17 live vs mock | 9/9 labelled carried-forward historical evidence, mock mode as recorded (`TEST_FINAL` `mode: MOCK`). Live acceptance not claimed. Unverified list stated: original output, whether any `--live` run occurred, real-provider success-path grounding, behaviour against `gate.js`. New legend tag `[CARRIED-FORWARD — HISTORICAL]`. | SEC provenance note, §5, evidence index; SPEC §12 row 17, §13 |
| 3 | `execute()` vs `gate.js` | Canonical gate = `gate.js` (SEC §16). Test 17 evidence attributed to legacy `execute()` (now `legacy_execute.js` fixture); Tests 20/21 attributed to the canonical gate. No claim that Test 17 exercised `gate.js`. | SEC provenance note, §6, §9, §13, §16, evidence index; SPEC §2 note and diagram, §10, §11, §14, §15 |
| 4 | Approver identity | Defined as authenticated token-name attribution only. Explicitly not established: per-person authentication, per-person authorisation, non-repudiation. Legacy `approve()`/`reject()` carry no identity. Per-person authn/authz stays a production requirement. | SEC §8, §14; SPEC §11, §14, §15 |
| 5 | 2026-09-20 date | Described as an earlier historical edit, not the reconciliation date. The `[TESTED — updated 2026-09-20]` relabel is retained as an unverified claim and not relied on. Round 3 date (2026-11-28) added to banners. | SEC §5 and banner; SPEC banner, §13 |
| 6 | Test 16 v2 7/7 vs 27/27 | Both retained and distinguished: 7/7 = historical result at extraction (carried forward; original file not in ZIP); 27/27 = present `test16_v2.js` in CI with widened policy. No one-to-one mapping claimed. | SEC §2, §12, evidence index; SPEC §9, §12 row 16 v2 |

## Behavioural effect on status labels
- Test 17's `[TESTED]` Test-17-derived bullets are now explicitly bounded by the provenance note; no label was upgraded.
- The grounding success-path item moved from `[TESTED — updated 2026-09-20]` back to `[LIVE-VALIDATION PENDING]`, which matches the spec's existing position.

## Observations NOT changed (outside the six corrections)
- SPEC §13 refers to the "project completion statement (§15)"; the completion statement is the final section, and §15 is deployment requirements.
- `INJECTION_PATTERNS` line 43 and the Tests 20/21 results should be confirmed by Team A against source and logs.

## Boundaries kept
Documentation only. No source, schema, workflow or dependency change; no file deleted or renamed; `archive/` inclusion decision untouched; `render.example.yaml` byte-identical; no commit, push, deployment or Zip2Git upload.
Team A retains acceptance and upload authorisation.

---

# Final bounded correction pass (2026-11-28)

Changes made, and only these:
1. `GENERAL_CHIEF_OF_STAFF_FINAL_SPEC.md` §13: the categorical statement that the live run "has not yet happened" is replaced. It now says the original run output is unavailable, that whether a `--live` run ever took place cannot be verified from the inspected package, and that live acceptance is therefore not claimed (consistent with `SECURITY_BOUNDARIES.md` §5). It adds no new evidence. The remainder of the sentence (a retained-output `--live` run remains a precondition for the completion statement) is kept. Focused diff: `review/diffs/final_pass_s13_only.diff`.
2. `upload_candidate/` restored to the three-file repository package, with `render.example.yaml` byte-identical to the Round 2 copy (verified with `cmp`).
3. Manifest and checksums rebuilt; the file set of `upload_candidate/` was checked as exactly three files.

Not touched: the five earlier corrections, `SECURITY_BOUNDARIES.md`, source code, `archive/`, historical Test 16/17 evidence. No tests were run. Nothing was committed, pushed, deployed or uploaded.
The Zip2Git requirement stands: Change Summary must show 3 modified, 0 added, 0 deleted. Team A should confirm that on the device before any upload; I cannot observe it.
