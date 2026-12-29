// Synthetic fixtures (SYN data, opaque test tokens). Nothing here is a real account, key or URL.
// Every row uses OBSERVED header names only (contract.test.ts checks it); price columns carry synthetic values so the
// tests can prove they never reach a response.
import { createApp } from '../src/app.ts';
import { createMemoryPrincipalAdapter } from '../src/principal-memory.ts';
import type { MemoryState } from '../src/principal-memory.ts';
import { createMemorySkuSource } from '../src/sku-source-memory.ts';
import type { SynRows } from '../src/sku-source-memory.ts';
import type { CapabilityMap } from '../src/policy.ts';
import { KM_ROLES, SKU_GENERAL_READ_MAP } from '../src/policy.ts';
import { createLogger } from '../src/redact.ts';

export const ORIGIN = 'http://127.0.0.1:55910';
export const CAPS: CapabilityMap = SKU_GENERAL_READ_MAP;
/** synthetic price values: must never appear in any response */
export const PRICE_MARKERS = ['771.11', '772.22', '773.33', 'SYNCUR', '774.44', '775.55'];

export function state(): MemoryState {
  const sessions: MemoryState['sessions'] = {
    tA: { userId: 'U_A', alive: true }, tB: { userId: 'U_B', alive: true }, tN: { userId: 'U_N', alive: true },
    tSus: { userId: 'U_SUS', alive: true }, tEnded: { userId: 'U_A', alive: false }, tPm: { userId: 'U_PM', alive: true },
    tNew: { userId: 'U_NEW', alive: true }, tNoInv: { userId: 'U_NOINV', alive: true }, tNoRole: { userId: 'U_NOROLE', alive: true },
    tUnk: { userId: 'U_UNK', alive: true },
  };
  const users: MemoryState['users'] = {
    U_A: { status: 'ACTIVE', roles: ['operations_specialist'], siteIds: ['S_KMA', 'S_KMW'], revision: 3 },
    U_B: { status: 'ACTIVE', roles: ['operations_specialist'], siteIds: ['S_RES'], revision: 2 },
    U_N: { status: 'ACTIVE', roles: ['operations_specialist'], siteIds: [], revision: 1 },
    U_SUS: { status: 'SUSPENDED', roles: ['operations_specialist'], siteIds: ['S_KMA'], revision: 5 },
    U_PM: { status: 'ACTIVE', roles: ['pm'], siteIds: ['S_KMA'], revision: 1 },
    U_NOROLE: { status: 'ACTIVE', roles: [], siteIds: ['S_KMA'], revision: 1 },
    U_UNK: { status: 'ACTIVE', roles: ['warehouse_superuser'], siteIds: ['S_KMA'], revision: 1 },
  };
  for (const r of KM_ROLES) { sessions['r_' + r] = { userId: 'U_R_' + r, alive: true }; users['U_R_' + r] = { status: 'ACTIVE', roles: [r], siteIds: [], revision: 1 }; }
  return { calls: 0, sessions, users, invitations: { U_NEW: { email: 'review-person-3@example.invalid', open: true } } };
}

const price = { minimum_price: '771.11', msrp: '772.22', selling_price: '773.33', base_currency: 'SYNCUR' };
export function sku(o: Record<string, unknown>): Record<string, unknown> {
  return { product_name_cn: null, category: 'Cookware', lifecycle: 'Active', image_url: null, gs1_code: null, gs1_type: null,
    item_length: '10', item_width: '5', item_height: '3', item_length_2: null, item_width_2: null, item_height_2: null, item_dimension_unit: 'cm',
    item_weight: 1.5, item_weight_unit: 'kg', units_per_carton: 6, product_manager: 'SYN PM', created_at: '2026-12-01', updated_at: '2026-12-02', ...price, ...o };
}
export function feature(o: Record<string, unknown>): Record<string, unknown> {
  return { product_title: 'SYN title', product_description: 'SYN description', bullet_point_1: 'SYN b1', bullet_point_2: '', bullet_point_3: 'SYN b3',
    bullet_point_4: null, bullet_point_5: null, bullet_point_6: null, bullet_point_7: 'SYN b7', generic_keyword: 'syn keyword', created_at: '2026-12-01', updated_at: '2026-12-02', ...o };
}
const lp = { fx_rate: '774.44', regular_price: '775.55', referral_fee_rate: '0.15' };

export function rows(): SynRows {
  return {
    company_legal_entities: [{ company_legal_entity_id: 'C_KM', company: 'SYN KM' }, { company_legal_entity_id: 'C_RES', company: 'SYN RES' }],
    marketplaces: [
      { marketplace_id: 'S_KMA', company_legal_entity_id: 'C_KM', country: 'US', marketplace: 'Amazon', marketplace_display_name: 'SYN KM Amazon US' },
      { marketplace_id: 'S_KMW', company_legal_entity_id: 'C_KM', country: 'US', marketplace: 'Walmart', marketplace_display_name: 'SYN KM Walmart US' },
      { marketplace_id: 'S_RES', company_legal_entity_id: 'C_RES', country: 'TW', marketplace: 'Shopee', marketplace_display_name: 'SYN RES Shopee TW' },
    ],
    product_series: [{ series_id: 'SER1', series: 'SYN Series One' }, { series_id: 'SER2', series: 'SYN Series Two' }, { series_id: 'SER3', series: 'SYN Series Three' }],
    sku_details: [
      sku({ sku_id: 'SKU1', sku: 'SYN-001', product_name: 'SYN Pan', series_id: 'SER1', series: 'SYN Series One', inventory_condition: 'NEW' }),
      sku({ sku_id: 'SKU2', sku: 'SYN-002', product_name: 'SYN Pot', series_id: null, series: null, inventory_condition: 'LIKE_NEW', lifecycle: 'EOL' }),
      sku({ sku_id: 'SKU_BAD', sku: 'SYN-003', product_name: 'SYN Lid', series_id: null, series: null, inventory_condition: 'new' }),
      sku({ sku_id: 'SKU_SER', sku: 'SYN-004', product_name: 'SYN Wok', series_id: 'SER_GONE', series: 'SYN Gone', inventory_condition: 'NEW' }),
      sku({ sku_id: 'SKU/7', sku: 'SYN-007', product_name: 'SYN Slash', series_id: null, series: null, inventory_condition: 'NEW', category: 'Tools' }),
      sku({ sku_id: 'SKU3', sku: 'SYN-008', product_name: 'SYN Kettle', series_id: 'SER3', series: 'SYN Series Three X', inventory_condition: 'NEW' }),
      sku({ sku_id: 'SKU4', sku: 'SYN-009', product_name: 'SYN Pan Large', series_id: 'SER1', series: 'SYN Series One', inventory_condition: 'LIKE_NEW' }),
    ],
    marketplace_skus: [
      { marketplace_sku_id: 'L1', marketplace_id: 'S_KMA', sku_id: 'SKU1', site_sku: 'ABC-1', ...lp },
      { marketplace_sku_id: 'L2', marketplace_id: 'S_RES', sku_id: 'SKU2', site_sku: 'X-2', ...lp },
      { marketplace_sku_id: 'L3', marketplace_id: 'S_KMW', sku_id: 'SKU1', site_sku: 'dup', ...lp },
      { marketplace_sku_id: 'L4', marketplace_id: 'S_KMW', sku_id: 'SKU2', site_sku: ' DUP ', ...lp },
      { marketplace_sku_id: 'L5', marketplace_id: 'S_KMA', sku_id: 'SKU_BAD', site_sku: 'B-5', ...lp },
      { marketplace_sku_id: 'L6', marketplace_id: 'S_RES', sku_id: 'SKU1', site_sku: 'ABC-1', ...lp },
      { marketplace_sku_id: 'L7', marketplace_id: 'S_RES', sku_id: 'SKU_BAD', site_sku: 'B-7', ...lp },
    ],
    product_features: [
      feature({ feature_id: 'F1', series_id: 'SER1', language: 'en', product_title: 'SYN english title' }),
      feature({ feature_id: 'F2', series_id: 'SER1', language: 'zh-TW', product_title: 'SYN zh title' }),
      feature({ feature_id: 'F3', series_id: 'SER2', language: 'en' }),
      feature({ feature_id: 'F4', series_id: 'SER2', language: ' EN ' }),
      feature({ feature_id: 'F5', series_id: 'SER3', language: 'en' }),
    ],
  };
}

export function makeApp(o: { st?: MemoryState; rw?: SynRows; caps?: CapabilityMap } = {}) {
  const st = o.st ?? state();
  const logs: string[] = [];
  let n = 0;
  const app = createApp({
    principals: createMemoryPrincipalAdapter(st), skus: createMemorySkuSource(o.rw ?? rows()), capabilities: o.caps ?? CAPS,
    allowedOrigins: [ORIGIN], logger: createLogger(l => logs.push(l)), requestId: () => 'req-' + (++n), now: () => 0,
  });
  return { app, st, logs };
}

export async function call(app: ReturnType<typeof makeApp>['app'], method: string, path: string,
  o: { token?: string; auth?: string; origin?: string; body?: string; bodyOnGet?: number; headers?: Record<string, string> } = {}) {
  const h = new Headers(o.headers ?? {});
  if (o.auth !== undefined) h.set('Authorization', o.auth); else if (o.token !== undefined) h.set('Authorization', 'Bearer ' + o.token);
  if (o.origin !== undefined) h.set('Origin', o.origin);
  const init: RequestInit = { method, headers: h };
  if (o.body !== undefined) init.body = o.body;
  const res = await app.handle(new Request('http://127.0.0.1:55910' + path, init), o.bodyOnGet !== undefined ? { bodyBytesOnGet: o.bodyOnGet } : {});
  const text = res.status === 204 ? '' : await res.text();
  const body = text ? JSON.parse(text) as Record<string, unknown> : {};
  return { status: res.status, body, text, headers: res.headers };
}
