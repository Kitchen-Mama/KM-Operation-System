<!-- r3 masked copy -->
> **r3 遮罩副本**（候選，未核准不外傳）：出處指標 `ROUND/LB/PERMISSION-BOUNDARY.md`，原檔 sha256 `1eb069472dddf1dd5215d0cc0cbcbb847524e270633a8243d293ce9d0eeff6ee`；只把絕對路徑換成 `<WORKSPACE>`（原作者工作區根目錄）／`<USER-HOME>`／`<ABS-PATH-MASKED>`，共 0 處；其餘內容逐字未改。合成資料工程證據，不含真資料。

# Planning SQL: comparison vs operational call boundary (lane LB, round l, 2026-12-21)

Local candidate only, synthetic data only.

**There is no privilege boundary today.** A COMMENT is a label, not a protection. Nothing here opens a public entry:
- 0034 adds no GRANT, REVOKE, role, RLS, policy, API schema exposure or Supabase object.
- The six columns stay OPEN.

The facts below come from the disposable test database: `source_gate.test.cjs` scenario SG08, on both roots. Those facts are RLS tables 0, policies 0 and roles other than the bootstrap superuser 0. They also show that PUBLIC may EXECUTE every planning function listed. Everything else is reading the migrations.

## 1. Objects by role in the design

| object | since | class | what it answers | refuses / gates |
|---|---|---|---|---|
| `staging.fc_condition_4b(d1)` | 0032 | **comparison** (per-row reading) | 4B / RC-5 reading of every landed FC row, D1 RETAIN or NORMALIZE | nothing (reads cell TEXT; no cell kind) |
| `staging.v_six_d4_4b_condition_d1retain` | 0032 | comparison | the same, D1 RETAIN | — |
| `staging.listing_condition_rc5(d1)` | 0033 | comparison | RC-5 reading of every listing row per D1 | — |
| `staging.fc_planning_new_candidate(d1,d4,d5)` + 6 `v_fc_planning_new_cand_*` views | 0007 / 0032 / 0033 | **comparison** (every option, incl. 4B-incompatible history) | NEW rows per option set | unknown option code only |
| `staging.v_six_d1_retain` / `v_six_d1_normalize`, `v_fc_planning_review_set`, `v_six_invariant_review_required` | 0007 / 0032 | history / comparison | pre-RC-5 / pre-4B readings | — |
| `staging.six_cell_read_error_rows()` | 0033 | diagnostic (no longer used by planning after 0034) | ERROR cells, 9 columns | — |
| `staging.six_source_cell_untrusted()` | **0034** | diagnostic | PLACEHOLDER / ERROR / BOOLEAN / DATE_SERIAL cells of the decisive columns | — |
| `staging.fc_planning_source_gate(d1)` | **0034** | diagnostic, every FC row | gate_class + reasons; nothing dropped | D1 OPEN / unknown (from fc_condition_4b) |
| `staging.fc_planning_operational(d1,d4,d5)` | 0033, body replaced by **0034** | **pre-gate row set** (the name is kept because existing callers and suites read it) | NEW_TRUSTED rows only | A-D4 not 4B_COMPATIBLE. It does **not** refuse D1 NORMALIZE and does **not** say whether the set is complete |
| `staging.fc_planning_operational_status(d1,d4,d5)` | **0034** | operational answer (one row) | OPEN / REFUSED / NO_SOURCE / INCOMPLETE / INCONSISTENT / COMPLETE + counts | never raises for a refusal |
| `staging.fc_planning_gate_assert(d1,d4,d5)` | **0034** | operational gate | — | raises SIX_OPTION_4B_INCOMPATIBLE, SIX_D1_NORMALIZE_NOT_STORED, SIX_OPTION_NOT_PLANNABLE, SOURCE_GATE_NO_FC_SOURCE, SOURCE_GATE_INCOMPLETE, SOURCE_GATE_INCONSISTENT |
| `staging.v_fc_planning_new_active` | 0007, re-pointed by 0033 and **0034** | **the operational surface** | the planning rows of the stored selection, only when COMPLETE | everything the assert raises; OPEN gives 0 rows |
| `staging.six_option_selection` (table) + triggers `tg_six_selection_guard` (0007), `tg_six_selection_4b_gate` (0033) | 0007 / 0033 | decision record (write) | — | REJECTED options; new 4B-incompatible A-D4 values |
| `staging.six_option_catalog` (table) | 0007 / 0032 | option catalog (write) | — | nothing beyond its own CHECKs (a status edit is possible; 0033 made the gate code-based, not status-based) |

## 2. Who can call what today

| fact | value | consequence |
|---|---|---|
| formal DB roles (planner, engineer, importer, API) | **0**. The only role is the bootstrap superuser of the disposable server (`km_test`). | Every object above is callable by that superuser, including the comparison functions, the pre-gate row set, the selection table and the catalog. |
| function EXECUTE | Default ACL, **PUBLIC EXECUTE** on all 9 planning functions (SG08). | Any future role could call them; the functions are SECURITY INVOKER, so it would still need SELECT on `raw.*` / `staging.*`. |
| table / view privileges | Default: **owner only** (relacl NULL; `v_fc_planning_new_active` has no grant). | Today only the owner / superuser reads any planning row. This is a default, not a designed boundary. |
| RLS / policies | **0 / 0** | No per-company / per-scope isolation. |
| API exposure (PostgREST / Supabase) | **none configured, not verified** | The public entry stays closed only because nothing exposes these schemas. 0034 does not change that. |
| COMMENT "COMPARISON / HISTORY / PRE-GATE" | labels only | A caller that ignores them gets comparison rows, or the pre-gate rows with D1 NORMALIZE, and no completeness answer. |

**The operational contract is therefore a convention until roles exist:** operational readers use `v_fc_planning_new_active`, or `fc_planning_operational_status` then `fc_planning_operational` only when the state is COMPLETE. Nothing in the database forces a reader onto that path.

## 3. Unfinished permission boundary (engineering list, not an Owner question)

1. **Roles.** Define at least `planner_read` (operational surface only), `engineer_compare` (comparison + diagnostics) and `importer` (raw append). An owner role keeps DDL. None exists.
2. **REVOKE EXECUTE FROM PUBLIC** on `fc_condition_4b`, `listing_condition_rc5`, `fc_planning_new_candidate`, `fc_planning_operational`, `six_cell_read_error_rows`, `six_source_cell_untrusted` and `fc_planning_source_gate`. Then GRANT them to `engineer_compare` only.
   - Not done here. In a role-less database a REVOKE would protect nothing.
   - Its down cannot restore the NULL (default) ACL byte-exactly with GRANT; it needs a reviewed migration of its own.
3. **The pre-gate set is still callable with D1 NORMALIZE.**
   - Today `fc_planning_operational` answers D1 NORMALIZE and partial sets, because r_d2_gate G05–G10 (round k) read it with D1 NORMALIZE as a comparison.
   - **Proposed next step:** give `planner_read` only `v_fc_planning_new_active` (or the status / assert pair). Separately, either rename the pre-gate function or point those r_d2_gate scenarios at the comparison surface. That is an integrator / Codex decision.
4. **Selection authority.** Any owner-level session can write `six_option_selection`. The triggers refuse only REJECTED and 4B-incompatible A-D4 values. Who may record an Owner decision is not modelled. That is an Owner role question for later; it is not asked now.
5. **Catalog authority.** `six_option_catalog` is writable. A status or description edit is not audited by a trigger.
6. **D1 NORMALIZE evidence.** No table holds a stored, normalized listing version or an approval reference.
   - Operational NORMALIZE stays refused (SIX_D1_NORMALIZE_NOT_STORED) until a reviewed migration adds both.
   - The evidence must be writable only by a role that is not the planner.
7. **Batch currency.** Every landed batch is in scope, as in the 0007 design. `raw.*` is append-only.
   - One held row in an old batch therefore keeps the operational surface refused.
   - This fails closed, but a reviewed batch-selection rule (which snapshot is current) is needed before real use.
8. **RLS / multi-company isolation and Supabase exposure:** not designed, not verified.
