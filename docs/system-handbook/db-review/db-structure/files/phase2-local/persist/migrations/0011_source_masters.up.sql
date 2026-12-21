-- 0011_source_masters.up.sql  (agent B, P2-INTEGRATION-02, round 2026-12-18 b; applies AFTER 0001..0010)
-- CANDIDATE, ADDITIVE ONLY. Disposable loopback synthetic-data databases only. Nothing of C 0001..0008 / E 0009 is edited,
-- and no existing row is rewritten (staging.column_map is NOT updated: the new mapping is a separate table below).
--
-- Why: the PO document render reads sku_details and document_templates (ts/src/identity.ts skuLabels, ts/src/template.ts
-- templates / selectPoTemplate), but C 0005 has no such tables, so the DB source adapter fed them from static grids.
-- Placement follows each column's DB01 vnext_target in the header map (staging.column_map, C 0003):
--   sku_details        -> core.sku_details        (vnext_target core.sku_details.<col>)
--   document_templates -> ref.document_templates  (vnext_target ref.document_templates.<col>; new schema ref)
-- Every business column is TEXT (types NOT_PROFILED, same rule as C 0005). Column name, order and source are cited per
-- column as [B:HDR <sheet>#<column_index> <DB01 id> <disposition>] against header snapshot SNAP-LIVE-ROW1-20261217
-- (LIVE-HEADERS.json row 1, sha256 40b1b87c...), and the self-check at the end re-verifies every citation in SQL.
-- Excluded as OPEN (not guessed): sku_details#43 legacy_inventory_condition (NEW_LIVE_COLUMN_NEEDS_TARGET,
-- PENDING_DECISION_SIX_COLUMN A-D6). Not in the header map, therefore NOT created: sku_details.product_name_en /
-- factory_item_name / factory_item_unit (read by dgsSkuLabels_ with fallbacks; absent column = legacy blank) and
-- purchase_orders.series (the render takes series from purchase_order_lines.series, C 0005 column 8).
-- Keys: no business PK / UNIQUE is decided for these sheets (no SRC-PK row in C CONSTRAINTS.csv): an engineering
-- surrogate sys_row_id is the PK [B:ENG-PK-SURROGATE]; duplicate sku / template_key rows are kept (legacy reads them).
-- Lineage: the same sys_* columns, lineage FK and CHECK as C 0005, and C's core.km_row_version_guard trigger (CAS).

CREATE SCHEMA IF NOT EXISTS ref;  -- [B:ENG-SCHEMA-REF] DB01 vnext_target schema of document_templates

-- sku_details : SKU master (render: dgsSkuLabels_ 39_ 923-934 reads sku / product_name / product_name_cn). 42 of 43 live headers; excluded (OPEN): #43 legacy_inventory_condition
CREATE TABLE core."sku_details" (
  sys_row_id            bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,  -- [B:ENG-PK-SURROGATE] no business key decided
  "sku"                                    text,  -- [B:HDR sku_details#1 DB01-2160 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "product_name"                           text,  -- [B:HDR sku_details#2 DB01-2161 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "product_name_cn"                        text,  -- [B:HDR sku_details#3 DB01-2162 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "category"                               text,  -- [B:HDR sku_details#4 DB01-2163 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "series"                                 text,  -- [B:HDR sku_details#5 DB01-2164 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "lifecycle"                              text,  -- [B:HDR sku_details#6 DB01-2165 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "image_url"                              text,  -- [B:HDR sku_details#7 DB01-2166 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "gs1_code"                               text,  -- [B:HDR sku_details#8 DB01-2167 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "gs1_type"                               text,  -- [B:HDR sku_details#9 DB01-2168 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "item_length"                            text,  -- [B:HDR sku_details#10 DB01-2169 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "item_width"                             text,  -- [B:HDR sku_details#11 DB01-2170 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "item_height"                            text,  -- [B:HDR sku_details#12 DB01-2171 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "item_length_2"                          text,  -- [B:HDR sku_details#13 DB01-2172 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "item_width_2"                           text,  -- [B:HDR sku_details#14 DB01-2173 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "item_height_2"                          text,  -- [B:HDR sku_details#15 DB01-2174 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "item_dimension_unit"                    text,  -- [B:HDR sku_details#16 DB01-2175 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "item_weight"                            text,  -- [B:HDR sku_details#17 DB01-2176 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "item_weight_unit"                       text,  -- [B:HDR sku_details#18 DB01-2177 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "package_length"                         text,  -- [B:HDR sku_details#19 DB01-2178 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "package_width"                          text,  -- [B:HDR sku_details#20 DB01-2179 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "package_height"                         text,  -- [B:HDR sku_details#21 DB01-2180 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "package_dimension_unit"                 text,  -- [B:HDR sku_details#22 DB01-2181 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "package_weight"                         text,  -- [B:HDR sku_details#23 DB01-2182 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "package_weight_unit"                    text,  -- [B:HDR sku_details#24 DB01-2183 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "carton_length"                          text,  -- [B:HDR sku_details#25 DB01-2184 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "carton_width"                           text,  -- [B:HDR sku_details#26 DB01-2185 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "carton_height"                          text,  -- [B:HDR sku_details#27 DB01-2186 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "carton_dimension_unit"                  text,  -- [B:HDR sku_details#28 DB01-2187 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "carton_weight"                          text,  -- [B:HDR sku_details#29 DB01-2188 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "carton_weight_unit"                     text,  -- [B:HDR sku_details#30 DB01-2189 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "units_per_carton"                       text,  -- [B:HDR sku_details#31 DB01-2190 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "product_use"                            text,  -- [B:HDR sku_details#32 DB01-2191 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "material"                               text,  -- [B:HDR sku_details#33 DB01-2192 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "battery_type"                           text,  -- [B:HDR sku_details#34 DB01-2193 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "magnet_type"                            text,  -- [B:HDR sku_details#35 DB01-2194 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "minimum_price"                          text,  -- [B:HDR sku_details#36 DB01-2195 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "msrp"                                   text,  -- [B:HDR sku_details#37 DB01-2196 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "selling_price"                          text,  -- [B:HDR sku_details#38 DB01-2197 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "base_currency"                          text,  -- [B:HDR sku_details#39 DB01-2198 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "pm"                                     text,  -- [B:HDR sku_details#40 DB01-2199 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "created_at"                             text,  -- [B:HDR sku_details#41 DB01-2200 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "updated_at"                             text,  -- [B:HDR sku_details#42 DB01-2201 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  sys_row_version       bigint      NOT NULL DEFAULT 1 CHECK (sys_row_version >= 1),  -- [C:ENG-NN-CORE] [C:ENG-CK-POSITIVE] CAS
  sys_origin            text        NOT NULL CHECK (sys_origin IN ('MIGRATED', 'SERVER_COMMAND', 'SYNTHETIC_TEST')),  -- [C:ENG-NN-CORE] [C:ENG-CK-ENUM]
  sys_import_batch_id   text,
  sys_source_sheet      text,
  sys_source_row_number integer,
  sys_created_at        timestamptz NOT NULL DEFAULT now(),  -- [C:ENG-NN-CORE]
  sys_updated_at        timestamptz NOT NULL DEFAULT now(),  -- [C:ENG-NN-CORE]
  FOREIGN KEY (sys_import_batch_id, sys_source_sheet, sys_source_row_number)
    REFERENCES raw.source_row (batch_id, sheet, source_row_number),  -- [C:ENG-FK-LINEAGE]
  CHECK (sys_origin <> 'MIGRATED' OR (sys_import_batch_id IS NOT NULL AND sys_source_sheet = 'sku_details'
         AND sys_source_row_number IS NOT NULL))  -- [C:ENG-CK-LINEAGE]
);
CREATE TRIGGER "tg_sku_details_version" BEFORE UPDATE ON core."sku_details" FOR EACH ROW EXECUTE FUNCTION core.km_row_version_guard();
COMMENT ON TABLE core."sku_details" IS 'CANDIDATE (agent B 0011) SKU master (render: dgsSkuLabels_ 39_ 923-934 reads sku / product_name / product_name_cn). All business columns text: types NOT_PROFILED. Surrogate PK only; no business FK/UNIQUE/CHECK.';

-- document_templates : document template registry (render: dgsTemplates_ / dgsSelectPoTemplate_ 39_ 383-397, 896-900). 30 of 30 live headers; excluded (OPEN): none
CREATE TABLE ref."document_templates" (
  sys_row_id            bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,  -- [B:ENG-PK-SURROGATE] no business key decided
  "template_id"                            text,  -- [B:HDR document_templates#1 DB01-2006 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "template_key"                           text,  -- [B:HDR document_templates#2 DB01-2007 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "template_name"                          text,  -- [B:HDR document_templates#3 DB01-2008 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "document_type"                          text,  -- [B:HDR document_templates#4 DB01-2009 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "related_entity_type"                    text,  -- [B:HDR document_templates#5 DB01-2010 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "document_category"                      text,  -- [B:HDR document_templates#6 DB01-2011 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "document_usage"                         text,  -- [B:HDR document_templates#7 DB01-2012 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "series"                                 text,  -- [B:HDR document_templates#8 DB01-2013 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "sku"                                    text,  -- [B:HDR document_templates#9 DB01-2014 BLOCKED_TYPE_UNKNOWN SOURCE_TYPE_UNKNOWN_NOT_PROFILED]
  "supplier_id"                            text,  -- [B:HDR document_templates#10 DB01-2015 BLOCKED_TYPE_UNKNOWN SOURCE_TYPE_UNKNOWN_NOT_PROFILED]
  "factory_id"                             text,  -- [B:HDR document_templates#11 DB01-2016 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "carrier_id"                             text,  -- [B:HDR document_templates#12 DB01-2017 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "country"                                text,  -- [B:HDR document_templates#13 DB01-2018 BLOCKED_TYPE_UNKNOWN SOURCE_TYPE_UNKNOWN_NOT_PROFILED]
  "marketplace"                            text,  -- [B:HDR document_templates#14 DB01-2019 BLOCKED_TYPE_UNKNOWN SOURCE_TYPE_UNKNOWN_NOT_PROFILED]
  "language"                               text,  -- [B:HDR document_templates#15 DB01-2020 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "template_file_type"                     text,  -- [B:HDR document_templates#16 DB01-2021 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "template_file_id"                       text,  -- [B:HDR document_templates#17 DB01-2022 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "template_drive_url"                     text,  -- [B:HDR document_templates#18 DB01-2023 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "output_folder_id"                       text,  -- [B:HDR document_templates#19 DB01-2024 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "file_name_rule"                         text,  -- [B:HDR document_templates#20 DB01-2025 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "template_version"                       text,  -- [B:HDR document_templates#21 DB01-2026 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "status"                                 text,  -- [B:HDR document_templates#22 DB01-2027 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "is_active"                              text,  -- [B:HDR document_templates#23 DB01-2028 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "effective_from"                         text,  -- [B:HDR document_templates#24 DB01-2029 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "effective_to"                           text,  -- [B:HDR document_templates#25 DB01-2030 BLOCKED_TYPE_UNKNOWN SOURCE_TYPE_UNKNOWN_NOT_PROFILED]
  "remark"                                 text,  -- [B:HDR document_templates#26 DB01-2031 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "created_by"                             text,  -- [B:HDR document_templates#27 DB01-2032 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "created_at"                             text,  -- [B:HDR document_templates#28 DB01-2033 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "updated_by"                             text,  -- [B:HDR document_templates#29 DB01-2034 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  "updated_at"                             text,  -- [B:HDR document_templates#30 DB01-2035 MAP_EXACT_CANDIDATE TYPE_PROPOSED_NOT_PROFILED]
  sys_row_version       bigint      NOT NULL DEFAULT 1 CHECK (sys_row_version >= 1),  -- [C:ENG-NN-CORE] [C:ENG-CK-POSITIVE] CAS
  sys_origin            text        NOT NULL CHECK (sys_origin IN ('MIGRATED', 'SERVER_COMMAND', 'SYNTHETIC_TEST')),  -- [C:ENG-NN-CORE] [C:ENG-CK-ENUM]
  sys_import_batch_id   text,
  sys_source_sheet      text,
  sys_source_row_number integer,
  sys_created_at        timestamptz NOT NULL DEFAULT now(),  -- [C:ENG-NN-CORE]
  sys_updated_at        timestamptz NOT NULL DEFAULT now(),  -- [C:ENG-NN-CORE]
  FOREIGN KEY (sys_import_batch_id, sys_source_sheet, sys_source_row_number)
    REFERENCES raw.source_row (batch_id, sheet, source_row_number),  -- [C:ENG-FK-LINEAGE]
  CHECK (sys_origin <> 'MIGRATED' OR (sys_import_batch_id IS NOT NULL AND sys_source_sheet = 'document_templates'
         AND sys_source_row_number IS NOT NULL))  -- [C:ENG-CK-LINEAGE]
);
CREATE TRIGGER "tg_document_templates_version" BEFORE UPDATE ON ref."document_templates" FOR EACH ROW EXECUTE FUNCTION core.km_row_version_guard();
COMMENT ON TABLE ref."document_templates" IS 'CANDIDATE (agent B 0011) document template registry (render: dgsTemplates_ / dgsSelectPoTemplate_ 39_ 383-397, 896-900). All business columns text: types NOT_PROFILED. Surrogate PK only; no business FK/UNIQUE/CHECK.';

-- Header map of the new tables (additive; staging.column_map rows are left exactly as C generated them).
CREATE TABLE staging.column_map_core_b0011 (
  sheet          text    NOT NULL,  -- [B:ENG-NN]
  column_index   integer NOT NULL,  -- [B:ENG-NN]
  live_header    text    NOT NULL,  -- [B:ENG-NN] verbatim header (C 0003)
  target_table   text    NOT NULL,  -- [B:ENG-NN]
  target_column  text    NOT NULL,  -- [B:ENG-NN]
  disposition_id text    NOT NULL,  -- [B:ENG-NN] DB01 id
  disposition    text    NOT NULL,  -- [B:ENG-NN]
  migration_id   text    NOT NULL DEFAULT '0011_source_masters',
  PRIMARY KEY (sheet, column_index),
  FOREIGN KEY (sheet, column_index) REFERENCES staging.column_map (sheet, column_index)  -- [B:ENG-FK-HDR] cites C 0003
);
INSERT INTO staging.column_map_core_b0011 (sheet, column_index, live_header, target_table, target_column, disposition_id, disposition) VALUES
  ('sku_details', 1, 'sku', 'core.sku_details', 'sku', 'DB01-2160', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 2, 'product_name', 'core.sku_details', 'product_name', 'DB01-2161', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 3, 'product_name_cn', 'core.sku_details', 'product_name_cn', 'DB01-2162', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 4, 'category', 'core.sku_details', 'category', 'DB01-2163', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 5, 'series', 'core.sku_details', 'series', 'DB01-2164', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 6, 'lifecycle', 'core.sku_details', 'lifecycle', 'DB01-2165', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 7, 'image_url', 'core.sku_details', 'image_url', 'DB01-2166', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 8, 'gs1_code', 'core.sku_details', 'gs1_code', 'DB01-2167', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 9, 'gs1_type', 'core.sku_details', 'gs1_type', 'DB01-2168', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 10, 'item_length', 'core.sku_details', 'item_length', 'DB01-2169', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 11, 'item_width', 'core.sku_details', 'item_width', 'DB01-2170', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 12, 'item_height', 'core.sku_details', 'item_height', 'DB01-2171', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 13, 'item_length_2', 'core.sku_details', 'item_length_2', 'DB01-2172', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 14, 'item_width_2', 'core.sku_details', 'item_width_2', 'DB01-2173', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 15, 'item_height_2', 'core.sku_details', 'item_height_2', 'DB01-2174', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 16, 'item_dimension_unit', 'core.sku_details', 'item_dimension_unit', 'DB01-2175', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 17, 'item_weight', 'core.sku_details', 'item_weight', 'DB01-2176', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 18, 'item_weight_unit', 'core.sku_details', 'item_weight_unit', 'DB01-2177', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 19, 'package_length', 'core.sku_details', 'package_length', 'DB01-2178', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 20, 'package_width', 'core.sku_details', 'package_width', 'DB01-2179', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 21, 'package_height', 'core.sku_details', 'package_height', 'DB01-2180', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 22, 'package_dimension_unit', 'core.sku_details', 'package_dimension_unit', 'DB01-2181', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 23, 'package_weight', 'core.sku_details', 'package_weight', 'DB01-2182', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 24, 'package_weight_unit', 'core.sku_details', 'package_weight_unit', 'DB01-2183', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 25, 'carton_length', 'core.sku_details', 'carton_length', 'DB01-2184', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 26, 'carton_width', 'core.sku_details', 'carton_width', 'DB01-2185', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 27, 'carton_height', 'core.sku_details', 'carton_height', 'DB01-2186', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 28, 'carton_dimension_unit', 'core.sku_details', 'carton_dimension_unit', 'DB01-2187', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 29, 'carton_weight', 'core.sku_details', 'carton_weight', 'DB01-2188', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 30, 'carton_weight_unit', 'core.sku_details', 'carton_weight_unit', 'DB01-2189', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 31, 'units_per_carton', 'core.sku_details', 'units_per_carton', 'DB01-2190', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 32, 'product_use', 'core.sku_details', 'product_use', 'DB01-2191', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 33, 'material', 'core.sku_details', 'material', 'DB01-2192', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 34, 'battery_type', 'core.sku_details', 'battery_type', 'DB01-2193', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 35, 'magnet_type', 'core.sku_details', 'magnet_type', 'DB01-2194', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 36, 'minimum_price', 'core.sku_details', 'minimum_price', 'DB01-2195', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 37, 'msrp', 'core.sku_details', 'msrp', 'DB01-2196', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 38, 'selling_price', 'core.sku_details', 'selling_price', 'DB01-2197', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 39, 'base_currency', 'core.sku_details', 'base_currency', 'DB01-2198', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 40, 'pm', 'core.sku_details', 'pm', 'DB01-2199', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 41, 'created_at', 'core.sku_details', 'created_at', 'DB01-2200', 'MAP_EXACT_CANDIDATE'),
  ('sku_details', 42, 'updated_at', 'core.sku_details', 'updated_at', 'DB01-2201', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 1, 'template_id', 'ref.document_templates', 'template_id', 'DB01-2006', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 2, 'template_key', 'ref.document_templates', 'template_key', 'DB01-2007', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 3, 'template_name', 'ref.document_templates', 'template_name', 'DB01-2008', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 4, 'document_type', 'ref.document_templates', 'document_type', 'DB01-2009', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 5, 'related_entity_type', 'ref.document_templates', 'related_entity_type', 'DB01-2010', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 6, 'document_category', 'ref.document_templates', 'document_category', 'DB01-2011', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 7, 'document_usage', 'ref.document_templates', 'document_usage', 'DB01-2012', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 8, 'series', 'ref.document_templates', 'series', 'DB01-2013', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 9, 'sku', 'ref.document_templates', 'sku', 'DB01-2014', 'BLOCKED_TYPE_UNKNOWN'),
  ('document_templates', 10, 'supplier_id', 'ref.document_templates', 'supplier_id', 'DB01-2015', 'BLOCKED_TYPE_UNKNOWN'),
  ('document_templates', 11, 'factory_id', 'ref.document_templates', 'factory_id', 'DB01-2016', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 12, 'carrier_id', 'ref.document_templates', 'carrier_id', 'DB01-2017', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 13, 'country', 'ref.document_templates', 'country', 'DB01-2018', 'BLOCKED_TYPE_UNKNOWN'),
  ('document_templates', 14, 'marketplace', 'ref.document_templates', 'marketplace', 'DB01-2019', 'BLOCKED_TYPE_UNKNOWN'),
  ('document_templates', 15, 'language', 'ref.document_templates', 'language', 'DB01-2020', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 16, 'template_file_type', 'ref.document_templates', 'template_file_type', 'DB01-2021', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 17, 'template_file_id', 'ref.document_templates', 'template_file_id', 'DB01-2022', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 18, 'template_drive_url', 'ref.document_templates', 'template_drive_url', 'DB01-2023', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 19, 'output_folder_id', 'ref.document_templates', 'output_folder_id', 'DB01-2024', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 20, 'file_name_rule', 'ref.document_templates', 'file_name_rule', 'DB01-2025', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 21, 'template_version', 'ref.document_templates', 'template_version', 'DB01-2026', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 22, 'status', 'ref.document_templates', 'status', 'DB01-2027', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 23, 'is_active', 'ref.document_templates', 'is_active', 'DB01-2028', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 24, 'effective_from', 'ref.document_templates', 'effective_from', 'DB01-2029', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 25, 'effective_to', 'ref.document_templates', 'effective_to', 'DB01-2030', 'BLOCKED_TYPE_UNKNOWN'),
  ('document_templates', 26, 'remark', 'ref.document_templates', 'remark', 'DB01-2031', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 27, 'created_by', 'ref.document_templates', 'created_by', 'DB01-2032', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 28, 'created_at', 'ref.document_templates', 'created_at', 'DB01-2033', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 29, 'updated_by', 'ref.document_templates', 'updated_by', 'DB01-2034', 'MAP_EXACT_CANDIDATE'),
  ('document_templates', 30, 'updated_at', 'ref.document_templates', 'updated_at', 'DB01-2035', 'MAP_EXACT_CANDIDATE');

-- Source scope of one PO document job: the ONE definition used both by the reader (persist/src/db_source.ts, inside a
-- REPEATABLE READ READ ONLY snapshot) and by the write-time version check (km_po_source_lock, inside the writer's
-- transaction). Row text = to_jsonb(row) minus sys_created_at / sys_updated_at (session-TimeZone dependent text);
-- sys_row_version and sys_row_id stay in, so every CAS update and every delete / re-insert changes the digest.
-- Matching follows the ported reads (dgsStr_ = String(v).trim()): PO / line ids and line SKUs are compared trimmed.
--   purchase_orders      : the PO row(s) whose trimmed id equals the trimmed request id (dgsPoLoad_ / dgsFindRow_)
--   purchase_order_lines : its lines, ordered by purchase_order_line_id (same order as the previous adapter)
--   warehouses           : ALL rows (procurementFactoryMap_ needs the whole sheet to detect duplicate ids)
--   sku_details          : rows whose trimmed sku is a trimmed SKU of one of the PO's lines (dgsSkuLabels_ filters so);
--                          sheet order (sys_source_row_number, then sys_row_id): a later duplicate wins, as at the pin
--   document_templates   : ALL rows (dgsSelectPoTemplate_ filters type / status / window / scope itself)
CREATE FUNCTION core.km_source_rows(p_po text, p_table text)
RETURNS TABLE (ord bigint, r jsonb) LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF p_table = 'purchase_orders' THEN
    RETURN QUERY SELECT row_number() OVER (ORDER BY t.purchase_order_id), to_jsonb(t) - 'sys_created_at' - 'sys_updated_at'
      FROM core.purchase_orders t WHERE btrim(t.purchase_order_id) = btrim(p_po);
  ELSIF p_table = 'purchase_order_lines' THEN
    RETURN QUERY SELECT row_number() OVER (ORDER BY t.purchase_order_line_id), to_jsonb(t) - 'sys_created_at' - 'sys_updated_at'
      FROM core.purchase_order_lines t WHERE btrim(t.purchase_order_id) = btrim(p_po);
  ELSIF p_table = 'warehouses' THEN
    RETURN QUERY SELECT row_number() OVER (ORDER BY t.warehouse_id), to_jsonb(t) - 'sys_created_at' - 'sys_updated_at'
      FROM core.warehouses t;
  ELSIF p_table = 'sku_details' THEN
    RETURN QUERY SELECT row_number() OVER (ORDER BY coalesce(t.sys_source_row_number, 2147483647), t.sys_row_id), to_jsonb(t) - 'sys_created_at' - 'sys_updated_at'
      FROM core.sku_details t
     WHERE btrim(coalesce(t.sku, '')) <> ''
       AND btrim(t.sku) IN (SELECT btrim(l.sku) FROM core.purchase_order_lines l WHERE btrim(l.purchase_order_id) = btrim(p_po) AND l.sku IS NOT NULL);
  ELSIF p_table = 'document_templates' THEN
    RETURN QUERY SELECT row_number() OVER (ORDER BY coalesce(t.sys_source_row_number, 2147483647), t.sys_row_id), to_jsonb(t) - 'sys_created_at' - 'sys_updated_at'
      FROM ref.document_templates t;
  ELSE
    PERFORM audit.km_raise('SOURCE_TABLE_UNKNOWN', coalesce(p_table, '(null)'));
  END IF;
END $$;
COMMENT ON FUNCTION core.km_source_rows(text, text) IS 'CANDIDATE (agent B 0011): rows of one source table in the scope of one PO document job, in render order.';

-- Version of the whole source scope, computed from the SAME rows (format KM_SOURCE_VERSION_V1):
--   per table: rows = count, digest = sha256(row texts joined by LF in render order)
--   source_version = 'sv1:' || sha256('<table>:<rows>:<digest>' lines in fixed table order)
CREATE FUNCTION core.km_po_source_version(p_po text)
RETURNS jsonb LANGUAGE sql STABLE AS $$
  WITH t(name, pos) AS (VALUES ('purchase_orders', 1), ('purchase_order_lines', 2), ('warehouses', 3), ('sku_details', 4), ('document_templates', 5)),
  d AS (
    SELECT t.name, t.pos, count(s.r) AS n,
           encode(sha256(convert_to(coalesce(string_agg(s.r::text, E'\n' ORDER BY s.ord), ''), 'UTF8')), 'hex') AS digest
      FROM t LEFT JOIN LATERAL core.km_source_rows(p_po, t.name) s ON true
     GROUP BY t.name, t.pos)
  SELECT jsonb_build_object(
           'format', 'KM_SOURCE_VERSION_V1',
           'purchase_order_id', p_po,
           'source_version', 'sv1:' || encode(sha256(convert_to(string_agg(d.name || ':' || d.n || ':' || d.digest, E'\n' ORDER BY d.pos), 'UTF8')), 'hex'),
           'tables', jsonb_object_agg(d.name, jsonb_build_object('rows', d.n, 'digest', d.digest)))
    FROM d
$$;
COMMENT ON FUNCTION core.km_po_source_version(text) IS 'CANDIDATE (agent B 0011): KM_SOURCE_VERSION_V1 of one PO document job source scope (statement snapshot of the caller).';

-- Write-time check helper: FOR SHARE on every existing row of the scope (a concurrent UPDATE / DELETE of them waits until
-- the caller's transaction ends), then the version of the latest committed state (READ COMMITTED: the RETURN
-- expression takes a new snapshot after the locks). NOT covered: a concurrent INSERT of a NEW row into the scope
-- (phantom, e.g. a new PO line) is not blocked by row locks; the job's re-read drift check is the backstop.
CREATE FUNCTION core.km_po_source_lock(p_po text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE AS $$
BEGIN
  PERFORM 1 FROM core.purchase_orders t WHERE btrim(t.purchase_order_id) = btrim(p_po) FOR SHARE;
  PERFORM 1 FROM core.purchase_order_lines t WHERE btrim(t.purchase_order_id) = btrim(p_po) FOR SHARE;
  PERFORM 1 FROM core.warehouses t FOR SHARE;
  PERFORM 1 FROM core.sku_details t
   WHERE btrim(coalesce(t.sku, '')) <> ''
     AND btrim(t.sku) IN (SELECT btrim(l.sku) FROM core.purchase_order_lines l WHERE btrim(l.purchase_order_id) = btrim(p_po) AND l.sku IS NOT NULL)
   FOR SHARE;
  PERFORM 1 FROM ref.document_templates t FOR SHARE;
  RETURN core.km_po_source_version(p_po);
END $$;
COMMENT ON FUNCTION core.km_po_source_lock(text) IS 'CANDIDATE (agent B 0011): share-lock the existing source rows of one PO job, then return the current KM_SOURCE_VERSION_V1.';

-- Self-check: every column of the two tables (except sys_*) is cited, in order, by exactly one header-map row whose
-- live header, sheet and column_index agree with C 0003 raw.header_column (snapshot SNAP-LIVE-ROW1-20261217).
DO $$
DECLARE n_bad integer; n_cols integer; n_map integer;
BEGIN
  SELECT count(*) INTO n_cols FROM information_schema.columns
   WHERE ((table_schema = 'core' AND table_name = 'sku_details') OR (table_schema = 'ref' AND table_name = 'document_templates')) AND column_name NOT LIKE 'sys\_%';
  SELECT count(*) INTO n_map FROM staging.column_map_core_b0011;
  SELECT count(*) INTO n_bad FROM staging.column_map_core_b0011 m
    LEFT JOIN raw.header_column h ON h.header_snapshot_id = 'SNAP-LIVE-ROW1-20261217' AND h.sheet = m.sheet AND h.column_index = m.column_index
    LEFT JOIN staging.column_map c ON c.sheet = m.sheet AND c.column_index = m.column_index
    LEFT JOIN information_schema.columns ic ON ic.table_schema || '.' || ic.table_name = m.target_table AND ic.column_name = m.target_column
   WHERE h.header_text IS DISTINCT FROM m.live_header OR c.staging_column IS DISTINCT FROM m.target_column
      OR c.disposition_id IS DISTINCT FROM m.disposition_id OR c.vnext_target IS DISTINCT FROM m.target_table || '.' || m.target_column
      OR ic.data_type IS DISTINCT FROM 'text';
  IF n_bad <> 0 OR n_cols <> n_map OR n_map <> 72 THEN
    PERFORM audit.km_raise('B0011_HEADER_CITATION_MISMATCH', 'bad=' || n_bad || ' cols=' || n_cols || ' map=' || n_map);
  END IF;
END $$;
