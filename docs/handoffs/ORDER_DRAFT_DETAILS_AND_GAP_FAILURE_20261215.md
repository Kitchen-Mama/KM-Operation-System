# Order Draft Details and Gap Failure Handling

## Scope

Owner authorized this package's commit, main push, and update of the existing Apps Script Web App. No Calculate, AI Plan, Send, Submit, Confirm, cancellation, inventory adjustment, or business-draft modification is included.

## Confirmed Failure

The scheduled Order Planning job advanced through all scopes and reported DONE despite scope errors and no newly materialized result rows. Readback still contained the previous run's READY rows. The existing lineage guard correctly refused those rows; it must not be weakened.

The previous worker discarded caught workspace exceptions, accumulated scope failures without retaining their named codes, and finalized based on cursor completion. The exact original scope-error causes were not retained and cannot be reconstructed from the final counters. A source-input drift is a supported diagnostic, not a proven explanation for every historical failure.

## Backend Changes

- 43 preserves named exception codes without storing exception bodies or secrets.
- Incomplete receiver harvests stop before shared-factory allocation, invalidation writes, or result writes; the prepass uses the same guard.
- 46 persists bounded, deduplicated scope diagnostics, including a UTF-8 byte budget.
- Scope failure counts are separate from row-error counters, so factory invalidation rewrites cannot erase failures.
- Terminal jobs with errors report FAILED rather than successful DONE. Historical diagnostics from a subsequently successful retry do not alone fail a job.
- A frozen job whose Ongoing inputs have changed requires a new explicit calculation; it is not silently restarted against new inputs. Transient failures retain bounded same-cursor retries.
- Existing source fingerprints, formulas, allocation rules, reservations, lease ownership, cancellation fences, and result lineage checks remain intact.

Only 43 and 46 change in Apps Script. No trigger, Property value, authentication, policy hash, deployment URL, or access permission is intentionally changed.

## Request Order Draft

- A full-width Details band appears above SKU In Total, T1, and T2 + T3.
- Rows use persisted request-line source identities to identify the exact company/site/SKU. Unspecified sites are not inferred.
- Expanding a card reads stored Order Planning results, sequentially and once per scope, with a short-lived cache and explicit refresh. No calculation or write is initiated.
- Quantities require current ready lineage and validated GAP_TRACE evidence. Stale, blocked, ambiguous, missing, and mismatched-month results remain unavailable, not zero.
- Displayed references are calculation opening stock, qualified shipment arrivals, factory credit actually applied in the requested periods, and admitted Ongoing arrivals. Factory credit is not whole-factory physical stock. Arrival totals are capped at the final requested month's cutoff and are not added together again as a new supply total.
- The band explicitly labels these as latest calculation references, not the immutable historical request snapshot or proof of the manually requested quantity.
- The gap quantity opens a concise read-only dialog for only that SKU and site. Equations are not extra table rows. Escape, explicit close, and backdrop close restore focus to the originating gap link. Existing Approved fields, schedules, notes, Save, and Submit behavior are not changed.
- Desktop widths of 1280, 1440, and 1920 keep SKU In Total, T1, and T2 + T3 in one row, including a five-SKU Series. Narrow screens stack sections and scroll tables locally. Company identity is stored in dedicated header attributes, not inferred from compact column labels.

## Frontend Follow-up Package

Owner separately authorized this frontend follow-up's commit and main push, excluding Calculate, AI Plan, and all business writes. Its publication evidence is separate from the preceding backend package:

- Order Planning Factory Stock displays the canonical site-allocated reference already supplied by its composer. It does not display whole-factory physical stock or the last gap calculation's applied credit. Known zero remains zero; absent or invalid allocation remains unavailable.
- The existing stored-gap lineage guard still protects suggested quantities and AI Plan. Displaying reference factory stock does not validate stale calculation rows.
- Overseas and Ongoing reads are deduplicated by exact company/country/marketplace scope, using the existing server display endpoints. Each response still adopts results per SKU and only after complete, same-version pagination has been verified.
- Stock and Ongoing retain independent requests, caches, and errors. The two-slot queue, allocation formulas, reservations, source fences, and editable order quantities are unchanged.
- A synthetic two-site, 25-SKU-per-site fixture requires four initial display requests instead of 100. This demonstrates request reduction, not a measured Live latency guarantee. Missing pages, duplicate identities, wrong scopes, and mixed versions fail without adopting partial stock results.
- This follow-up changes frontend files only; it requires no Apps Script deployment and does not start a calculation or repair the historical run.
- Related Node checks pass 126/126. Offline Playwright checks cover a five-SKU Series at desktop 1280/1440/1920 and mobile 390, per-SKU dialogs, all close paths, focus restoration, unchanged editable quantities, and no page-level overflow. These are not Live business acceptance or a full-repository test pass.

## Verification and Release

Focused automated tests and offline Playwright checks cover successful and failed lifecycle completion, transient retries, source drift, failure-count preservation, no incomplete shared allocation, exact source identity, valid zeroes, stale evidence, deduplicated reads, cache expiry, stale async replies, unchanged editable quantities, and desktop/mobile layout.

The older gap materialization integration suite has one pre-existing cancel-wiring assertion failure; it was reproduced using the unchanged HEAD versions of 43 and 46. This package does not claim a full-repository pass or Live business acceptance.

Editor backups, candidate hashes, copied-back editor verification, screenshots, release status, and deployment evidence are kept in the private output package. A deployment and main push do not repair the already-finished old run's data. After release, Owner must explicitly run a new Calculate and verify matching run lineage before All AI Plan. No business action is run as part of release verification.
