-- SUPERSEDED by SKU-DEV-UAT-PREP-1 (2026-12-24). NEVER RUN. Kept only as history; not in any apply order.
-- Reason: the Owner removed marketplaces.fulfillment_model in the backup itself; the 40-table freeze row-1 headers show the
-- six tables at 117 (marketplaces 14). The register and 0001 were REGENERATED at 117 (condition P4 below), so on a fresh Dev
-- project the column is simply never created. No 118-column 0001 was ever executed anywhere, so this ALTER has no target.
-- P2/P3 (listing crosswalk; Live GS consumers of the old column) remain Live-migration questions, not Dev DDL.
--
-- SKU-DEV-INTEGRATION-PACK-1 — PROPOSAL ONLY (118 observed -> 117 target). NOT in the apply order, NOT applied, NOT approved.
-- Target decision (Owner): fulfillment_model lives ONLY on the listing (public.marketplace_skus.fulfillment_model). The
-- observed backup still has marketplaces.fulfillment_model (row-1 headers 2026-12-24T08:49:56.332Z), so 0001 keeps it.
-- This file must NOT be run until ALL of the following are true and recorded:
--   P1 the backup / source sheet itself has dropped the column (re-read row-1 headers show 117), approved by Owner;
--   P2 every listing that relied on the site default carries its own fulfillment_model (data crosswalk reviewed: no
--      listing left NULL where the site column had a value) — a business-data step, not done in this pack;
--   P3 no reader / writer / GS / frontend consumer reads marketplaces.fulfillment_model (consumer list reviewed);
--   P4 the register (tools/build-register.cjs) is regenerated from the new evidence and 0001 regenerated: on a FRESH Dev
--      project the column is then simply never created and this ALTER is unnecessary.
-- It exists only for a Dev project that already ran the 118-column 0001. It is not a value-preserving change.
BEGIN;
ALTER TABLE public.marketplaces DROP COLUMN fulfillment_model;
COMMIT;
