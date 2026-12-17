# Factory Purchase Order SKU Summary

## Scope

Owner authorized the factory document correction and push to main. Aggregate
only the document projection, never the stored purchase-order allocation rows,
company ownership, receipts, stock or order status. No mail sending is added.

The old renderer printed each internal allocation as a factory line. The PO
model now groups exact, trimmed SKU values in first-appearance order and sums
ordered quantity, cartons and stored line amounts. Row numbers are consecutive.
Unknown values remain unknown, including partial unknown totals. Conflicting
units, prices, item names, carton sizes or conditions refuse generation before
a registry reservation, folder or file. No weighted price is invented.

Different completion/shipping dates remain visible within the single SKU row.
Date-formatted template fields format each distinct date rather than silently
choosing one commitment. Missing required dates still block generation.

Source checksum format `FACTORY_SKU_TOTALS_V1` includes the original ungrouped
model rows, not just the summary totals. Moving quantities between allocation
rows during rendering is still detected even if factory totals do not change.
Old Draft output checksums are superseded through the existing retention path.
Already-issued history is not automatically replaced or reissued.

## Verification

- Direct PO document suite: 38/38, including real issue/render/receipt paths,
  source drift, grouping, unknowns, conflicts, dates and old Draft output reuse.
- Focused six-file invocation: 51/51 Node test-runner results. This includes
  the 38 PO cases, not an additional 38. Three legacy self-running files report
  their own internal checks (carton order 13, contract hotfix 24, shipment
  recovery 18); these are a different reporting layer, not extra Node cases.
- Old `order-mainline-phase1.cjs` entry: 4/15 pass and 11 fail, reproduced with
  the pre-change runtime from HEAD. Failures include missing fixture dependencies
  and old source assertions. They are not repaired as part of this package.
- Old document-runtime E2E entry cannot start: its loader requests the absent
  `dfoSanitize_` helper from unchanged file 37. The PO extractor now includes
  the new helper, but this unrelated historical loader gap remains open.
- These are offline checks, not a whole-repository pass or Live acceptance.

## Manual GS Update

Only `assets/specs/active/apps-script/39_document_runtime_service.gs` changed
in the runtime. Copy the complete matching file into the existing Production
Apps Script project, save, and update the existing Web App deployment version.
Do not overwrite other files from older packages. No 90 bundle rebuild,
policy change, new endpoint, Properties or trigger update is required.

Git/Pages publication alone does not update the deployed Apps Script renderer.
Until the manual GS update, newly generated Live files still use the old code.

## Existing Document Correction

The specifically requested existing document was read through the authorized
Drive connection and copied into its original folder. The copy aggregates its
seven item rows into two SKUs, preserves quantities, dates, totals, packaging
instructions and image objects, and retains the original file unchanged.
This is an explicitly labelled corrected copy, not a new PO, stock movement,
email or silent replacement of a generated_documents registry entry.
Private source/output links and verification artifacts stay outside Git.

## Email Boundary

Current Send PO produces the document and performs the issue transition; it
does not email the supplier. A future email workflow needs a designated sender,
verified supplier recipients, message/attachment preview, authorization, quota
checks and a durable dispatch record. Unknown send outcomes must be reconciled
instead of automatically retried. No credentials or mail implementation are
included in this correction.
