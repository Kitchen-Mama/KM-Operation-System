<!-- r3 masked copy -->
> **r3 遮罩副本**（候選，未核准不外傳）：出處指標 `<MAIN>/outputs/phase2-calc-timing-20261221/MB/RESULT.md`，原檔 sha256 `89a931aacce71e6aa348ef4dca9e65a6ecb6e453ba9559eabc215e79b435ee57`；只把絕對路徑換成 `<WORKSPACE>`（原作者工作區根目錄）／`<USER-HOME>`／`<ABS-PATH-MASKED>`，共 0 處；其餘內容逐字未改。合成資料工程證據，不含真資料。

# RESULT — lane MB, round m (2026-12-21): B1 then B2

Single-task format, from WORKING-AGREEMENT.

| field | value |
|---|---|
| Main goals | **B1**: actor isolation of `request_id` plus evidence for the 0034 source gate. **B2**: remove the list stub of the formal pilot (one authorised zero-write plan-card read). |
| Owner / writer | Owner: no new decision. Writer: lane MB (Claude), one writer per file (COMMON-RULES MB row). |
| Inputs | Round l `LA/RESULT.md` (actor-bound status, `receipt_actor.ts`, known residual "refused vs executed"), `LB/RESULT.md` + `PERMISSION-BOUNDARY.md` (0034, six engineering defaults), `LC/RESULT.md` + `REQUESTS.md` Q1 (CTL-851cf630d2 pilot, list stub), `MAIN/outputs/phase2-task-repair-l-review-20261221/CLAUDE-NEXT.md` §B + `SUMMARY.md`. Base: CODE `Local Server/phase2-local`, drift checked against the 369-file list (`logs/drift-start.txt`, `logs/drift-mid1.txt`; `tools/dbpkg/*` changed by another lane, not touched). |
| Dependencies | Integrator: run-all rows, the `r_d2_gate` G05 diff, migration-count pins (REQUESTS RQ-MB-1/2). MC2: 0035 in the DB pack (RQ-MB-3). |
| Scope / boundaries | Local only, synthetic only, 127.0.0.1 only. No git writes, no Production, no formal login / role. **Migration 0035 only**: 0001–0034 untouched, 0036 not used. Mutants only in `MB/iso/phase2-local`. |

States used: **已實作** / **已測** (with level) / **待技術覆核** / **待 Owner** / **未執行**.

---

## B1 — actor isolation and 0034 evidence

### B1 design (what changed)

**Leak (round l residual).** The receipt key was `(command_type, idempotency_key)`. A peer that re-used another actor's `request_id` was refused (`isOwnReceipt`), while a never-used id executed. The refusal itself proved that someone had used the id.

**Fix: migration `0035_actor_receipt_cell_presence`, part A.**
- The key `(command_type, idempotency_key)` is replaced by `uq_command_receipts_type_actor_key UNIQUE NULLS NOT DISTINCT (command_type, actor_id, idempotency_key)`.
- Every one of the **7 receipt lookups** now adds `AND actor_id = <actor resolved now>`. The lookups are in `command.ts`, `approve.ts`, `cancel.ts`, `confirm.ts` (×2), `external_ops.ts` and `ready_cancel.ts`. `isOwnReceipt` stays as a defence.
- The status queries were already actor-bound (round l `queryBoundCommandStatus`).
- `pg_store.ts` writes NULL-actor receipts. Its target is now `ON CONFLICT (command_type, actor_id, idempotency_key)`; NULLS NOT DISTINCT keeps one NULL-actor receipt per key.

**Public neutral contract.**
- A peer that sends the owner's `request_id` gets **exactly the answer a never-used id gives** (R05). That answer is its own fresh execution or its own refusal, under its own receipt.
- The peer's status query answers NOT_AVAILABLE, as for any id it never used.
- The owner's status and idempotent replay are unchanged (R04, status suite L-cases).
- **Not claimed:** timing is not uniform. The per-request advisory lock key is still the bare `request_id`, so a peer racing an in-flight owner waits for it (R03 records "peer waited on the advisory lock").

**0034 evidence: 0035 part B.**
- `staging.six_source_cell_missing()` lists every landed row whose decisive header is present in the header snapshot but which has **no `raw.source_cell`**.
- `staging.fc_planning_source_gate` (same signature and columns) reads those cells together with the untrusted ones, as `FC_CELL_MISSING:<h>` / `LISTING_CELL_MISSING:<h>`. The row becomes `HELD_UNTRUSTED_SOURCE`, the gate is `INCOMPLETE`, and the active view refuses.
- Never 0. Raw values and sources are kept. The six columns stay OPEN. D1 NORMALIZE is still comparison only. 4B / RC-5 / `fc_planning_new_candidate` are byte-unchanged.
- Down restores the 0034 body and comment byte-for-byte and the 0008 key by name. Down **refuses** while two actors share a `(command_type, request_id)` (`DOWN_REFUSED_RECEIPT_KEY_SHARED`).

### B1 checklist

| # | item | state | evidence / test level |
|---|---|---|---|
| 1 | Reproduce first: real two-connection race shows the leak | 已測 (real PG) | `logs/pgrun-race-prefix-ascii-1.out` (CODE before the fix): R01–R05 FAIL, 6 failed / 48 steps, log kept. Clean counterexample with the final test on the iso pre-state: `logs/pgrun-iso-pre-race-ascii.out`, exit 1, R01–R05 FAIL (5 / 48). |
| 2 | Barrier tests, 2 actors, same `request_id`, **all 7 reachable commands** (APPROVE, DRAFT create, MARK_READY, CONFIRM, DRAFT CANCEL, EXTERNAL_OPS_FACT, READY_CANCEL) | 已實作 + 已測 (real PG, both roots) | `persist/tests/ship_actor_race.test.cjs` + `_scenarios.ts`. Every racing actor has its own backend pid (R00).<br>R01 same body, R02 different body, R03 one transaction uncommitted (owner held after its receipt write; 9 in-flight races), R04 replay after commit (7×4 re-sends), R05 existence oracle (owner id vs never-used id, plus OTHER company), R06 bookkeeping (185 receipts: own sender only, at most one per (command, actor, id)).<br>`race-fixed-ascii-2` 49/49 and `race-fixed-zh-1` 49/49 (7 scenarios); rerun in the final regression below. |
| 3 | No actor gets the other's receipt / ids; nothing written on the peer's behalf | 已測 (real PG) | R01–R04 check every answer for the other actor's receipt, shipment, plan ids and request echo (only ids the sender put in its own body are allowed). R06 checks receipts by sender. |
| 4 | Existence leak fixed to the neutral contract; owner status / replay recover | 已實作 + 已測 (real PG) | R05 and status suite L12 / L13 (see 待技術覆核). `ship_actor_status` 56/56 on both roots (`status-ascii-2`, `status-zh-1`). |
| 5 | Timing side channel | 待技術覆核 (documented, NOT removed) | Advisory lock on the bare id. `ship/src/receipt_actor.ts` header, `ship/INTERFACE.md`. |
| 6 | 0034 six defaults: positive + negative case each | 已測 (real PG, both roots) | Table below. `persist/tests/source_gate_defaults.test.cjs` 36/36 steps, 21 scenarios on ASCII and Chinese. |
| 7 | "Header present, cell missing": when it is a trusted blank | 已實作 + 已測 | **Only an explicit BLANK cell row of a complete record is a trusted blank** (DF6+).<br>A cell row that is **absent** cannot be told apart from truncation. DF6-schema pins that `raw.source_row` / `raw.import_batch` / `raw.header_snapshot` have no expected-cell count, row checksum or batch-completeness column. So it is held as UNKNOWN (DF6-). 4B blank compatibility is **not widened**: FC-14's comparison reading is still 4B NEW and only the operational gate holds it. |
| 8 | Behaviour change only in new 0035; 0001–0034 unchanged; up / down / re-up exact | 已測 (real PG) | Defaults M1–M6. M1 pre-0035 counterexample: FC-14 / FC-15 (truncated) / FC-17 were NEW_TRUSTED and planned. Then fp `c3d0d255…` → `a162ef3c…` → down == pre → re-up == first. M5 refusals (second up, down while absent, drifted 0034 body). M6 full down. Migration files 0001–0034: not in the changed list (SHA256-after). |
| 9 | Raw values / sources kept; six OPEN; D1 NORMALIZE comparison only; incomplete never 0 | 已測 (real PG) | DF0, DF3±, DF5-, DF-status, DF-ro (six OPEN 6/6 before and after; the function is STABLE and writes nothing). |
| 10 | Regression of every suite that reaches the changed code | 已測 (real PG) | CODE: race, status, defaults, formal on both roots.<br>iso, with port-only patches (`tools/isoports.cjs`): source_gate 38/38, r_d2_4b 35/35, r_d2_gate (with the RQ-MB-2 diff) 33/33, ship_core, catalog_real (34 migrations), contract_shared, race_service, plus every ship_* suite and opening_bootstrap on both roots (final regression table). |
| 11 | Mutants | 已測 | 13 / 13 B1 mutants killed (table below). |
| 12 | Files I do not own | 待技術覆核 (integrator) | `r_d2_gate.test.cjs` G05 diff, run-all rows, migration-count pins, DB pack: `REQUESTS.md`. |

### The six engineering defaults of 0034 (LB) — positive and negative cases

All cases run on real PG, both roots (`source_gate_defaults`).

| default | positive (+) | negative (−) |
|---|---|---|
| 1 trusted cell kinds | DF1+: BLANK, TEXT, EMPTY_STRING, NUMBER decisive cells → NEW_TRUSTED, no untrusted reason | DF1−: BOOLEAN / DATE_SERIAL → HELD_UNTRUSTED_SOURCE with its kind |
| 2 scope columns decisive for every row | DF2+: a Like New row with clean scope cells → DECIDED_NOT_NEW | DF2−: the same row with a PLACEHOLDER company → HELD_UNTRUSTED_SOURCE (held even though it would be not-NEW) |
| 3 D1 NORMALIZE is comparison only | DF3+: the comparison set still answers NORMALIZE | DF3−: the operational status and the active view refuse `SIX_D1_NORMALIZE_NOT_STORED`; reset OPEN |
| 4 batch currency (no current-batch pointer: fail closed) | DF4+ (with DF5+): one clean batch → COMPLETE, planned 5 | DF4− (separate DB E): an older dirty batch keeps the surface INCOMPLETE after a newer clean batch; the clean row stays in the pre-gate set |
| 5 INVALID counts as incomplete | DF5+: clean batch COMPLETE | DF5−: one USED row → INCOMPLETE (invalid 1), the active view refuses `SOURCE_GATE_INCOMPLETE`; never a complete set, never 0 |
| 6 no cell | DF6+: an **explicit BLANK cell** is a trusted blank (FC-01 LEGACY_BLANK_FC_DEFAULT; FC-06 bound to a listing with an explicit BLANK condition); nothing is listed missing | DF6− (0035): header present + no cell → `FC_CELL_MISSING`; a truncated row lists every missing decisive cell; a bound listing whose condition cell is missing → `LISTING_CELL_MISSING`. DF6-schema: why it cannot be a trusted blank |

Also covered:
- **DR**: receipt key. Two actors may share a key; the same actor twice is refused; two NULL actors are refused; NULL beside a named actor is a separate namespace. Down is then refused.
- **DF-status**: held untrusted 6, invalid 1, INCOMPLETE.
- **DF-ro**: read only.

---

## B2 — removing the list stub of the formal pilot

### B2 design (what changed)

**One new route `POST /e2e/v1/snapshot/plan-cards`** in the existing opt-in e2e entry (`e2e/src/route.ts`, `e2e/src/adapter.ts`), backed by the new `ship/src/plan_cards.ts`.

- **Trusted inputs only.** Actor and scope come only from the session header, through the trusted session map, `resolveShipActor` and the ship policy `decideShipPlan` on the plan row. This is the same decision the draft command takes. The body may hold only `{shipping_plan_ids: [1..8]}` (DETAIL). An empty body or empty array means LIST. Anything else is malformed.
- **Zero writes.** One `withSnapshot` (REPEATABLE READ READ ONLY, probe-checked). Plain SELECTs only. No lock, no `exec`.
- **Card contents.** Each card carries the raw status, `plan_version`, `approval_epoch`, and `plan_content_digest` (the value the submit echoes and the server re-checks). It also carries the lines (`approved_qty` null = UNKNOWN), the ACTIVE link's shipment (id, status, version), `source_state` COMPLETE / INCOMPLETE with reasons, and `card_digest` (sha256, observed_at excluded).
- **Incomplete reasons:**
  - `PLAN_STATUS_UNKNOWN`;
  - `APPROVED_PLAN_HAS_NO_LINES`;
  - `APPROVED_LINE_QTY_UNKNOWN`;
  - `ACTIVE_LINK_SHIPMENT_STATUS_UNKNOWN`;
  - `ACTIVE_LINK_SHIPMENT_PLAN_MISMATCH`.
- **Neutral answer.** No session, malformed body, unknown id, another company's plan, an empty list or a read error all give the **same bytes** `{"outcome":"NOT_AVAILABLE"}`. An unknown or denied id in a mixed DETAIL request is omitted and never named.

**Formal copy adapter (`e2e-formal/page/adapter.js`).**
- The stub record is gone. `loadOperationDb` reads the cards; `getShippingPlans` / `getShippingPlanLines` / `getShipments` return the last answered cards.
- A card is shown with its server status only if it is COMPLETE and no line quantity is unknown. Otherwise it gets the non-formal status `source_incomplete`: the formal page renders no card and no control for it.
- For a Retry candidate (approved, COMPLETE, no ACTIVE shipment) the client also loads the command snapshot. The card is offered only if `plan_version` and `plan_content_digest` match.
- The submit is unchanged (the server re-validates everything).
- A lost or timed-out read keeps the last answered records and throws, as the shared db-api does.

**Copy shell.**
- `index.html` banner: what is read and what is not wired.
- `boot.js` adds a text-only table `#copy-source`: plan, server status, shown as, version, content / card digest, source state, reasons, active shipment, line count.
- `copy.css` holds the table style.

**Ports.** `formal_server.cjs` / `cdp_formal.cjs` accept a second MB slot (page 56143–56145, CDP 56146–56148, entry 56150–56159) beside the unchanged LC slot. All ports of a run must come from the same slot.

### B2 checklist

| # | item | state | evidence / test level |
|---|---|---|---|
| 1 | Failing counterexample first | 已測 (real PG + Chrome) | `logs/pgrun-iso-pre-b2-formal-ascii.out`: the round-l page files in iso, cases F07 / F11 / F13. Exit 1, 4 failed:<br>- the stub shows a `pending_approval` plan as approved **with** the Retry control (F07);<br>- it shows an approved plan with an UNKNOWN line quantity as approved with Retry and the line as 0-capable (F13);<br>- LIST mode lists nothing (F11).<br>Log kept. |
| 2 | One authorised zero-write read route (card / list / status / detail); session and scope only from the server | 已實作 + 已測 (real PG) | F11 (a)–(e):<br>- the card equals the DB row and lines; version / digest equal the command snapshot's; the card digest is stable;<br>- LIST = exactly the SYN-CO-REQ plans (11/11), no other company;<br>- the entry recorded only `plan_cards`;<br>- static S7 (no write / lock / exec; withSnapshot; resolveShipActor; decideShipPlan). |
| 3 | Zero DB writes, before / after | 已測 (real PG) | F11 (e): the 18-table business digest is equal, and `pg_stat_user_tables` ins+upd+del is equal after waiting out the stats flush interval (11 s). F11 (g) digest equal across the lost / timed-out reads. F13 digest equal. |
| 4 | Not existing / not authorised → neutral | 已測 (real PG) | F11 (b): 8 cases (OTHER company, unknown id, no session, unknown session token, extra key `actor`, ids not an array, 9 ids, OTHER LIST), all **byte-identical** `{"outcome":"NOT_AVAILABLE"}`. F11 (c): an unknown id in a mixed DETAIL request is omitted and not named. Timing is not claimed. |
| 5 | The formal Retry Shipment Draft uses the read-back data, no fake record | 已實作 + 已測 (real PG + Chrome) | F02 / F11 (f): the record carries the server version, digest and `source_state`; there is no `adapter_stub` field; lines 6 / 4 come from the server.<br>F07 / F12: `transferredShipmentId` comes from the ACTIVE link, so a plan with a draft has no Retry control.<br>Static S6. |
| 6 | Version / digest and source-incomplete state | 已實作 + 已測 | F13: a labelled FIXTURE sets `approved_qty` NULL on an approved line. The card is INCOMPLETE (`APPROVED_LINE_QTY_UNKNOWN`). The page shows no formal card or control; the copy shell shows the reason; the line stays `null` (never 0); zero writes.<br>The card / snapshot mismatch path is static only (S6, B2-M06). |
| 7 | Submit still re-validates | 已測 (real PG + Chrome) | F12: after this page's read, OP2 creates the draft through the entry. OP's stale formal Retry is answered by the server with REUSED / `SHIPMENT_DRAFT_EXISTS_REUSED`: no second draft, reservations 2:10, OP's own receipt, OP2's receipt untouched. The read-back then shows the ACTIVE shipment and drops the control.<br>F05 stale (pool version) is unchanged. |
| 8 | Kept cases: timeout, unknown, revoked, double click, stale, lost response | 已測 (real PG + Chrome) | F03 double click, F04 (a) answer cut after commit and (b) in flight → UNKNOWN → status FOUND, F05 stale, F06 revoked grant and credential, F11 (g) the read itself cut / timed out (last records kept, copy shell says not answered). |
| 9 | 1440 / 390 / 320 screenshots; console and external requests per run | 已測 | `logs/formal-evidence-summary.md`, per run and per phase (37 phases):<br>- console errors 2 per run, both the expected `ERR_CONTENT_LENGTH_MISMATCH` of the two deliberately cut answers (F04a command, F11 read cut);<br>- exceptions 0;<br>- external requests 0 outside the CONTROL phase, 1 inside it (the injected positive control, blocked);<br>- 20 screenshots per run (1440: 14, 390: 3, 320: 3).<br>No global "0 console" claim. |
| 10 | Not Production; no other formal button wired; no formal login / new role | 已實作 | Only CTL-851cf630d2 is wired.<br>**Observation:** now that real statuses are read back, the formal page also renders draft / pending cards with their own formal buttons. Every other KM.DB write answers `ADAPTER_NOT_WIRED` and sends nothing (F09: 8 writes, 6 reads not wired, no request left the page). Identities are the synthetic radios only. |
| 11 | Both roots | 已測 | `formal-ascii-2` / `formal-zh-1`: 63/63 steps, 15/15 scenarios (F00–F13 + FZZ); final regression below. |
| 12 | Mutants | 已測 | 6 / 6 B2 mutants killed (table below). |
| 13 | isolated-entry default deny / U13 | 未執行 (not touched) | `isolated-entry/**` is byte-unchanged. U13 uses run-all port 55901, so MB did not run it (REQUESTS RQ-MB-5). |

**Exact scope wired (claim only this).**
- The isolated opt-in copy only: `e2e-formal`, 127.0.0.1, synthetic sessions and policies.
- **One** read route (`snapshot/plan-cards`) and **one** formal control (CTL-851cf630d2 Retry Shipment Draft).
- Its plan list, status, version / digest, lines and active shipment.
- Not the formal page in Production, not the shared db-api, and no other formal button.

---

## Mutants (iso copy only; each restored from CODE and verified EQ)

Command: `node tools/run-mutants.cjs B1 B2` (inside `tools/chain-b2pre-mutants.cjs`). Records: `logs/mutants.jsonl`, `logs/mutants-table.md`, one log per run (`logs/mut-*.out`).

**19 / 19 killed.**
- B1: 13 / 13.
- B2: 6 / 6. Three of these (B2-M03, M04, M06) were killed by the static suite before any PG run.

| mutant | killed by |
|---|---|
| B1-M01..M06: actor filter removed from each receipt lookup (create, approve, cancel, confirm ×2, ext-ops, ready-cancel) | ship_actor_race (R01–R05 FAIL each) |
| B1-M07: pg_store old ON CONFLICT target | race_service (RC01–RC03 FAIL; the suite then hung until its 900 s timeout and was forced to exit 1) |
| B1-M08: 0035 without NULLS NOT DISTINCT | source_gate_defaults (DF0, DR). **race_service and contract_shared both passed this mutant**, see residual risk R4 |
| B1-M09: gate ignores missing cells | source_gate_defaults (DF6-, …) |
| B1-M10: listing part of the missing list removed | source_gate_defaults |
| B1-M11: `inventory_condition` dropped from the FC missing list | source_gate_defaults |
| B1-M12: down without the shared-key refusal | source_gate_defaults (DR) |
| B1-M13: up without the 0034 drift guard | source_gate_defaults (M5) |
| B2-M01: cards without policy | ship_formal F11 (b) |
| B2-M02: empty answer not neutral | ship_formal F11 (b) |
| B2-M03: null approved qty treated as COMPLETE | ship_formal_static S8 |
| B2-M04: adapter ignores source_state | ship_formal_static S6 (its runtime equivalent is the pre-B2 counterexample, F13) |
| B2-M05: adapter drops the ACTIVE shipment | ship_formal F07 / F12 |
| B2-M06: adapter without the card / snapshot version check | ship_formal_static S6 (static only) |

---

## 待技術覆核 — changed expectations (every one, with reason) and new-test corrections

1. **`ship_actor_status_scenarios.ts` L12** (round l LA).
   - Old: the peer re-using the owner's id got one refusal.
   - New: the peer's answer equals its own never-used-id answer (EXT accepts both fresh-state forms). OTHER / no session stay neutral with zero writes. The swapped body gets `IDEMPOTENCY_KEY_CONFLICT` from its own namespace, or its fresh answer. The owner's receipt is untouched and no third-actor receipt appears.
   - Reason: this **is** the B1 fix (the refusal was the leak).
2. **L13.**
   - Old: the peer waits on the in-flight owner and is refused.
   - New: the peer waits, then gets REUSED, which equals its fresh answer. Receipts `2:` owner + peer, ordered by actor.
   - Reason: per-actor namespace.
3. **L08.**
   - Old: "the peer re-send wrote no second receipt (one per id, owner actor)".
   - New: the peer may write **its own** receipt; the owner keeps exactly one and no third actor appears.
   - Failing log kept: `logs/pgrun-status-ascii-1.out` (got `["1","2"]`).
   - Reason: per-actor namespace. The peer's re-send executes as a fresh id would.
4. **`source_gate.test.cjs`** (round l LB, owned by MB this round). With 0035 present, `SYN4B-FC-29`, `SYN4B-FC-71` and `SYNG-FC-09` are expected HELD_UNTRUSTED_SOURCE with `FC_CELL_MISSING:…` / `LISTING_CELL_MISSING:inventory_condition`, and SG03's trusted-blank list drops FC-29 (`HELD_0035`).
   - Failing logs: `iso-source_gate-ascii` (FC-29) and `-ascii-2` (FC-71, FC-09).
   - Reason: these fixtures have a decisive header with no cell. 0034 read them as trusted blanks; 0035 makes them UNKNOWN (B1 item 7). Steps 37 → 38 (post-0035 UP).
5. **`ship_actor_status_static.test.mjs`**: a per-lookup actor-filter assertion was added, plus a 0035 key / down refusal / pg_store target test (14 tests).
6. **`ship_formal_scenarios.ts`** (round l LC):
   - F01 banner text: it now names the plan-card read;
   - F02 label;
   - F07: the unapproved plan is listed as `pending_approval` **without** a control, and the existing draft shows its shipment. Round l reached these only through the stub's wrong "approved";
   - F09: 8 → 6 not-wired reads (lines and shipments are now wired).
   - Reason: the stub was removed, and the old expectations described the stub.
7. **New-test correction F12.**
   - My first expectation ("OP has no COMMITTED create receipt") was wrong.
   - The server's existing contract answers REUSED / `SHIPMENT_DRAFT_EXISTS_REUSED` with the plan's draft and commits OP's own receipt.
   - Failing log kept: `logs/pgrun-formal-ascii-1.out`. The diff is in the scenario comment.
8. **New-test corrections in `ship_actor_race`** during development (log kept: `logs/pgrun-race-fixed-ascii-1.out`):
   - EXT control is clock-dependent → `sameFresh`;
   - READY_CANCEL `details` dropped from a stored result → `normS` (pre-existing behaviour);
   - R03 hold point per command (`HOLD_AT`);
   - R04 allows ids the sender put in its own body plus the plan of the sent shipment;
   - R06 checks only R-case ids.
9. **New-test correction in `source_gate_defaults` DF6-schema.** The column pin missed `header_snapshot.source_sha256`. Log kept: `logs/pgrun-iso-pre-defaults-ascii.out`.
10. **Harness slot additions** (no behaviour): `ship_actor_status.test.cjs` MB slot 56127–56128 / 56137–56138; `ship_formal.test.cjs` MB slot 56140–56142; `e2e/src/entry.ts` port ranges + `entry_guard.test.mjs`; `formal_server.cjs` / `cdp_formal.cjs` same-slot pairing (static S5).
11. **`r_d2_gate.test.cjs` G05** (not MB's file): proposed diff in RQ-MB-2. It fails without the diff once 0035 is applied.

## Residual risks / unfinished (未執行 or open)

- **R1 timing.** The advisory lock key is still the bare `request_id`, so a peer can time the owner's in-flight transaction. Documented, not closed.
- **R2 plan-card read.**
  - Timing is not uniform.
  - LIST is capped at 50 with the flag `list_capped`. It was first named `truncated`; the last code change renamed it, see the final regression.
  - The card / snapshot mismatch path (`CARD_SNAPSHOT_VERSION_MISMATCH`) has static coverage only. No PG case provokes it, because the two reads happen back to back.
- **R3 visible but unwired formal buttons.** Draft / pending cards now render their formal buttons in the copy. They answer `ADAPTER_NOT_WIRED`. Only CTL-851cf630d2 is wired.
- **R4 NULL-actor receipts.** pg_store's one-receipt-per-key relies on NULLS NOT DISTINCT. Only `source_gate_defaults` DF0 / DR pins it: race_service and contract_shared passed mutant B1-M08.
- **R5 evidence gap (round l, not new).** `adapter-calls.json` in the formal evidence is `null`, because the F10 positive control navigates the page before the final capture. Per-call data is in the run log, `entry-records.json` and `copy-records.json`.
- **R6 integrator items.** `r_d2_gate` G05 fails in CODE until RQ-MB-2 is applied. Rows that pin the migration count (34) or the last migration must accept 0035. Other lanes' run-all rows were not run by MB on run-all ports.
- **R7 hung suite.** race_service hung after its FAIL lines under mutant B1-M07 and needed its 900 s timeout to exit. That is pre-existing harness behaviour.

## Next owner

- **Integrator:** REQUESTS RQ-MB-1 (rows), RQ-MB-2 (G05 diff), migration pins.
- **MC2:** RQ-MB-3 (0035 in the DB pack).
- **Codex / technical review:** items 1–11 above. **Owner:** no question (no `OWNER-QUESTION.md`).

## Files (sha256 before → after)

The full list is in `SHA256-after.txt`. Backups are in `backup/pre/` and verified to hash to their before values.

**New:**
- `persist/migrations/0035_actor_receipt_cell_presence.up.sql` / `.down.sql`;
- `persist/tests/ship_actor_race.test.cjs` + `_scenarios.ts`;
- `persist/tests/source_gate_defaults.test.cjs`;
- `ship/src/plan_cards.ts`.

**Changed:**
- `ship/src/{approve,cancel,command,confirm,external_ops,ready_cancel,receipt_actor}.ts`, `ship/INTERFACE.md`;
- `persist/src/pg_store.ts`;
- `e2e/src/{entry,adapter,route}.ts`, `e2e/tests/entry_guard.test.mjs`;
- `e2e-formal/page/{adapter.js,boot.js,index.html,copy.css}`, `e2e-formal/src/{formal_server,cdp_formal}.cjs`;
- `persist/tests/{ship_actor_status.test.cjs, ship_actor_status_scenarios.ts, ship_actor_status_static.test.mjs, source_gate.test.cjs, ship_formal.test.cjs, ship_formal_scenarios.ts, ship_formal_static.test.mjs}`.

## Commands actually run (all from `MB/`; every PG run through `tools/pgrun.cjs` → PG lock, one suite, one root, PG-HOLDS line)

- PG: `node tools/pgrun.cjs <label> <suite abs> <ascii|zh> <port> --ports … [--browser] [-- extra]`. All holds are in `PG-HOLDS.log`, and the table of every hold with its SUMMARY is below.
- Mutants: `node tools/chain-b2pre-mutants.cjs`, which runs the pre-B2 counterexample and then `node tools/run-mutants.cjs B1 B2`.
- Final regression: `node tools/final-regression.cjs all` (output `logs/final-regression.txt`).
- Static (CODE): `node --test persist/tests/ship_formal_static.test.mjs`, `ship_actor_status_static`, `ship_dom_static`, `ship_readonly_static`, `e2e/tests/entry_guard.test.mjs`.
- tsc: `node tools/typescript/node_modules/typescript/bin/tsc -p <pkg>/tsconfig.json --noEmit` for ship, e2e, persist, client, ts, fc and writer.

## Final regression, after the last code change (`logs/final-regression.txt`, one PG suite at a time; every hold CLEAN, lock released, `PG-HOLDS.log`)

**Command:** `node tools/final-regression.cjs all`, started 08:56:10Z.
- Code part on CODE; iso part on `MB/iso/phase2-local` with port-only patches; static and tsc on CODE.
- It found **two failures**, which are kept as logs:
  - **ship_core STATIC, both roots (1 / 103).** Its case-insensitive `TRUNCATE` scan of `ship/src` matched the identifier `truncated` in my new `plan_cards.ts`.
    - Fix: renamed the LIST flag to `list_capped` in `plan_cards.ts`, `e2e-formal/page/adapter.js` and `ship_formal_scenarios.ts` (`tools/rename-capped.cjs`). This is the last code change. The ship_core scanner is unchanged.
    - Counterexample: `logs/pgrun-final-iso-ship_core-{ascii,zh}.out`.
  - **ship_replay, iso, both roots (exit 2, 2 steps).** The replay entry `replay/ship_replay.cjs` has its own port guard, which my iso port patch did not cover. That was a harness gap; added the `replay_entry` patch to `tools/isoports.cjs`.
- **Rerun:** `node tools/final-regression.cjs rerun` (labels `final2-*`): ship_core, ship_replay and formal on both roots, plus all static and tsc.

| suite | tree | ASCII | Chinese |
|---|---|---|---|
| ship_actor_race | CODE | 49/49, 7 sc (56120/56130) | 49/49, 7 sc (56121/56131) |
| ship_actor_status | CODE | 56/56, 14 sc (56127/56137) | 56/56, 14 sc (56128/56138) |
| source_gate_defaults | CODE | 36/36, 21 sc (56124) | 36/36, 21 sc (56125) |
| ship_formal (after rename, `final2`) | CODE | 63/63, 15 sc (56140/43/46/50) | 63/63, 15 sc (56141/44/47/51) |
| ship_approve | iso | 105/105, 9 sc | 105/105 |
| ship_cancel | iso | 127/127, 26 sc | 127/127 |
| ship_confirm | iso | 109/109, 14 sc | 109/109 |
| ship_ready_cancel | iso | 104/104, 12 sc | 104/104 |
| opening_bootstrap | iso | 96/96, 5 sc | 96/96 |
| ship_e2e | iso | 55/55, 13 sc | 55/55 |
| ship_readonly | iso | 56/56, 14 sc | 56/56 |
| ship_dom (browser) | iso | 60/60, 12 sc | 60/60 |
| source_gate | iso | 38/38, 21 sc | 38/38 |
| r_d2_4b | iso | 35/35, 24 sc | 35/35 |
| ship_core (after rename, `final2`) | iso | 103/103, 12 sc | 103/103 |
| catalog_real | iso | 24/24, 14 sc | 24/24 |
| contract_shared | iso | 153/153, 8 sc | 153/153 |
| race_service | iso | 97/97, 22 sc | 97/97 |
| ship_replay (`final2`) | iso | **35/38**: 3 GS-parity steps UNKNOWN `GS_SOURCE_UNAVAILABLE` | **35/38**, same |

**ship_replay.** The out-of-tree GS parity reader is not in the iso copy, and MB deliberately did not copy a GS-source reader there. That suite is therefore **未執行 for GS parity**; the CODE rerun is with the integrator (REQUESTS RQ-MB-6). r_d2_gate (iso, with the RQ-MB-2 diff) was 33/33 earlier and was not rerun.

Static and tsc on CODE, after the rename:
- ship_actor_status_static 14/14;
- ship_formal_static 8/8;
- ship_dom_static 3/3;
- ship_readonly_static 7/7;
- entry_guard 5/5;
- tsc ship / e2e / persist / client / ts / fc / writer all exit 0.

Mutants were run before the rename (19/19 killed). B2-M02's replacement text in `tools/mutants.cjs` was updated to `list_capped`, so the anchor stays valid; the mutants were not rerun after the rename.

**Final drift** (`logs/drift-final.txt`) against the 369-file list: 32 changed, 0 missing.
- 26 are MB files, all in `SHA256-after.txt` (`logs/drift-final-mine.txt`; 0 unexplained).
- 6 are `tools/dbpkg/*`, from another lane, and were not touched.
- 6 MB files are new (`SHA256-after.txt`; 27 backups verified).
