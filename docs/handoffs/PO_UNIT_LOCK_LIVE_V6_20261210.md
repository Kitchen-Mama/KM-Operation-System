# Live PO Unit and Lock Repair V6

## Install

This package supersedes V5. If V5 is already installed, the only changed GS files are 13 and 39. Otherwise synchronize the combined 01 / 13 / 32 / 34 / 39 / 42 / 43 / 63 / 89 / 90 / 94 set; optionally add the read-only 97 diagnostic. Update the existing deployment, retaining its URL and access settings. Do not install older 39 from V5 afterward.

No DB schema/master changes, installer, trigger reset, second Shipment Confirm, or live Send PO by the agent is required. V5 stock allocation and snapshot recovery are included unchanged. Recalculate all-site gaps after first installing the stock allocation update.

## Root Cause and Scope

- KM22612001 (PO-411B8B8F-3) uses TPL-PO-CO1100-YOUXIN-V1. Its FACTORY_ITEM_UNIT already has the configured default PCS in document_template_fields. The specialized PO mapper omitted that default while mapping missing line-unit facts.
- The fix reads only that field's configured literal default, only for the canonical PO line path and text collection-item definition. An explicit line unit wins. SET templates retain SET. No default is invented, and required quantities, prices, amounts, dates and identifiers retain their previous strict behavior.
- A local read-only mapping check using the actual PO, its line and live template fields resolves PCS with no remaining missing or invalid fields. No production status, registry, file or email was written during verification.
- Initial shared-lock contention is now the typed PO_LOCK_UNAVAILABLE, proven before preparation. The UI explains that a single later retry is possible and performs no automatic resend. A lock-service exception is distinct and is not marked retryable.
- After rendering, files or an attempt row may already exist. The UI no longer falsely claims that every document failure created no registry row. Existing unknown-outcome readback gates and the document-before-issue hard gate are preserved.
- Rendering was already outside the ScriptLock and remains so. Lock contention can still occur during legitimate short DB commit/preparation sections; this repair does not remove serialization or pretend all future lock contention is impossible.

## Confirm Queue Behavior

- With background Confirm enabled, an accepted shipment does not block acceptance of a different shipment while its documents render. Same-shipment duplicates remain guarded.
- No application-level fixed maximum number of queued shipments is configured. Service runtime and quota constraints still apply; acceptance is not unlimited simultaneous rendering.
- Each worker execution starts at most one physical dispatch. Each document batch starts at most one new document and continues remaining classes later. Manual jobs have priority over scheduled jobs.
- Confirm jobs allow two attempts total (initial plus one automatic recovery). Business-data/configuration refusals can stop immediately for manual review. Budget continuation is not another Confirm or another stock deduction.

## Acceptance

After updating 13 and 39 and the deployment, refresh the PO page and press Send PO once on KM22612001. The owner should verify the generated document unit and issued status. The agent has not issued this real PO for testing.
