# Order Planning Gap Evidence and Zero Suggestion Refresh

Parent: `f60835f2`. User explicitly requested fixes, Gap explanation links, and push to main on 2026-12-12. Apps Script deployment and Live business writes are not authorized by that Git push request.

## Changes

- A fresh canonical `NO_ACTION` with three explicitly known zero tier facts may regenerate the **existing exact scope/cycle** active monthly draft. It does not create an all-zero draft. The same ID is reused, quantities are not added, and manual quantities/notes and submitted/cancelled tiers are preserved. Even an overwrite confirmation cannot erase manual decisions on this zero transition. An all-zero draft is not formal cancellation.
- Demand Summary Gap values, including zero, open a read-only explanation. It shows the same run's demand, due-date supply consumption, allocated overseas/factory offsets, unrounded new need, carton batch and carry, current-month consumption and dated incoming references. Gap is destination shortage **before** overseas/factory offsets; production batch is the procurement quantity.
- The main Factory Stock cell now shows the same-run **consumed factory credit across T1-T4**, not a forecast-weighted share of a physical pool. Historical rows lacking complete evidence say `Recalc needed`; provisional rows show no confirmed number. Physical warehouse stock remains in the separate factory inventory detail.

## Evidence Contract

`GAP_TRACE_V1:` is one URI-encoded JSON segment in the existing `order_planning_gap.note`, before its final `CALC` identity. No column or table is added. The server captures existing calculated facts only; no demand, allocation, incoming admission, carton, timing or ordering formula changes.

The payload binds company/country/marketplace/SKU/calculation month and calculation date, and contains every contributing line's four tier ledgers. Dated incoming references are capped at 60 per line with an explicit omitted count; the ledger totals always include all admitted events. Missing or oversize evidence is omitted wholesale, never partially asserted. Encoded evidence is below 40,000 characters; the final cell is below 45,000. The existing human-warning budget and untruncated final CALC identity are preserved separately. Read-side warnings skip this structured segment.

The page requires READY/current/proven materialized data, exactly one parseable evidence segment, matching scope/date/month, all finite nonnegative tier facts, destination/net-need arithmetic, and exact agreement with stored demand/gap/batch/use/carry totals. Historical, malformed, foreign-scope or mismatched evidence is unavailable, not reconstructed from today's FC or stock. This is explanatory provenance, not a cryptographic signature or new calculation authority. It feeds neither Calculate, AI Plan nor Send.

## User Installation

`APPS_SCRIPT_SYNC_REQUIRED = YES`
`BUNDLE_REBUILD_REQUIRED = YES`

This is a delta on top of the complete `f60835f2` backend (including the earlier 229d4abe / 96863b40 prerequisites). Replace all five together from `GS-UPDATE`:

1. `01_router.gs`
2. `42_api_v1_recommendation_workspace.gs`
3. `43_api_v1_gap_materialization.gs`
4. `63_api_v1_system_health.gs`
5. `90_generated_supply_planning_bundle.gs`

Save and update the existing Web App to a new deployment version. Refresh Pages after the GitHub build completes. The previous policy remains read-compatible but cannot start AI Plan with this frontend. Do not overwrite an active Calculate job mid-run: let the current run finish, then install and run a fresh calculation to obtain explanatory evidence. An old result remains calculational history but has no new trace.

Do not automatically run AI Plan or Send, backfill old drafts, cancel orders, change triggers/properties, perform intake or touch C15. After installation and fresh Calculate, verify readiness and sample the explanation before manually running AI Plan. A zero recommendation refreshes only when AI Plan is explicitly run (or an already-authorized scheduled refresh executes).

## Verification

Local synthetic regression only, not Live acceptance. The two-company fixtures replay the previously audited quantities, not a fresh Live snapshot:

Final release identity: policy `e08697948189d6b6d75a5361841cfd978c0ccff527b1790aa87cf0693b47586a`; generated 65-module bundle `d2cbd4641f178af23406bb907899fb5d1f6e4141f5ee268f4ae970bc459e5685`. Publication uses the repository's comment-stripped builder with executable-AST equivalence, not a hand-edited bundle.

Completed 2026-12-13 (Asia/Taipei): 18 targeted files / 124 Node test entries passed, 0 failed; three additional legacy lifecycle/scope/coexistence suites passed 181 internal assertions (95 + 36 + 50). Two offline Playwright suites passed at 1440px and 390px: Gap evidence and the pre-existing stock/Ongoing refresh workflow. These do not include or reclassify the known pre-existing legacy failures below. No Live business write, Apps Script deployment or C15/intake run was performed.

- CO1100-R / ResUS / US Amazon: opening 3,901; December remaining demand 9,677; dated supply is not usable before its due date. T1 destination gap 8,189 minus overseas 320 minus factory credit 1,749 gives unrounded need 6,120. T1-T3 batches remain 6,120 / 0 / 12,240, total 18,360.
- CO1100-R / ResTW / CA Amazon: opening 718 plus December admitted incoming 1,597 minus December remaining demand 885 leaves 1,430; Jan 729, Feb 343, Mar 343 leave 15; all three new batches remain zero.
- `assets/tests/planning-gap-proof-20261212.test.cjs`: zero refresh, manual/terminal protection, refusal cases, two-company reconciliation and evidence fail-closed states.
- `assets/tests/planning-gap-proof-browser-20261212.cjs`: desktop/mobile, zero and historical/provisional states, references, modal geometry, Escape/focus return, manual quantity unchanged; network blocked.
- Deterministic bundle and release/module pins are checked locally. No claim that every Live station is bug-free or that local test passes are Live acceptance.

The historical Site Inventory display test now expects 0 for an overseas-fulfilled site, matching the already-approved column definition (rather than its obsolete expectation of 20). No production formula was changed for that assertion.

Known pre-existing legacy regressions remain outside this fix: `factory-contention-prepass-f1-4b-fm7r2gb.test.js` (previously recorded) and `s5-r7a-write-execution-wiring.test.js`. The latter was run against both this candidate and a read-only in-memory `f60835f2` source overlay: the same A2/C1/C2/D1 failures and missing-row crash occur on the parent. Its old pre-merged-production fixture / source-text assertion is not updated or counted as passing. The current real GS job/locked-writer chain, including the new NO_ACTION transition, passes separately.

## Next Instruction for Claude

Review this release's code and test evidence; update source history and rule/case documents for the zero-existing-draft transition, actual factory credit display and GAP_TRACE_V1 evidence. Keep local synthetic tests, Git remote verification, Owner install report, independent backend identity and Live acceptance separate. Preserve earlier records and frozen C15 hashes. Do not infer GS installation, Live correctness or cancellation from a push, a DONE job, or T1-T3 being zero. No intake, SQL/Server work, AI Plan, Send or deployment is authorized by the documentation review.
