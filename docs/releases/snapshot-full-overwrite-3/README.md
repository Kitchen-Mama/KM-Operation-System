# Snapshot Full Replacement / Factory Identity Fix

Status: OFFLINE_VALIDATED_OWNER_GS_DEPLOYMENT_PENDING. This supersedes the previous append-then-cleanup implementation,not the independent Avg Sales repair.

## What Was Confirmed

The Owner-provided98 text SHA256 is23a359c9552e1bd7488db18b8165970dc930283dfd53156e471ea2b38de6cf4b. After BOM/newline/outer-whitespace normalization it equals the previously delivered98 from1afaebd4. That file DID append work rows to the formal Tab,then delete obsolete unit/generation rows. This was not the Owner's requested whole-table replacement.

The same source's factory receiver builder requires company/country/marketplace/sku text. Raw FK-only marketplace_skus rows can therefore produce zero FACTORY rows even when marketplace_id/sku_id are valid. The new synthetic test reproduces that exact old behavior,then verifies a real KMFSA result after explicit identity binding. This proves a code defect,not the unique root cause of the Owner's actual data; no production data was read here.

## New Storage Behavior

- Worker continuations write only to ONE hidden,owned technical workspace named __site_allocation_snapshot_work,with the same26 headers. It is created only when the Owner actually runs a new job,not by loading GS. It is reused per run,not a growing history of tabs.
- site_allocation_snapshot is not appended during computation. After ALL requested units pass source/version/completeness/readback checks,the entire public data rectangle is replaced in one setValues write,padded with empty cells to clear every obsolete trailing row. Header/formatting stay intact. Daily mode also removes results for units no longer in the current scope list.
- Any failed Factory/Overseas/Order Planning/pool unit prevents publication of the new daily batch. The old public table stays unchanged. A FAILED run does not authorize recommendations.
- A persisted commit journal makes interrupted publication explicit. All public Snapshot views refuse while publication is pending; recovery uses staged results instead of re-running allocations or appending rows. Recovery is bounded to3 write attempts/15 minutes. Unknown failure returns PUBLICATION_PENDING or PUBLICATION_BLOCKED,not a false success. Do not repeatedly invoke functions to override a blocked state.
- Source changes/maintenance before the first public write abort the replacement. A maintenance flag is retained if recovery follows an uncertain write. The shared worker lease and short script locks remain separate,so71 is not called under a nested script lock.
- An old in-flight job from storageVersion1 is refused with SNAPSHOT_STORAGE_UPGRADE_REQUIRED rather than continuing to append. Prefer installing this update only after the old job finishes; then start a new run. The first storageVersion2 run does a full replacement even if the old generation was otherwise current.

The hidden workspace and commit journal are necessary durable work/recovery storage for multi-execution Apps Script jobs. No extra visible business Tab is added. This change does not reduce the formal26 headers or change formulas,policy/auth,Avg Sales,existing daily trigger time,or business-stock tables.

## Factory Fix / Empty Columns

The factory input path now resolves marketplace_skus -> marketplace/sku master IDs and legal entity -> company,also resolving ID-based stock/forecast rows. Legacy complete rows still work. Conflicting/duplicate/missing identity or unreadable required tables refuse by named code,not guessed names or fabricated zero. Successfully read absent FC follows the existing zero-weight formula.

FACTORY rows carry factory_state/reason/CN/TW/pools. OVERSEAS and OP_STOCK rows normally leave those columns empty. FACTORY_POOL uses display_line_json for whole-pool facts,so its factory_state cells are also normally empty. Do not infer a calculation failure merely from those empty cells.

## Owner Update / Minimal Test

1. Use the new98_api_v1_site_allocation_snapshot.gs from the final publish folder. 01/42 remain the prior delivered repairs; no new01/42 changes in this patch. Do not replace other GS or manually edit DB rows.
2. Wait for the previous job to finish,save98,then update the EXISTING /exec deployment with a new version. Do not change the daily schedule. Timer functions use the saved editor source; /exec requires the new deployment.
3. First run siteAllocationSnapshotPublicationStatus if diagnosing current data. It ONLY reads the owned Snapshot/control state and logs counts/status codes; no SKU,numeric stock amounts,credentials or contact information are logged. This is not the writer and does not create a workspace.
4. When no job is active,run runDailySiteAllocationSnapshot ONCE. During RUNNING the formal table must remain unchanged; only the hidden work area grows. Wait for continuations and the final FINISH,not just the editor invocation completing.
5. Run siteAllocationSnapshotPublicationStatus again. Expect jobStatus DONE,storageVersion2,publicationPending false,and FACTORY/FACTORY_POOL unit counts/status or explicit errors. If FAILED,formal table must remain old and refused must name the issue. Share only this compact status log for follow-up; do not paste entire business tables.
6. On a successful replacement,only current unit/generation rows remain in the public Tab and old trailing cells are empty. Check Site Inventory3rd Party/CN/TW/details,Order Planning stocks and independent Avg Sales. Do not manually clear the table or execute0007/one-shot gap chains.

## Offline Evidence

The sealed prior overwrite2-formal-1 passed508/508 functional,13/13 structural,errors/guard/scope0. Final candidate3 additionally expands the hidden workspace beyond the default1000 rows before writing; a1846-row case and empty-page case are added. It includes actual KMFSA+KMSAS for FK-only listings and missing FC; failure-preserving all-or-none publication; one-rectangle overwrite/tail clearing; metadata-write failure and recovery; source/maintenance races; pending-commit entry/read gates; workspace ownership/reuse/loss/old-version checks. Seven explicitly declared runtime functions and the exact helper block are the only GS98 changes after newline normalization. The final test receipt is evidence/tests-overwrite3-formal-1.json.

Development history is not hidden: two builder attempts stopped before writing due to exact whitespace anchor mismatch; corrected the builder,not the input. overwrite2-dev-1 was496/498 with0 runtime/guard errors; the two failing tests were older source-preservation declarations SA-44/RP-SCOPE. They now normalize the six explicitly changed functions and exact appended helper,and OW-13 independently proves surrounding source equality. No assertions were deleted to make a data failure pass. Existing old receipts/packages remain unchanged.

NOT_RUN: real Apps Script platform,actual source identity/data,real table write/timeout recovery,real login,production quantities,14:00 timer chain and browser acceptance. Codex did not execute a production function,create a real Tab,write GS/DB,change schedules or deploy.
