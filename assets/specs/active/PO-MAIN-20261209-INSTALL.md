# PO Main Update: 2026-12-09

This package promotes the accepted PO chain, not the Sandbox environment. The
production spreadsheet binding, endpoint, access configuration and allowed action
scope stay unchanged. The agent does not deploy Live GS or run business writes.

## Files

Create these two new Apps Script files (exactly one copy of each):

- `68_request_generation_lifecycle.gs`
- `95_po_main_install.gs`

Replace the complete contents of all twelve existing files in
`02-REPLACE-EXISTING`. Do not append their contents or retain duplicate old copies.
The generated `90_generated_supply_planning_bundle.gs` must be uploaded with its matching `01` and
`63` module pins, never alone.

`03-REFERENCE-ONLY` contains unchanged dependencies for comparison if health
reports missing/stale modules. It is not a second set of files to add. In
particular, `89` and `94` are the previous Live Confirm release, not new PO files.
Do not run their install functions as part of this PO update.

Do not replace `00_config.gs`, `84_password_access.gs`, Script Properties, secrets,
spreadsheet IDs, authentication, deployment access settings or timer settings.
Do not copy Sandbox guards, configuration, provisioners or test business rows.

## Owner Installation

1. In the existing **Live** Apps Script project, back up the current source and
   spreadsheet before editing. Save every added/replaced file before running any
   function. Do not deploy a partial file set.
2. Explicitly run `kmPoMainReadOnly20261209` in the editor. It validates the exact
   production target, required base tables and the supplier-date header status;
   it performs zero writes. A schema-ready false result before step 3 is normal.
3. Explicitly run `kmPoMainInstall20261209` once. It adds only the missing
   `supplier_expected_ready_date` header to `request_order_lines` and
   `purchase_order_lines`, plus the fourteen merged-production ledger headers to
   `order_planning_gap`. Historical business rows are not rewritten or backfilled.
   If a sheet grid has no spare columns, only the required blank columns are added.
   Header backup is logged first; it creates no business
   rows, stock movements, properties or triggers. It is idempotent. If interrupted,
   inspect the log and rerun this installer, not Send/Approve/Receive.
4. Run the read-only check again; require `schema_ready: true`. Inspect the system
   health/module stamps and require no missing or mismatched modules.
5. Update the existing Web App deployment to a **new version**, preserving its
   existing URL and access settings. Saving editor code alone does not update the
   deployed Web App. Hard-refresh the production frontend afterward.

The new frontend refuses new PO writes until the deployed backend reports the
matching production policy and complete module stamps. Existing Live Shipment
features retain the previous exact-policy compatibility during this update.
Do not disable this protection to work around an incomplete installation.

## Accepted Behavior

- Draft edits persist through the canonical generation lifecycle; Send waits for
  pending saves and uses an idempotent batch journal.
- Merged-production ledger and checked Gap materialization are promoted together.
  Historical Gap rows without valid ledger evidence require normal recalculation;
  installing headers alone never fabricates historical quantities.
- Approve uses one consent and proceeds to Create PO; uncertain outcomes require
  authoritative readback and do not automatically replay writes.
- Normal Phase 1 conversion may retain blank monetary fields. Explicit purchase
  setup validation remains available; no made-up prices are inserted.
- Internal KM numbering is assigned by the backend under a script lock:
  Taiwan `KM1` + `YYMM` + 3-digit sequence; China `KM2` + `YYMM` + 3-digit sequence.
  For example `KM22612001`. The independent factory PO number remains intact.
  Existing historical numbers are never renumbered by this update.
- Completed whole POs whose every remaining quantity is explicitly zero are
  excluded from the default overview. Partial/unknown quantities stay visible.
  History is empty on opening and Reset; Search/Enter explicitly produces results.
- Main and History filter controls are aligned across desktop/tablet/mobile.

## Verification Scope

Automated tests use mocked business data and offline browser contexts. They do
not constitute a Live transaction, data migration acceptance or deployment.
After owner deployment, inspect read-only health and the UI first. Do not resend
already-submitted requests or recreate existing POs to test the installation.
