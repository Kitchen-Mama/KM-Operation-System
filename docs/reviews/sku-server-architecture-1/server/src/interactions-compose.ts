// C0-SKU-INTERACTIONS-1 — the ONLY composition that switches writer routes on: an in-memory store (sku-store-memory.ts) + the
// SKU_INTERACTIONS_MAP (pm / admin write; eight roles read). It is for OFFLINE tests and has no start script, no socket, no Supabase,
// no env switch. The real start (full-api-compose.ts) is unchanged: SKU_GENERAL_READ_MAP, no `writes`, so POST / PATCH / PUT stay
// 405 there (tested). A real writer needs the SQL draft db/proposals/0201_sku_writer.PROPOSAL.sql reviewed, applied and verified
// under its own Owner approval — none of that is done here.
import { createApp } from './app.ts';
import type { PrincipalAdapter } from './principal.ts';
import type { Logger } from './redact.ts';
import { SKU_INTERACTIONS_MAP } from './policy.ts';
import type { MemoryStore } from './sku-store-memory.ts';

export function createInteractionsApp(d: { principals: PrincipalAdapter; store: MemoryStore; allowedOrigins: readonly string[]; logger: Logger }) {
  return createApp({ principals: d.principals, skus: d.store, writes: d.store, capabilities: SKU_INTERACTIONS_MAP, allowedOrigins: d.allowedOrigins, logger: d.logger });
}
