# FILE-LISTS：km-db-candidate-r3 的必要檔案與單一重現入口（候選，未核准不外傳）

> 本檔由 `build-r3.cjs` 產生；數字與 hash 以 `COMBINED-MANIFEST.csv`、`db-structure/PACK-MANIFEST.csv` 為準。

## A. LF 文字檢查包（`lf-pack/` ＋ 根目錄的 `START-HERE.md`）：22 檔，必要

| 路徑（在本資料夾） | 原 LF 檔名 | sha256（前 16） |
|---|---|---|
| `START-HERE.md` | `START-HERE.md` | `017a22b9955ce5da`（r3 可攜版；輸入 9461759501896d6a） |
| `lf-pack/BASELINE.md` | `BASELINE.md` | `0e45dbd77115cf73` |
| `lf-pack/MIGRATIONS.md` | `MIGRATIONS.md` | `36994d0e0c221c9d`（受控改寫；輸入 e7b13c1bac7f6bd1） |
| `lf-pack/MIGRATIONS.csv` | `MIGRATIONS.csv` | `5a2c037d53fa75c4` |
| `lf-pack/CROSSWALK.csv` | `CROSSWALK.csv` | `dc9f2b98bc78d731` |
| `lf-pack/DICTIONARY.md` | `DICTIONARY.md` | `ddc792e6f624bfe2` |
| `lf-pack/LINEAGE.md` | `LINEAGE.md` | `38ece04a242a5616` |
| `lf-pack/ERD.md` | `ERD.md` | `e746bceffa7f3491` |
| `lf-pack/DESIGN-DIFF.md` | `DESIGN-DIFF.md` | `e5a761a673675861` |
| `lf-pack/DEDUPE.md` | `DEDUPE.md` | `a1ddd5c26fd61b49` |
| `lf-pack/TESTS.md` | `TESTS.md` | `2852164c27851791` |
| `lf-pack/KNOWN-GAPS.md` | `KNOWN-GAPS.md` | `f8e1e55027d531df` |
| `lf-pack/AI-REVIEW.md` | `AI-REVIEW.md` | `2b7cd9de3e885514` |
| `lf-pack/ENGINEER-REPLY.csv` | `ENGINEER-REPLY.csv` | `885d85393ac25bf4` |
| `lf-pack/evidence/SCHEMA-DICTIONARY.md` | `evidence/SCHEMA-DICTIONARY.md` | `0ebddc0dfe9f2945` |
| `lf-pack/evidence/ACCEPTANCE.md` | `evidence/ACCEPTANCE.md` | `14f41022361e1c36` |
| `lf-pack/evidence/DEDUPE-COVERAGE.csv` | `evidence/DEDUPE-COVERAGE.csv` | `943c097f05464830` |
| `lf-pack/evidence/P13-COVERAGE-README.md` | `evidence/P13-COVERAGE-README.md` | `aee6c6a9db6d4a73` |
| `lf-pack/evidence/KEYS-CONSTRAINTS.csv` | `evidence/KEYS-CONSTRAINTS.csv` | `dd3134a314d8235f` |
| `lf-pack/evidence/FUNCTIONS.csv` | `evidence/FUNCTIONS.csv` | `af7584c1f314e86c` |
| `lf-pack/evidence/TRIGGERS.csv` | `evidence/TRIGGERS.csv` | `9d329c52258f077d` |
| `lf-pack/evidence/P25-COVERAGE-SUMMARY.md` | `evidence/P25-COVERAGE-SUMMARY.md` | `9be0162f844bfd48` |

未附：LF 的 7 個重產腳本（tools/mig_list.cjs、tools/mig_md.cjs、tools/crosswalk.cjs、tools/dict_erd.cjs、tools/tests_md.cjs、tools/tests-tail.md、tools/share_scan.cjs）與 LF 的 `SHARE-LIST.csv`（由 `COMBINED-MANIFEST.csv` 取代）。

## B. 可執行 DB 包（`db-structure/`）：119 檔，必要

- `db-structure/PACK-MANIFEST.csv`（sha256 `6def3ebd4b8cba2957d819442d21b459c5c7d511ee3df18e1a70ca2f71982550`）、`db-structure/README-zh.md`、`db-structure/VERSION.json`
- `db-structure/files/` 下 116 個檔案，逐檔 path / sha256 / bytes / 納入原因見 `db-structure/PACK-MANIFEST.csv`（`verify` 會拒絕缺檔與多檔）。
- 依來源分組：TYPE_IMPORT_BY 25、IMPORT_BY 42、MODULE_TYPE_OF 16、ASSET 23、DIR_READ 297、ENTRY 5、PACK_TOOL 3（同一檔可有多個原因，故總和大於檔數）。
- 不含：真業務資料、設定、憑證、受限 GS、試算表、node_modules、TypeScript 編譯器、log。

## C. Owner 表（`owner/`）：4 檔（UTF-8 BOM）

| 檔 | 列數 | 第 m 輪輸入 sha256（前 16） | r3 sha256（前 16） | 改動 |
|---|---|---|---|---|
| `owner/SHEET-TO-TABLE.csv` | 2306 | `235e0f1371551aae` | `235e0f1371551aae` | 無（bytes 相同） |
| `owner/BUSINESS-CASES.csv` | 32 | `febfc9964bf4a688` | `96b8538f5553a848` | 改 BC-11、BC-12、BC-13、BC-21（--bc-results） |
| `owner/DIFF-TABLE.csv` | 52 | `d1b3ac6b52aa85ef` | `d1b3ac6b52aa85ef` | 無（bytes 相同） |
| `owner/OWNER-REPLY.csv` | 7 | `4a663d035db7fe07` | `4a663d035db7fe07` | 無（bytes 相同） |

## D. 遮罩證據（`shared-evidence/`）：17 檔

| 檔 | 出處指標 | 原檔 sha256（前 16） | 遮罩處數 |
|---|---|---|---|
| `shared-evidence/MB-RESULT.md` | `<MAIN>/outputs/phase2-calc-timing-20261221/MB/RESULT.md` | `89a931aacce71e6a` | 0 |
| `shared-evidence/LB-DECISIVE-COLUMNS.md` | `ROUND/LB/DECISIVE-COLUMNS.md` | `5cc199b791775ad9` | 0 |
| `shared-evidence/LB-PERMISSION-BOUNDARY.md` | `ROUND/LB/PERMISSION-BOUNDARY.md` | `1eb069472dddf1dd` | 0 |
| `shared-evidence/LB-RESULT.md` | `ROUND/LB/RESULT.md` | `d4a761d02c894c6d` | 1 |
| `shared-evidence/bc/patch__N2B-po-ongoing-supply.diff.txt` | lane N2B BC 證據 | 見檔頭 | 見檔頭 |
| `shared-evidence/bc/patch__files__ts__src__ext__po_ongoing_supply.ts.txt` | lane N2B BC 證據 | 見檔頭 | 見檔頭 |
| `shared-evidence/bc/patch__files__ts__test__po_ongoing_supply.test.ts.txt` | lane N2B BC 證據 | 見檔頭 | 見檔頭 |
| `shared-evidence/bc/logs__02-RED-test-without-module-po_ongoing_supply.test.ts.log.txt` | lane N2B BC 證據 | 見檔頭 | 見檔頭 |
| `shared-evidence/bc/logs__07-RED-contract-frozenCODE-bc_contract.test.ts.log.txt` | lane N2B BC 證據 | 見檔頭 | 見檔頭 |
| `shared-evidence/bc/logs__08-GREEN-contract-workcopy-bc_contract.test.ts.log.txt` | lane N2B BC 證據 | 見檔頭 | 見檔頭 |
| `shared-evidence/bc/logs__10-final-workcopy-noenv-summary.json` | lane N2B BC 證據 | 見檔頭 | 見檔頭 |
| `shared-evidence/bc/logs__05-pin-parity-gsenv-pin_parity.test.ts.log.txt` | lane N2B BC 證據 | 見檔頭 | 見檔頭 |
| `shared-evidence/bc/logs__09-mutants.json` | lane N2B BC 證據 | 見檔頭 | 見檔頭 |
| `shared-evidence/bc/logs__06-frozen-probe-frozen_probe.test.ts.log.txt` | lane N2B BC 證據 | 見檔頭 | 見檔頭 |
| `shared-evidence/bc/logs__03-GREEN-candidate-po_ongoing_supply.test.ts.log.txt` | lane N2B BC 證據 | 見檔頭 | 見檔頭 |
| `shared-evidence/bc/tests__frozen_probe.test.ts.txt` | lane N2B BC 證據 | 見檔頭 | 見檔頭 |
| `shared-evidence/bc/logs__04-pin-units-probe.log.txt` | lane N2B BC 證據 | 見檔頭 | 見檔頭 |

## E. 根目錄：12 檔

`START-HERE.md`、`FILE-LISTS.md`、`EVIDENCE-MAP.csv`、`COMBINED-MANIFEST.csv`、`COMBINED-VERSION.json`、`verify-combined.cjs`、`run-combined.cjs`、`OWNER-START.md`、`ACE-REPLY-FORM.md`、`ACE-REPLY.csv`、`BC-ENGINEERING-STATUS.md`、`EVIDENCE-TRIAGE.csv`。

## F. 單一重現入口（相對路徑，不需要任何私有路徑）

```powershell
node verify-combined.cjs --root . --expect-manifest-sha <包外提供的 r3 digest>   # COMBINED VERIFY PASS 才可繼續
node run-combined.cjs --pg-bin <abs pgsql/bin> --pg-root <abs .../pg-test> --log-dir <abs 本資料夾外> --expect-manifest-sha <同上>
```

`run-combined.cjs` 逐一執行 db 包的 suite（PK1、P1、P25、P35、P32），一次一套。結果只有 PASS／FAIL／SKIP／UNRUN／REFUSED；NOT_RUN 項目（GS 對等 C1–C3、D5、P9、P9Z；TypeScript T1–T7；人工 M1–M4）永遠不算 PASS。

## G. 證據對照

`EVIDENCE-MAP.csv`：IN_PACK 12、GAP 40。每個 r2 GAP 的判定與理由：`EVIDENCE-TRIAGE.csv`（本批需要且已附 7、不需要 36、需要但不可分享 4）。

