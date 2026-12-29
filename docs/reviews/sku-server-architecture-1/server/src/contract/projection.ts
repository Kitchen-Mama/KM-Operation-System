// Field groups for every OBSERVED column of the six tables (register.generated.ts). The `satisfies Record<…>` checks make
// the classification exhaustive at compile time: a column missing here, or a name that is not an observed header, does
// not type-check. Select lists and DTOs are derived from these groups — no column name is typed anywhere else.
//
// Groups:
//   GENERAL            readable by the ten SKU-general roles (Owner, SKU Details / Handbook general content)
//   PRICE_SENSITIVE    price / fx / commission: default deny until separately authorised (Owner policy)
//   CONTACT_SENSITIVE  legal / tax id / address / contact person: default deny
//   AUDIT_IDENTITY     who created / updated (person identifiers): not exposed in this slice
//   NOT_IN_SLICE       exists, not needed by the two pages; not selected
import type { ColumnOf, TableName } from './register.generated.ts';
import { OBSERVED_HEADERS } from './register.generated.ts';

export type FieldGroup = 'GENERAL' | 'PRICE_SENSITIVE' | 'CONTACT_SENSITIVE' | 'AUDIT_IDENTITY' | 'NOT_IN_SLICE';

export const GROUPS = {
  sku_details: {
    sku_id: 'GENERAL', sku: 'GENERAL', product_name: 'GENERAL', product_name_cn: 'GENERAL', category: 'GENERAL', series: 'GENERAL',
    series_id: 'GENERAL', lifecycle: 'GENERAL', image_url: 'GENERAL', gs1_code: 'GENERAL', gs1_type: 'GENERAL',
    item_length: 'GENERAL', item_width: 'GENERAL', item_height: 'GENERAL', item_length_2: 'GENERAL', item_width_2: 'GENERAL', item_height_2: 'GENERAL',
    item_dimension_unit: 'GENERAL', item_weight: 'GENERAL', item_weight_unit: 'GENERAL',
    package_length: 'GENERAL', package_width: 'GENERAL', package_height: 'GENERAL', package_dimension_unit: 'GENERAL', package_weight: 'GENERAL', package_weight_unit: 'GENERAL',
    carton_length: 'GENERAL', carton_width: 'GENERAL', carton_height: 'GENERAL', carton_dimension_unit: 'GENERAL', carton_weight: 'GENERAL', carton_weight_unit: 'GENERAL',
    units_per_carton: 'GENERAL', product_use: 'GENERAL', material: 'GENERAL', battery_type: 'GENERAL', magnet_type: 'GENERAL',
    minimum_price: 'PRICE_SENSITIVE', msrp: 'PRICE_SENSITIVE', selling_price: 'PRICE_SENSITIVE', base_currency: 'PRICE_SENSITIVE',
    product_manager: 'GENERAL', created_at: 'GENERAL', updated_at: 'GENERAL', inventory_condition: 'GENERAL',
  },
  product_features: {
    feature_id: 'GENERAL', series_id: 'GENERAL', language: 'GENERAL', product_title: 'GENERAL', product_description: 'GENERAL',
    bullet_point_1: 'GENERAL', bullet_point_2: 'GENERAL', bullet_point_3: 'GENERAL', bullet_point_4: 'GENERAL', bullet_point_5: 'GENERAL',
    bullet_point_6: 'GENERAL', bullet_point_7: 'GENERAL', generic_keyword: 'GENERAL', created_at: 'GENERAL', updated_at: 'GENERAL',
  },
  product_series: { series_id: 'GENERAL', series: 'GENERAL' },
  marketplace_skus: {
    marketplace_sku_id: 'GENERAL', marketplace_id: 'GENERAL', sku_id: 'GENERAL', site_sku: 'GENERAL', marketplace_product_id: 'GENERAL',
    marketplace_sku_status: 'GENERAL', replenishment_model: 'GENERAL', fulfillment_model: 'GENERAL',
    fx_rate: 'PRICE_SENSITIVE', fx_rate_date: 'PRICE_SENSITIVE', auto_regular_price: 'PRICE_SENSITIVE', auto_minimum_price: 'PRICE_SENSITIVE',
    auto_msrp: 'PRICE_SENSITIVE', regular_price: 'PRICE_SENSITIVE', minimum_price: 'PRICE_SENSITIVE', msrp: 'PRICE_SENSITIVE',
    product_url: 'GENERAL', referral_fee_rate: 'PRICE_SENSITIVE', launch_date: 'GENERAL', created_at: 'GENERAL', updated_at: 'GENERAL',
  },
  marketplaces: {
    marketplace_id: 'GENERAL', company_legal_entity_id: 'GENERAL', country: 'GENERAL', marketplace: 'GENERAL', marketplace_display_name: 'GENERAL',
    marketplace_alias: 'NOT_IN_SLICE', currency: 'NOT_IN_SLICE', allocation_priority: 'NOT_IN_SLICE',
    status: 'NOT_IN_SLICE', created_by: 'AUDIT_IDENTITY', created_at: 'NOT_IN_SLICE', updated_by: 'AUDIT_IDENTITY', updated_at: 'NOT_IN_SLICE', note: 'NOT_IN_SLICE',
  },
  company_legal_entities: {
    company_legal_entity_id: 'GENERAL', company: 'GENERAL', legal_name: 'CONTACT_SENSITIVE', display_name: 'NOT_IN_SLICE', country: 'NOT_IN_SLICE',
    address_line_1: 'CONTACT_SENSITIVE', address_line_2: 'CONTACT_SENSITIVE', city: 'CONTACT_SENSITIVE', state_or_region: 'CONTACT_SENSITIVE',
    postal_code: 'CONTACT_SENSITIVE', tax_or_business_id: 'CONTACT_SENSITIVE', contact_name: 'CONTACT_SENSITIVE', contact_phone: 'CONTACT_SENSITIVE',
    contact_email: 'CONTACT_SENSITIVE', is_active: 'NOT_IN_SLICE', note: 'NOT_IN_SLICE', created_by: 'AUDIT_IDENTITY', created_at: 'NOT_IN_SLICE',
    updated_by: 'AUDIT_IDENTITY', updated_at: 'NOT_IN_SLICE',
  },
} as const satisfies { [T in TableName]: Record<ColumnOf<T>, FieldGroup> };

/** Primary key per table (keyset paging + identity). */
export const PK = {
  sku_details: 'sku_id', product_features: 'feature_id', product_series: 'series_id',
  marketplace_skus: 'marketplace_sku_id', marketplaces: 'marketplace_id', company_legal_entities: 'company_legal_entity_id',
} as const satisfies { [T in TableName]: ColumnOf<T> };

/** Columns of a table in a group, in OBSERVED header order (never hand-typed). */
export function columnsIn<T extends TableName>(t: T, g: FieldGroup): ColumnOf<T>[] {
  const groups = GROUPS[t] as Record<string, FieldGroup>;
  return (OBSERVED_HEADERS[t] as readonly string[]).filter(c => groups[c] === g) as ColumnOf<T>[];
}

/** The tables the ACTIVE slice (SKU Details + SKU Handbook) reads, and the exact select list of each: GENERAL only. */
export const ACTIVE_TABLES = ['sku_details', 'product_series', 'product_features'] as const;
export type ActiveTable = (typeof ACTIVE_TABLES)[number];
export function selectList(t: TableName): string[] { return columnsIn(t, 'GENERAL'); }
