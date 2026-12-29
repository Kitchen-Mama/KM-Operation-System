# Sales Reader v2 / Site Publication Repair

Base main: a977b2e98d6a74bcdfe6e142f7fb52374a100533.
The Owner reports deployment413 at10:30. That does not establish deployment of the later independent-sales router. SALES_BACKEND_UPDATE_REQUIRED means a successful response lacked the typed sales projection; it is not missing sales history and not proof that Snapshot failed.

## Update

Replace the existing [01_router.gs](candidate/gs/01_router.gs) and [42_api_v1_recommendation_workspace.gs](candidate/gs/42_api_v1_recommendation_workspace.gs), then create a NEW VERSION on the existing deployment, keeping /exec unchanged. Do not merely save the editor.

The sales reader is now self-contained in the router, with a distinct V2 namespace. No sales dependency on file100 remains. Once this router is deployed, the Owner may remove the old100 test file without breaking Avg Sales. Removing it before the router update would remove the v1 reader from editor HEAD; it does not change an already-versioned deployment by itself.

Do not modify98,63,43,47,49,71,DB,or daily schedules for this fix. Existing Snapshot rows and the normal14:00 chain remain in place; do not re-run gap materialization just to test sales.

## Confirmed Partial Snapshot Failure

Readonly UI observation found the existing Snapshot run PARTIAL. The worker's finish log refused OVERSEAS|ResUS|US because ResUS/US/EBay page2 failed DISPLAY_SKU_ORDER_BROKEN. Factory and other overseas units were published. The country/company overseas unit spans multiple marketplaces, so the failed EBay page also withheld the unit used by US/Amazon. Raw UI,endpoint,source and log text were not written into this package.

The real42 producer first sorted active SKUs, then appended excluded NEW placeholders without sorting the union before pagination. A synthetic counterexample using that exact producer block reproduces the same page2 error. The fix sorts the full union before slicing;98's completeness,revision,duplicate and ordering checks are unchanged.

After updating/deploying both files, the Owner can run runDailySiteAllocationSnapshot once to rebuild the partial unit through the normal completed-gap gate, or wait for the unchanged14:00 schedule. Do not run the full99 gap pipeline again just for this issue. Do not repeatedly click Run while a Snapshot job is active. The corrected rows require a successful new publication; a code push cannot retroactively change already stored rows.

The real factory allocator already treats a successfully read but absent FC as zero weight and publishes numeric CN/TW zero for a zero denominator. This is now explicitly tested. Unreadable sources or an unpublished site are not valid zero quantities.

Optional editor-only readonly check: siteInventorySalesReadiness. It performs no sheet read/write and no trigger change, and does NOT prove which /exec version is deployed. It should report build SITE-SALES-INDEPENDENT-2 and all runtime checks true.

After deployment and frontend refresh, Search the affected site. The projected response identifies SITE-SALES-INDEPENDENT-2. Verify daily normalized Avg Sales independently of allocation readiness, and verify a legitimate zero separately from missing history. Runtime success/real business values remain Owner acceptance, not established by synthetic tests.

Normal READY Snapshot has no visible explanation banner or empty banner gap. Preview and actual error states remain distinguishable. The frontend never invents sales or silently substitutes allocation averages.

## Tests

The suite exercises the real 42_ resolver,90_ calculator,frontend auth,db-api,bounded fetch,POST parser,router,TextOutput and response validation using synthetic I/O. File100 is not loaded to exercise the new production sales handler. Policy,authentication gates,target guard and existing writes are unchanged.

The new wire and producer-block harnesses each had an extraction-only SyntaxError (omitted async, and a handler return outside a function). The original contexts were restored without changing product assertions. Failed receipts are retained.
