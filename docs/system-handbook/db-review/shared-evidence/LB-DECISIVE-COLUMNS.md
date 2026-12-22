<!-- r3 masked copy -->
> **r3 遮罩副本**（候選，未核准不外傳）：出處指標 `ROUND/LB/DECISIVE-COLUMNS.md`，原檔 sha256 `5cc199b791775ad91277cb850179e5e9d766c55e256e99a172fc4cbb43ae417c`；只把絕對路徑換成 `<WORKSPACE>`（原作者工作區根目錄）／`<USER-HOME>`／`<ABS-PATH-MASKED>`，共 0 處；其餘內容逐字未改。合成資料工程證據，不含真資料。

# Decisive FC / listing columns of 4B and RC-5 (lane LB, round l, 2026-12-21)

Local engineering list. Synthetic data only. No Owner option is chosen here: the six columns (A-D1..A-D6) stay OPEN.

The list was taken from the rule oracle and the SQL that reproduces it. It was not taken from a business document.

- CODE = `Local Server/phase2-local`.
- `condition.ts` = `CODE/fc/src/condition.ts` (FC_CONDITION_4B_V1).
- `0032` = `CODE/persist/migrations/0032_six_d4_4b_option.up.sql`.
- `0033` = `CODE/persist/migrations/0033_six_d4_4b_gate.up.sql`.
- `0004` = `CODE/db/migrations/0004_staging_views.up.sql`.
- `0002` = `CODE/db/migrations/0002_raw_landing.up.sql`.

## A. Columns the rule itself reads (tier A, rule-decisive)

| sheet | column | read by | evidence (file:line) | what a wrong reading does |
|---|---|---|---|---|
| fc_regular_forecast | `inventory_condition` | every row | condition.ts:136 (absent = UNKNOWN), 144-147 (blank / explicit / INVALID); 0032:89, 113-116, 142-143, 150 | A blank-looking value makes the row **4B NEW** with LEGACY_BLANK_FC_DEFAULT (condition.ts:167; 0032:160). A value that reads `NEW` makes it NEW as written (condition.ts:166). |
| fc_regular_forecast | `forecast_binding_status` | every row | condition.ts:137, 113-119, 140-142, 163; 0032:90, 117-120, 144-145, 148-149, 158 | A blank-looking value means NONE, so the row takes the 4B branch. REVIEW_REQUIRED is EXCLUDED. |
| fc_regular_forecast | `marketplace_sku_id` | every row | condition.ts:138, 150, 153; 0032:91, 121-122, 146-147 | **Blank-looking means "unbound", so 4B applies.** A row that is really bound to a LIKE_NEW listing is then planned as NEW. |
| fc_regular_forecast | `company`, `country`, `marketplace`, `sku` | bound rows (scope check) | condition.ts:156-157; 0032:123-124, 154 | The scope check compares the cell TEXT, so a placeholder copy of the right text passes. |
| marketplace_skus | `marketplace_sku_id` | bound rows (the lookup key) | condition.ts:153-154; 0032:92, 103, 108, 129, 137, 152-153 | A placeholder id that spells a real id resolves the binding. |
| marketplace_skus | `inventory_condition` | bound rows (RC-5) | condition.ts:104-109, 158-161; 0032:93, 106, 131-134, 155; 0033:198-238 | A blank-looking value is **RC-5 NEW** + RC5_LISTING_BLANK_DEFAULT. |
| marketplace_skus | `company`, `country`, `marketplace`, `sku` | bound rows (scope check) | condition.ts:156-157; 0032:94-97, 104-105, 154 | Same as the FC scope columns. |

The header-level facts the rule reads are below. The batch header snapshot counts each column, via `raw.header_column`.

- FC condition, binding status or id column **missing or duplicated**: UNKNOWN (condition.ts:136-138; 0032:89-91, 142-147).
- Any of the six listing columns **missing or duplicated**: `ls_ok` is false, so a bound row is UNKNOWN `LISTING_SOURCE_MISSING` (0032:92-97, 151). The reason text says "missing" also for a duplicated column.
- Missing or failed FC / listing source: UNKNOWN (condition.ts:134, 151).

## B. Columns carried as the identity of an operational row (tier B)

`staging.fc_planning_operational` returns `company`, `country`, `marketplace`, `sku` and `marketplace_sku_id` for every planned row (0033:165-167, 175).

- **Bound rows:** these are also tier A.
- **Unbound rows:** 4B does not read the scope, but the planned row still carries it as its owner. A placeholder or ambiguous company makes the owner of that demand unknown.

0034 therefore treats an untrusted scope cell, or a missing or duplicated scope column, as untrusted for **every** FC row. This is an engineering conservative default, listed under 待技術覆核.

`year`, `total_fc` / month quantities and `forecast_id` are **not** in the SQL gate:
- They are eligibility and quantity inputs: condition.ts:187-208 `planningEligibility`; fc/src/reconcile.ts.
- The SQL planning objects return rows, not quantities (0032:39-41).

These columns stay with the TS path. That is a listed residual, not a claim.

## C. Where the landed text loses the source quality (why the gate is needed)

| fact | evidence |
|---|---|
| Every landed cell has a `cell_kind`: BLANK, EMPTY_STRING, TEXT, NUMBER, BOOLEAN, DATE_SERIAL, **PLACEHOLDER**, **ERROR**. | 0002:59-60 |
| A PLACEHOLDER or ERROR cell carries non-NULL, non-empty text. NULL is BLANK only; `''` is EMPTY_STRING only. | 0002:68-70 |
| The landing views keep only the text: `max(original_value)` per header name. The kind is dropped. | 0004:694-725 (FC), 1100-1117 (listing) |
| A duplicated header gives `max()` of the two cells, so one of two conflicting values is silently picked. | 0004:698-701 (company / country / marketplace / sku pivot by name) |
| The 4B / RC-5 SQL reads the landing view text only. | 0032:110-125, 102-109 |
| 0033 drops a row only for `cell_kind = 'ERROR'`, in the three FC rule columns and the six listing columns. It does not check PLACEHOLDER, the FC scope cells, a scope column duplicated or missing, BOOLEAN or DATE_SERIAL. | 0033:79-90, 179-182 |
| condition.ts has no cell kind. Its `Cell` is ABSENT or VALUE. An untrusted read is the caller's job (`fc_source_status` / listing `status` UNTRUSTED makes the row UNKNOWN). | condition.ts:34-36, 134, 151 |

## D. Minimal synthetic counterexamples (fixture `CODE/persist/tests/source_gate_fixture.cjs`)

Batch SYNS-B8 uses the 0003 header snapshot, so its headers are complete. The scope is FX.SCOPE.

| row | defect | 0033 reading (text) | 0033 operational | 0034 |
|---|---|---|---|---|
| SYNS-FC-03 | FC `inventory_condition` PLACEHOLDER `' '` | 4B NEW (LEGACY marker) | **planned** | HELD `FC_CELL_PLACEHOLDER:inventory_condition` |
| SYNS-FC-04 | FC `inventory_condition` PLACEHOLDER `'NEW'` (template default) | explicit NEW | **planned** | HELD |
| SYNS-FC-05 | FC `forecast_binding_status` PLACEHOLDER `' '` | NONE, so 4B NEW | **planned** (not with D5 RETAIN) | HELD |
| SYNS-FC-06 | FC `marketplace_sku_id` PLACEHOLDER U+3000 | unbound, so 4B NEW | **planned** | HELD |
| SYNS-FC-07 | bound listing `inventory_condition` PLACEHOLDER `' '` | RC-5 NEW | **planned** | HELD `LISTING_CELL_PLACEHOLDER:inventory_condition` |
| SYNS-FC-08 | bound listing `marketplace_sku_id` PLACEHOLDER spelling the id | trusted listing NEW | **planned** | HELD |
| SYNS-FC-09 | FC `company` PLACEHOLDER spelling the scope (bound) | trusted listing NEW | **planned** | HELD `FC_CELL_PLACEHOLDER:company` |
| SYNS-FC-10 | FC `inventory_condition` ERROR `' '` | 4B NEW | dropped **silently** | HELD `FC_CELL_ERROR:inventory_condition`, visible |
| SYNS-FC-11 | bound listing `company` PLACEHOLDER | trusted listing NEW | **planned** | HELD |
| SYNS-FC-12 | FC `inventory_condition` PLACEHOLDER `'TBD'` | INVALID | absent **silently** | HELD, visible |
| SYNS-FC-16 | FC `forecast_binding_status` BOOLEAN `'FALSE'` | UNKNOWN unrecognized | absent **silently** | HELD `FC_CELL_BOOLEAN:forecast_binding_status` |
| SYNS-FC-17 | unbound, FC `company` PLACEHOLDER | 4B NEW | **planned** | HELD (tier B) |
| SYNS-FC-21 / 22 (SYNS-B9) | FC `company` column **duplicated**; `max()` picks the matching text | NEW (bound / 4B) | **planned** | HELD `FC_SCOPE_COLUMN_DUPLICATED:company` |
| SYNS-FC-31 / 32 (SYNS-B10) | FC `sku` column **missing**, no listing source | 4B NEW / UNKNOWN LISTING_SOURCE_MISSING | FC-31 **planned**, FC-32 absent silently | HELD `FC_SCOPE_COLUMN_MISSING:sku` |
| SYNS-FC-41 (SYNS-B11) | listing `inventory_condition` column **duplicated** | UNKNOWN LISTING_SOURCE_MISSING | absent **silently** | HELD_UNKNOWN, visible with the reason |

Positive controls are unchanged:
- **Trusted blank, unbound** (SYNS-FC-01, BLANK cell): 4B NEW. FX FC-01..04 and FC-29 ("no cell written") too.
- **Trusted bound** (SYNS-FC-02): NEW.
- **Like New** (SYNS-FC-13, SYNS-FC-15): stays Like New.
- **REVIEW_REQUIRED** (SYNS-FC-14): stays EXCLUDED.

The FC-A pair and the T4 duplicate refusals stay with r_d2_4b / r_d2_gate.

## E. Trusted cell kinds (engineering default, 待技術覆核)

- **Trusted** for a decisive column: BLANK, EMPTY_STRING, TEXT, NUMBER.
- **Untrusted** (held with the kind in the reason): PLACEHOLDER, ERROR, BOOLEAN, DATE_SERIAL.
- **BOOLEAN and DATE_SERIAL** in a condition, binding, id or scope column are a type anomaly. Holding them removes no row that the decided rule could plan as a trusted value.
- **No cell at all** under a present header lands as NULL. Round j treated it as a trusted blank (FX FC-29) and 0034 keeps that.
