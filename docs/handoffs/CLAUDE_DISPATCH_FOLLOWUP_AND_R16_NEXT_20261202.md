# Dispatch Follow-up And R16 Next Steps - 2026-12-02

## Isolated Main Hotfix

Parent: `2b706481`. The owner authorizes this separate Main push, not a merge or deployment of the R16 candidate.

### Native Investigation

The reported shipment's saved state is already `shipped`. A shipment-scoped read found exactly one confirmation event, 14 route nodes, one final snapshot and six `shipment_out` movements totalling 260 units. Each SKU was deducted once. Two document records and the actual Shipment Overview panel show Ready: Shipment Detail and Carrier Booking. No new Confirm, document retry or DB write was submitted during this investigation. Refreshing the browser and opening the existing Overview card displayed the completed state and its existing file links.

The screenshot's 301-second pending message matches the client's 300000-ms bounded `confirmShipmentAndDispatch` wait. The server's source-write fence was still pending when that recovery read ran. A timeout is not a zero-write failure: the server completed the dispatch and documents, while the old dialog retained its one-time IN_PROGRESS result. The exact execution-time bottleneck was not measured from cloud execution logs; no claim is made that this patch speeds up document generation.

### Narrow UI Change

After a validated DISPATCH-STATUS-V1 IN_PROGRESS response, the open confirmation dialog follows up with read-only `getShipmentDispatchStatus` calls, 15 seconds apart, at most 20 follow-ups and within a six-minute window. Only an actual server proof can release the existing hold. Elapsed time never proves completion.

Checks stop on a network error, malformed/wrong-shipment proof, non-IN_PROGRESS result, environment change, dialog close, page unmount, or the bound. Manual Check status remains available. Late replies cannot update a replacement dialog. A verified dispatch offers document navigation, never another dispatch. No automatic Save, Confirm, allocation, document generation or retry was added. The source lease and write timeout were not shortened, cleared or extended.

Entry token: `shipping-history.js?v=shipment-dispatch-followup-20261202-v1`. The earlier receipt-recovery messages remain intact.

### Evidence

- New `assets/tests/shipment-dispatch-followup.cjs`: original behavior failed all 9 initial tests; the final suite passes 12/0, including bounded reads, close/unmount, late replies, environment changes and failure cases.
- Five focused suites (follow-up, dispatch status, receipt recovery, no-rate policy, PO200 cache): 61/0.
- Real-page local Chrome dispatch-status suite: 52 checks at widths 1440/390, including a pending request completing after the first read. The original in-flight dispatch is simulated in the fake server; the page issues only status reads.
- No-rate browser: 20 checks. Document recovery/navigation browser: 38 checks. All three browser suites are offline/fake DB, with zero live writes or network requests.
- The document recovery extraction harness now includes the watcher helpers used by the real close handler; business assertions are unchanged.
- No full regression sweep is claimed. Native DB/UI evidence is separate from local tests.

`APPS_SCRIPT_SYNC_REQUIRED = NONE`

`BUNDLE_REBUILD_REQUIRED = NO`

Apps Script Production v364 is unchanged. Reverting this isolated commit removes the frontend change; it must NOT revert the already completed shipment, stock movements or files.

## Claude: Continue R16 Locally

The reported `fac8f879` candidate is not release-ready. Do not push, deploy, provision schema, recalculate or modify Google data under this handoff.

1. Merge the latest Main after checking ancestry, once, retaining both receipt recovery and this dispatch follow-up. Do not overwrite newer Main files with candidate copies. A later integrated page token may supersede this token only while preserving both behaviors and moving the relevant cache expectation.
2. Close mechanical release metadata: inventory every changed module, move truthful stamps for changed owners, align router/health expectations and correct the stale `18_` lock comment. For `04_` R55 versus R55-FCA1, trace the expected feature's implementation before deciding the correct new stamp. Do not merely rename code to claim an unverified feature.
3. After the final stamps settle, regenerate the production policy hash with the canonical build tool and update all pins consistently. Test both the matching artifact set and a deliberately mismatched set. Do not bypass the guard or hand-edit an expected value solely to turn a test green. Do not rebuild the calculation bundle unless its inputs changed; verify actual bytes/hash.
4. The hotfix suite previously described as missing is `assets/tests/shipping-plan-quotation-policy.test.cjs`. It has 32 internal policy checks and counts as one file-level test under `node --test`; this explains the reported 49/50 difference. Run it as well as the new follow-up and browser suites.
5. Make the stale-date fixture deterministic locally, without dropping business assertions or treating missing/current-date data as zero. Retain a separate current-date/freshness refusal case.
6. Rerun the affected integrated regression once after the final code/metadata changes, report baseline failures and private NOT RUN separately, then freeze one clean tip with its exact diff against latest Main. The operation table remains NOT APPROVED.
7. Line A PO rules, S/Q2 and G1-G5 remain owner decisions. Do not implement a new schema or policy by inferring approval from this shipment hotfix. Do not start another duplicate review/document loop; ask only the precise unresolved business questions.

## Added Owner Instruction: Walmart Planning And Physical WFS

The owner confirms GA0150-M, 40 units, is currently **planning only, destination KM Walmart**. Do not choose a physical receiving warehouse for this route.

Native warehouse reads found physical WFS rows for both ResUS/Walmart and KM/KM Walmart, including ATL1, DFW5s and IND3. They have distinct warehouse IDs and address fields. Two separate generic WFS marketplace rows still have no address. Do not turn those generic rows into physical ship-to locations or remove all destination checks.

Current Main already permits a matching MARKETPLACE planning destination in `16_ sadPlatformDestinationRefusal16_`; its two hardcoded logical WFS IDs are not the IDs of the physical FCs. Therefore the generic BUSINESS_COMMAND_ERROR in the screenshot does not establish that physical WFS is blocked.

The reported create-request key has no matching saved header in the bounded native read. Existing GA0150-M rows include unrelated historical/submitted/cancelled routes; do not reuse those IDs to repair this KM Walmart route. The exact underlying refusal and its original request outcome are not yet proven. Do not silently clear the unsaved/unknown hold or resend a route with no request ledger.

Next bounded investigation/fix, test first:

1. Reproduce the real page-to-API-to-`16_` route-save chain for KM / US / KM Walmart, GA0150-M 40, its declared factory and sea service. Planning payload must contain `destination_marketplace = KM Walmart` and no physical destination ID. Check why the UI reports UPDATE_EXISTING_ROUTE for an unsaved/not-found route. Trace the inner server refusal; generic BUSINESS_COMMAND_ERROR is not a business authority.
2. Prove logical planning saves and survives read-back, and Submit preserves the Walmart platform identity. Include both Walmart and KM Walmart, no Amazon substitution, and exactly one destination identity.
3. Separately prove Shipment Draft destination selection and Confirm accept active, unique, same-company, same-country physical WFS rows. Retain refusal of generic addressless platform placeholders, duplicate/inactive/wrong-company/wrong-country destinations and missing required document data.
4. Fix only a reproduced bug. If the original request has an unknown outcome, provide the smallest evidence-backed owner recovery step; do not bulk rewrite DB routes or discard the browser hold based only on a missing row.
5. Keep this task separate from the core calculation owner. No source-stock, PO, pricing or readiness rule changes, no new schema, no automatic shipment dispatch.
