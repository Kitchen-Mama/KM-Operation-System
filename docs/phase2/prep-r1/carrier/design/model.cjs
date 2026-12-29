'use strict';
// Room A / Carrier final candidate model. DESIGN ONLY: no SQL, no schema application.
// Single source for TARGET-COLUMNS.csv, LEGACY-MAP.csv and the column tables in CARRIER-FINAL.md.
//
// column_state : OWNER_DIRECTION  = column is in the Owner-listed headers and the five-table direction (O02)
//                PENDING_D15      = proposed new service column; Owner has not approved it (D15)
// rule_state   : CONFIRMED        = behaviour stated by the Owner (source names the decision)
//                PROPOSED         = engineering recommendation, not approved
//                OPEN             = question; no default, no constraint is applied
//                NONE             = no rule beyond keeping the value

const SRC = {
  O02: 'Owner: five tables / three UI levels (O02)',
  O03: 'Owner: fixed weekly slots (O03, reaffirmed 2026-12-29 decisions)',
  O04: 'Owner: all current slots of a service share lead time and rates (O04)',
  O05: 'Owner: different origin cities are different services (O05)',
  Q1: 'Owner Q1: origin country required, origin place optional, specific-then-country fallback',
  Q2: 'Owner Q2: default USD; fuel is a percent; customs/document per shipment(ticket)',
  Q3: 'Owner Q3: lead-time start and end days are counted',
  Q4: 'Owner Q4: different origin cities may have different lead times; users maintain services',
  Q12: 'Owner Q12: roles from workflow sources; RLS not configured by this design',
  CL2: 'claude-2 candidate (inferred from column name)',
  CL2DOC: 'claude-2 candidate (documented meaning)',
};

// helper: c(column, type, nullable, opts)
function c(column, type, nullable, o) {
  o = o || {};
  return {
    column, type, nullable,
    default_proposal: o.def || '',
    unit_meaning: o.meaning || '',
    key_candidate: o.key || '',
    inherited_from: o.inh || '',
    legacy_sources: o.leg || [],
    disposition: o.disp || 'KEEP',
    column_state: o.cs || 'OWNER_DIRECTION',
    rule_state: o.rs || 'NONE',
    decision_source: o.src || SRC.O02,
    pending: o.pend || '',
    purpose_certainty: o.cert || 'NAME',
  };
}

const ROUTE_INH = 'carrier_services (via service_id)';

const TABLES = [
  {
    table: 'carriers', level: 'UI level 1: Carrier', pk: 'carrier_id', fks: [],
    row: 'One carrier company.',
    children: ['carrier_services.carrier_id'],
    columns: [
      c('carrier_id', 'text', 'NOT NULL', { key: 'PK', meaning: 'carrier identifier; legacy value preserved unchanged', leg: ['carriers.carrier_id'] }),
      c('carrier_code', 'text', 'NULL', { key: 'UNIQUE candidate only; scope open (D2)', rs: 'OPEN', pend: 'D2', leg: ['carriers.carrier_code'] }),
      c('company_name', 'text', 'NULL', { meaning: 'meaning open: legal/company name vs display (D1); never used for permissions', rs: 'OPEN', pend: 'D1', leg: ['carriers.company_name'] }),
      c('carrier_name', 'text', 'NOT NULL (proposed)', { meaning: 'carrier display name', rs: 'PROPOSED', src: SRC.CL2, leg: ['carriers.carrier_name'] }),
      c('carrier_type', 'text', 'NULL', { meaning: 'value list not established', leg: ['carriers.carrier_type'] }),
      c('contact_name', 'text', 'NULL', { meaning: 'contact person (personal data; read scope follows Q12, default deny)', leg: ['carriers.contact_name'] }),
      c('contact_email', 'text', 'NULL', { meaning: 'contact email (personal data; default deny)', leg: ['carriers.contact_email'] }),
      c('contact_phone', 'text', 'NULL', { meaning: 'contact phone kept as text (leading zeros / +country code preserved)', leg: ['carriers.contact_phone'] }),
      c('address_line_1', 'text', 'NULL', { meaning: 'carrier office address line 1', leg: ['carriers.address_line_1'] }),
      c('address_line_2', 'text', 'NULL', { meaning: 'carrier office address line 2', leg: ['carriers.address_line_2'] }),
      c('city', 'text', 'NULL', { meaning: 'carrier office city; NOT a service origin', leg: ['carriers.city'] }),
      c('state', 'text', 'NULL', { meaning: 'address state/province; NOT a status column', leg: ['carriers.state'] }),
      c('country', 'text', 'NULL', { meaning: 'carrier office country; NOT a service origin', leg: ['carriers.country'] }),
      c('postal_code', 'text', 'NULL', { meaning: 'office postal code kept as text (leading zeros preserved)', leg: ['carriers.postal_code'] }),
      c('website', 'text', 'NULL', { meaning: 'carrier website', leg: ['carriers.website'] }),
      c('tax_id', 'text', 'NULL', { meaning: 'carrier tax identifier (restricted read; Q12)', leg: ['carriers.tax_id'] }),
      c('is_active', 'boolean', 'NOT NULL (proposed)', { meaning: 'carrier can be chosen for new work; legacy blank is not converted to false', rs: 'PROPOSED', src: SRC.CL2, leg: ['carriers.is_active'] }),
      c('created_at', 'timestamptz', 'NOT NULL (proposed)', { def: 'now() (proposed, technical)', meaning: 'technical audit time', rs: 'PROPOSED', src: SRC.CL2, leg: ['carriers.created_at'] }),
      c('updated_at', 'timestamptz', 'NOT NULL (proposed)', { def: 'now() (proposed, technical)', meaning: 'technical audit time', rs: 'PROPOSED', src: SRC.CL2, leg: ['carriers.updated_at'] }),
    ],
  },
  {
    table: 'carrier_services', level: 'UI level 2: Service (the added fifth table)', pk: 'service_id',
    fks: ['carrier_id -> carriers.carrier_id (ON DELETE RESTRICT)'],
    row: 'One service: carrier + origin country (+ optional origin region/city) + destination + shipping method + last mile. A different origin city is a different service (O05). origin_city NULL = country-level service.',
    children: ['carrier_service_lead_times.service_id', 'carrier_service_slots.service_id', 'carrier_rate_cards.service_id'],
    identity: ['carrier_id', 'origin_country', 'origin_region', 'origin_city', 'destination_country', 'destination_region', 'shipping_method', 'last_mile_delivery'],
    columns: [
      c('service_id', 'text', 'NOT NULL', { key: 'PK', meaning: 'legacy service_id preserved when the legacy service has one origin-city group; split legacy services get new ids, 1->n recorded in the migration crosswalk (not a runtime table)', disp: 'NEW_TABLE_KEY', rs: 'CONFIRMED', src: SRC.O05, pend: 'new-id format (engineering)', leg: ['carrier_lead_times.service_id', 'carrier_service_schedules.service_id', 'carrier_rate_cards.service_id'], cert: 'DOC' }),
      c('carrier_id', 'text', 'NOT NULL', { key: 'FK -> carriers (RESTRICT); index', meaning: 'owning carrier; moved here from three child tables, only when all child rows agree', disp: 'MOVED_HERE', leg: ['carrier_lead_times.carrier_id', 'carrier_service_schedules.carrier_id', 'carrier_rate_cards.carrier_id'] }),
      c('service_name', 'text', 'NULL', { meaning: 'display name for the service', disp: 'NEW_PROPOSED', cs: 'PENDING_D15', rs: 'OPEN', src: 'D15 (not approved)', pend: 'D15' }),
      c('origin_country', 'text', 'NOT NULL', { key: 'identity part; index with destination_country + shipping_method', meaning: 'origin country is mandatory; code system (ISO 3166 or free text) not verified, stored as given', disp: 'MOVED_HERE', rs: 'CONFIRMED', src: SRC.Q1, leg: ['carrier_lead_times.origin_country', 'carrier_service_schedules.origin_country', 'carrier_rate_cards.origin_country'] }),
      c('origin_region', 'text', 'NULL', { key: 'identity part', meaning: 'region/province level (e.g. Guangdong); a different geographic level from city, never equated with a city; whether region is a fallback tier is open', disp: 'MOVED_HERE', rs: 'OPEN', src: SRC.Q1, pend: 'QA-1', leg: ['carrier_lead_times.origin_region', 'carrier_service_schedules.origin_region'] }),
      c('origin_city', 'text', 'NULL', { key: 'identity part (O05)', meaning: 'optional origin place; NULL = country-level service used as fallback; exact value match only, no substring/fuzzy merge; port values are not reclassified', disp: 'MOVED_HERE', rs: 'CONFIRMED', src: SRC.Q1 + ' + ' + SRC.O05, pend: 'QA-1 (place level / port)', leg: ['carrier_service_schedules.origin_city', 'carrier_rate_cards.origin_city'] }),
      c('destination_country', 'text', 'NOT NULL (proposed)', { key: 'identity part; index', meaning: 'destination country of the country/country quote level', disp: 'MOVED_HERE', rs: 'PROPOSED', src: SRC.Q1, leg: ['carrier_lead_times.destination_country', 'carrier_service_schedules.destination_country', 'carrier_rate_cards.destination_country'] }),
      c('destination_region', 'text', 'NULL', { key: 'identity part', meaning: 'destination region', disp: 'MOVED_HERE', leg: ['carrier_lead_times.destination_region', 'carrier_service_schedules.destination_region'] }),
      c('shipping_method', 'text', 'NOT NULL (proposed)', { key: 'identity part; index', meaning: 'method token stored as-is (never translated before matching)', disp: 'MOVED_HERE', rs: 'PROPOSED', src: SRC.CL2, leg: ['carrier_lead_times.shipping_method', 'carrier_service_schedules.shipping_method', 'carrier_rate_cards.shipping_method'] }),
      c('last_mile_delivery', 'text', 'NULL', { key: 'identity part', meaning: 'value type (text or yes/no) open', disp: 'MOVED_HERE', rs: 'OPEN', pend: 'D7', leg: ['carrier_lead_times.last_mile_delivery', 'carrier_service_schedules.last_mile_delivery', 'carrier_rate_cards.last_mile_delivery'] }),
      c('schedule_required', 'boolean', 'NULL', { meaning: 'service needs a weekly slot; NULL = unknown, never read as false', disp: 'MOVED_HERE', rs: 'PROPOSED', src: 'P-C1 (claude-1 proposal)', leg: ['carrier_lead_times.schedule_required'], cert: 'DOC' }),
      c('default_schedule_timezone', 'text', 'NULL', { meaning: 'IANA zone used only when a slot has no schedule_timezone', disp: 'NEW_PROPOSED', cs: 'PENDING_D15', rs: 'OPEN', src: 'D15 (not approved)', pend: 'D15', cert: 'DOC' }),
      c('is_active', 'boolean', 'NOT NULL (if approved)', { meaning: 'service can be chosen for new work', disp: 'NEW_PROPOSED', cs: 'PENDING_D15', rs: 'OPEN', src: 'D15 (not approved)', pend: 'D15' }),
      c('note', 'text', 'NULL', { meaning: 'free note', disp: 'NEW_PROPOSED', cs: 'PENDING_D15', rs: 'OPEN', src: 'D15 (not approved)', pend: 'D15' }),
      c('created_at', 'timestamptz', 'NOT NULL (if approved)', { def: 'now() (if approved)', meaning: 'technical audit time', disp: 'NEW_PROPOSED', cs: 'PENDING_D15', rs: 'OPEN', src: 'D15 (not approved)', pend: 'D15' }),
      c('updated_at', 'timestamptz', 'NOT NULL (if approved)', { def: 'now() (if approved)', meaning: 'technical audit time', disp: 'NEW_PROPOSED', cs: 'PENDING_D15', rs: 'OPEN', src: 'D15 (not approved)', pend: 'D15' }),
    ],
  },
  {
    table: 'carrier_service_lead_times', level: 'UI level 3: Lead times (under a service)', pk: 'lead_time_id',
    fks: ['service_id -> carrier_services.service_id (RESTRICT)'],
    row: 'One lead-time condition of one service for one effective period. Not linked to slots (O04). Different origin cities may differ (Q4).',
    children: [],
    columns: [
      c('lead_time_id', 'text', 'NOT NULL', { key: 'PK', meaning: 'legacy value preserved unchanged', leg: ['carrier_lead_times.lead_time_id'] }),
      c('service_id', 'text', 'NOT NULL', { key: 'FK -> carrier_services (RESTRICT); index', meaning: 'owning service; route facts inherited from it; rows of a split legacy service are held for users, not cloned', rs: 'CONFIRMED', src: SRC.Q4, leg: ['carrier_lead_times.service_id'], cert: 'DOC' }),
      c('lead_time_basis', 'text', 'NULL', { meaning: 'start event (cutoff / departure / other) not defined', rs: 'OPEN', pend: 'D6', leg: ['carrier_lead_times.lead_time_basis'], cert: 'DOC' }),
      c('min_days', 'numeric', 'NULL', { key: 'CHECK >= 0 (proposed)', meaning: 'days, counting both the start day and the end day (Q3); NULL = unknown, 0 = explicit zero; calendar/working days per calendar_type (open)', rs: 'CONFIRMED', src: SRC.Q3, pend: 'D6; calendar semantics open', leg: ['carrier_lead_times.min_days'] }),
      c('max_days', 'numeric', 'NULL', { key: 'CHECK >= 0, >= min_days (proposed)', meaning: 'days, inclusive counting (Q3); NULL = unknown', rs: 'CONFIRMED', src: SRC.Q3, leg: ['carrier_lead_times.max_days'] }),
      c('avg_days', 'numeric', 'NULL', { key: 'CHECK between min/max (proposed)', meaning: 'days, inclusive counting (Q3); NULL = unknown; never computed from min/max', rs: 'CONFIRMED', src: SRC.Q3, leg: ['carrier_lead_times.avg_days'] }),
      c('calendar_type', 'text', 'NULL', { meaning: 'calendar vs working days; value list and holiday source not established', rs: 'OPEN', pend: 'D6 / Q3 remainder', leg: ['carrier_lead_times.calendar_type'] }),
      c('effective_from', 'date', 'NULL', { meaning: 'start of validity; endpoint inclusion not decided', rs: 'OPEN', pend: 'Q3 remainder', leg: ['carrier_lead_times.effective_from'] }),
      c('effective_to', 'date', 'NULL', { meaning: 'end of validity; NULL meaning (open-ended vs unknown) and endpoint inclusion not decided', rs: 'OPEN', pend: 'Q3 remainder', leg: ['carrier_lead_times.effective_to'] }),
      c('is_active', 'boolean', 'NOT NULL (proposed)', { meaning: 'row in use', rs: 'PROPOSED', src: SRC.CL2, leg: ['carrier_lead_times.is_active'] }),
      c('source_type', 'text', 'NULL', { meaning: 'where the lead time came from; values not established', leg: ['carrier_lead_times.source_type'] }),
      c('note', 'text', 'NULL', { meaning: 'free note', leg: ['carrier_lead_times.note'] }),
      c('created_at', 'timestamptz', 'NOT NULL (proposed)', { def: 'now() (proposed, technical)', meaning: 'technical audit time', rs: 'PROPOSED', src: SRC.CL2, leg: ['carrier_lead_times.created_at'] }),
      c('updated_at', 'timestamptz', 'NOT NULL (proposed)', { def: 'now() (proposed, technical)', meaning: 'technical audit time', rs: 'PROPOSED', src: SRC.CL2, leg: ['carrier_lead_times.updated_at'] }),
    ],
  },
  {
    table: 'carrier_service_slots', level: 'UI level 3: Weekly slots (under a service)', pk: 'service_schedule_id',
    fks: ['service_id -> carrier_services.service_id (RESTRICT)'],
    row: 'One fixed weekly cutoff/departure slot of one service (sea usually one; air/truck/rail may have several such as Tue/Thu/Sat). No every-N-hours recurrence. Rates and lead times are NOT per slot (O04).',
    children: [],
    columns: [
      c('service_schedule_id', 'text', 'NOT NULL', { key: 'PK', meaning: 'legacy value preserved unchanged (physical name kept)', leg: ['carrier_service_schedules.service_schedule_id'] }),
      c('service_id', 'text', 'NOT NULL', { key: 'FK -> carrier_services (RESTRICT); index', meaning: 'owning service; route facts inherited from it', rs: 'CONFIRMED', src: SRC.O04, leg: ['carrier_service_schedules.service_id'], cert: 'DOC' }),
      c('schedule_name', 'text', 'NULL', { meaning: 'display label of the slot', leg: ['carrier_service_schedules.schedule_name'] }),
      c('cargo_cutoff_weekday', 'smallint', 'NULL', { meaning: 'fixed weekday of cargo cutoff; numeric encoding (ISO 1-7 vs 0-6) not decided, raw value kept, no CHECK applied', rs: 'OPEN', src: SRC.O03, pend: 'Q3 remainder (weekday encoding)', leg: ['carrier_service_schedules.cargo_cutoff_weekday'], cert: 'DOC' }),
      c('cargo_cutoff_time', 'time', 'NULL', { meaning: 'local cutoff time in the slot time zone', leg: ['carrier_service_schedules.cargo_cutoff_time'], cert: 'DOC' }),
      c('scheduled_departure_weekday', 'smallint', 'NULL', { meaning: 'fixed departure weekday; same encoding question', rs: 'OPEN', src: SRC.O03, pend: 'Q3 remainder (weekday encoding)', leg: ['carrier_service_schedules.scheduled_departure_weekday'], cert: 'DOC' }),
      c('departure_week_offset', 'smallint', 'NULL', { meaning: 'weeks between cutoff and departure; meaning not decided', rs: 'OPEN', pend: 'Q3 remainder', leg: ['carrier_service_schedules.departure_week_offset'], cert: 'DOC' }),
      c('departure_type', 'text', 'NULL', { meaning: 'values not established', leg: ['carrier_service_schedules.departure_type'] }),
      c('schedule_timezone', 'text', 'NULL', { meaning: 'IANA zone of the slot; NULL = unknown (falls back to service default only if D15 approved); DST handling open', rs: 'OPEN', pend: 'Q3 remainder (DST); D15', inh: 'carrier_services.default_schedule_timezone (only if D15 approved)', leg: ['carrier_service_schedules.schedule_timezone'], cert: 'DOC' }),
      c('effective_from', 'date', 'NULL', { meaning: 'start of validity; endpoint inclusion not decided', rs: 'OPEN', pend: 'Q3 remainder', leg: ['carrier_service_schedules.effective_from'] }),
      c('effective_to', 'date', 'NULL', { meaning: 'end of validity; NULL meaning not decided', rs: 'OPEN', pend: 'Q3 remainder', leg: ['carrier_service_schedules.effective_to'] }),
      c('is_active', 'boolean', 'NOT NULL (proposed)', { meaning: 'slot in use', rs: 'PROPOSED', src: SRC.CL2, leg: ['carrier_service_schedules.is_active'] }),
      c('note', 'text', 'NULL', { meaning: 'free note', leg: ['carrier_service_schedules.note'] }),
      c('created_at', 'timestamptz', 'NOT NULL (proposed)', { def: 'now() (proposed, technical)', meaning: 'technical audit time', rs: 'PROPOSED', src: SRC.CL2, leg: ['carrier_service_schedules.created_at'] }),
      c('updated_at', 'timestamptz', 'NOT NULL (proposed)', { def: 'now() (proposed, technical)', meaning: 'technical audit time', rs: 'PROPOSED', src: SRC.CL2, leg: ['carrier_service_schedules.updated_at'] }),
    ],
  },
  {
    table: 'carrier_rate_cards', level: 'UI level 3: Rate cards (under a service)', pk: 'rate_card_id',
    fks: ['service_id -> carrier_services.service_id (RESTRICT)', 'destination_warehouse_id -> warehouse master (candidate; table identity not verified)'],
    row: 'One price of one service under one set of pricing conditions and one effective period. Linked to service_id only, never to a slot or a lead-time version; origin place comes from the service.',
    children: ['shipments.rate_card_id (outside Carrier scope)'],
    columns: [
      c('rate_card_id', 'text', 'NOT NULL', { key: 'PK', meaning: 'legacy value preserved unchanged (shipments may reference it)', leg: ['carrier_rate_cards.rate_card_id'] }),
      c('service_id', 'text', 'NOT NULL', { key: 'FK -> carrier_services (RESTRICT); index', meaning: 'owning service; carrier, origin country/place, destination country, method, last mile are inherited from it', rs: 'CONFIRMED', src: SRC.O04 + ' + ' + SRC.O05, leg: ['carrier_rate_cards.service_id'], cert: 'DOC' }),
      c('destination_city', 'text', 'NULL', { key: 'pricing condition', meaning: 'destination city condition; blank meaning (any vs not filled) open', rs: 'OPEN', pend: 'QA-3 (destination blanks)', leg: ['carrier_rate_cards.destination_city'] }),
      c('destination_postal_code_start', 'text', 'NULL', { key: 'pricing condition', meaning: 'postal range start; TEXT, leading zeros preserved, never cast to number; range comparison rule open', rs: 'OPEN', pend: 'D12; QA-3', leg: ['carrier_rate_cards.destination_postal_code_start'] }),
      c('destination_postal_code_end', 'text', 'NULL', { key: 'pricing condition', meaning: 'postal range end; TEXT; comparison rule open', rs: 'OPEN', pend: 'D12; QA-3', leg: ['carrier_rate_cards.destination_postal_code_end'] }),
      c('destination_warehouse_id', 'text', 'NULL', { key: 'pricing condition; FK candidate', meaning: 'destination warehouse condition; blank meaning open', rs: 'OPEN', pend: 'QA-3', leg: ['carrier_rate_cards.destination_warehouse_id'] }),
      c('charge_type', 'text', 'NULL', { key: 'pricing condition', meaning: 'what is charged (values not established)', leg: ['carrier_rate_cards.charge_type'] }),
      c('charge_unit', 'text', 'NULL', { key: 'pricing condition', meaning: 'unit of unit_rate (kg / cbm / box ...; values not established)', leg: ['carrier_rate_cards.charge_unit'] }),
      c('dim_divisor', 'numeric', 'NULL', { key: 'CHECK > 0 (proposed)', meaning: 'volumetric divisor; NULL = not applicable/unknown', rs: 'PROPOSED', src: SRC.CL2DOC, leg: ['carrier_rate_cards.dim_divisor'], cert: 'DOC' }),
      c('min_box_weight', 'numeric', 'NULL', { key: 'CHECK >= 0 (proposed)', meaning: 'minimum chargeable weight per box, unit in min_box_weight_unit', rs: 'PROPOSED', src: SRC.CL2, leg: ['carrier_rate_cards.min_box_weight'] }),
      c('min_box_weight_unit', 'text', 'NULL', { meaning: 'unit of min_box_weight', leg: ['carrier_rate_cards.min_box_weight_unit'] }),
      c('weight_tier', 'text', 'NULL', { key: 'pricing condition', meaning: 'tier text as quoted; interval interpretation open, not parsed', rs: 'OPEN', pend: 'tier interval rule (with QA-3 data profile)', leg: ['carrier_rate_cards.weight_tier'], cert: 'DOC' }),
      c('weight_tier_unit', 'text', 'NULL', { key: 'pricing condition', meaning: 'unit of weight_tier', leg: ['carrier_rate_cards.weight_tier_unit'] }),
      c('currency', 'text', 'NULL on legacy; USD for new rows', { def: "'USD' for NEW rows only (Owner default); legacy blanks are not auto-filled", key: 'CHECK 3-letter code (proposed)', meaning: 'currency of unit_rate, min_charge, customs_fee and doc_fee (the only currency column in five tables)', rs: 'CONFIRMED', src: SRC.Q2, pend: 'QA-2 (fees in another currency)', leg: ['carrier_rate_cards.currency'] }),
      c('unit_rate', 'numeric', 'NULL', { key: 'CHECK >= 0 (proposed)', meaning: 'price per charge_unit; NULL = unknown, 0 = explicit free', leg: ['carrier_rate_cards.unit_rate'] }),
      c('min_charge', 'numeric', 'NULL', { key: 'CHECK >= 0 (proposed)', meaning: 'minimum charge in currency; NULL = unknown', leg: ['carrier_rate_cards.min_charge'] }),
      c('fuel_surcharge', 'numeric', 'NULL', { meaning: 'PERCENT surcharge (confirmed); storage scale (8 vs 0.08) and base (freight subtotal vs subtotal incl. other fees) open; NULL = unknown, 0 = explicit none; quote engine must not use it until QA-2', rs: 'CONFIRMED', src: SRC.Q2, pend: 'QA-2 (scale, base)', leg: ['carrier_rate_cards.fuel_surcharge'], cert: 'DOC' }),
      c('customs_fee', 'numeric', 'NULL', { meaning: 'amount PER SHIPMENT/TICKET (confirmed) in currency; what one ticket is (shipment / declaration / bill) open; NULL = unknown, 0 = explicit none', rs: 'CONFIRMED', src: SRC.Q2, pend: 'QA-2 (ticket identity)', leg: ['carrier_rate_cards.customs_fee'], cert: 'DOC' }),
      c('doc_fee', 'numeric', 'NULL', { meaning: 'amount PER SHIPMENT/TICKET (confirmed) in currency; ticket identity open; NULL = unknown, 0 = explicit none', rs: 'CONFIRMED', src: SRC.Q2, pend: 'QA-2 (ticket identity)', leg: ['carrier_rate_cards.doc_fee'], cert: 'DOC' }),
      c('transit_type', 'text', 'NULL', { key: 'pricing condition', meaning: 'transit type condition; also appears on route templates (E7, Room B)', leg: ['carrier_rate_cards.transit_type'] }),
      c('battery_type', 'text', 'NULL', { key: 'pricing condition', meaning: 'battery category condition', leg: ['carrier_rate_cards.battery_type'] }),
      c('customs_type', 'text', 'NULL', { key: 'pricing condition', meaning: 'customs category condition (E7)', leg: ['carrier_rate_cards.customs_type'] }),
      c('import_duty_treatment', 'text', 'NULL', { key: 'pricing condition', meaning: 'duty treatment condition (e.g. who pays); not a tax rate', leg: ['carrier_rate_cards.import_duty_treatment'] }),
      c('effective_from', 'date', 'NULL', { meaning: 'start of validity; endpoint inclusion not decided; overlaps are reported, never auto-resolved', rs: 'OPEN', pend: 'Q3 remainder; D13', leg: ['carrier_rate_cards.effective_from'] }),
      c('effective_to', 'date', 'NULL', { meaning: 'end of validity; NULL meaning not decided', rs: 'OPEN', pend: 'Q3 remainder', leg: ['carrier_rate_cards.effective_to'] }),
      c('status', 'text', 'NULL', { meaning: 'value list not established (E1)', rs: 'OPEN', pend: 'E1', leg: ['carrier_rate_cards.status'] }),
      c('note', 'text', 'NULL', { meaning: 'free note', leg: ['carrier_rate_cards.note'] }),
      c('source_file_name', 'text', 'NULL', { meaning: 'quote file name the row came from', leg: ['carrier_rate_cards.source_file_name'] }),
      c('import_batch_id', 'text', 'NULL', { meaning: 'import batch reference', leg: ['carrier_rate_cards.import_batch_id'] }),
      c('created_at', 'timestamptz', 'NOT NULL (proposed)', { def: 'now() (proposed, technical)', meaning: 'technical audit time', rs: 'PROPOSED', src: SRC.CL2, leg: ['carrier_rate_cards.created_at'] }),
      c('updated_at', 'timestamptz', 'NOT NULL (proposed)', { def: 'now() (proposed, technical)', meaning: 'technical audit time', rs: 'PROPOSED', src: SRC.CL2, leg: ['carrier_rate_cards.updated_at'] }),
      c('pricing_rule', 'text', 'NULL', { key: 'pricing condition', meaning: 'pricing rule text as quoted; not parsed; precedence open', rs: 'OPEN', pend: 'D13', leg: ['carrier_rate_cards.pricing_rule'], cert: 'DOC' }),
    ],
  },
];

// Legacy columns (historical headers from the pinned input LEGACY-DISPOSITION.csv, OWNER_CARRIER rows).
// Order = legacy header order. Destination for every one of the 104 columns.
const LEGACY_HEADERS = {
  carriers: ['carrier_id', 'carrier_code', 'company_name', 'carrier_name', 'carrier_type', 'contact_name', 'contact_email', 'contact_phone', 'address_line_1', 'address_line_2', 'city', 'state', 'country', 'postal_code', 'website', 'tax_id', 'is_active', 'created_at', 'updated_at'],
  carrier_lead_times: ['lead_time_id', 'carrier_id', 'origin_country', 'origin_region', 'destination_country', 'destination_region', 'shipping_method', 'last_mile_delivery', 'lead_time_basis', 'min_days', 'max_days', 'avg_days', 'calendar_type', 'schedule_required', 'effective_from', 'effective_to', 'is_active', 'source_type', 'note', 'created_at', 'updated_at', 'service_id'],
  carrier_service_schedules: ['service_schedule_id', 'carrier_id', 'origin_country', 'origin_region', 'origin_city', 'destination_country', 'destination_region', 'shipping_method', 'last_mile_delivery', 'schedule_name', 'cargo_cutoff_weekday', 'cargo_cutoff_time', 'scheduled_departure_weekday', 'departure_week_offset', 'departure_type', 'schedule_timezone', 'effective_from', 'effective_to', 'is_active', 'note', 'created_at', 'updated_at', 'service_id'],
  carrier_rate_cards: ['rate_card_id', 'carrier_id', 'origin_country', 'origin_city', 'destination_country', 'destination_city', 'destination_postal_code_start', 'destination_postal_code_end', 'destination_warehouse_id', 'shipping_method', 'last_mile_delivery', 'shipping_method_label', 'charge_type', 'charge_unit', 'dim_divisor', 'min_box_weight', 'min_box_weight_unit', 'weight_tier', 'weight_tier_unit', 'currency', 'unit_rate', 'min_charge', 'fuel_surcharge', 'customs_fee', 'doc_fee', 'transit_type', 'battery_type', 'customs_type', 'customs_type_label', 'import_duty_treatment', 'effective_from', 'effective_to', 'status', 'note', 'source_file_name', 'import_batch_id', 'created_at', 'updated_at', 'service_id', 'pricing_rule'],
};
const LEGACY_TARGET_TABLE = { carriers: 'carriers', carrier_lead_times: 'carrier_service_lead_times', carrier_service_schedules: 'carrier_service_slots', carrier_rate_cards: 'carrier_rate_cards' };

// Columns that leave a legacy table for something other than "same name in the mapped target".
const LEGACY_SPECIAL = {
  'carrier_rate_cards.shipping_method_label': { action: 'DERIVE_DISPLAY', target: 'display dictionary for shipping_method (location to be decided by engineering; not a new Carrier table)', rule: 'P-C2', note: 'retire only after the dictionary reproduces every legacy label; until then the legacy column stays in the legacy table' },
  'carrier_rate_cards.customs_type_label': { action: 'DERIVE_DISPLAY', target: 'display dictionary for customs_type (same condition)', rule: 'P-C2', note: 'same as shipping_method_label' },
};

function targetColumnFor(legacyRef, preferTable) {
  const ordered = TABLES.filter(t => t.table === preferTable).concat(TABLES.filter(t => t.table !== preferTable));
  for (const t of ordered) for (const col of t.columns) if (col.legacy_sources.includes(legacyRef)) return { table: t.table, column: col.column, col };
  return null;
}

function legacyMap() {
  const rows = [];
  for (const [lt, cols] of Object.entries(LEGACY_HEADERS)) {
    cols.forEach((name, i) => {
      const ref = lt + '.' + name;
      const sp = LEGACY_SPECIAL[ref];
      const hit = targetColumnFor(ref, LEGACY_TARGET_TABLE[lt]);
      let action, target, idNote = '', rule, note = '';
      if (sp) { action = sp.action; target = sp.target; rule = sp.rule; note = sp.note; }
      else if (!hit) { action = 'UNMAPPED'; target = ''; rule = ''; }
      else if (name === 'service_id' && hit.table === LEGACY_TARGET_TABLE[lt]) {
        action = 'KEY_TO_SERVICE'; target = hit.table + '.service_id (FK) + carrier_services.service_id (PK source)';
        rule = 'O05 + Q4'; note = 'child row keeps its own PK; only service_id changes when the legacy service is split';
      } else if (hit.table === LEGACY_TARGET_TABLE[lt]) {
        action = 'KEEP_SAME_NAME';
        target = hit.table + '.' + hit.column; rule = hit.col.decision_source;
      } else {
        action = 'MOVE_TO_SERVICE_INHERIT'; target = hit.table + '.' + hit.column;
        rule = name === 'origin_city' ? 'O05 + Q1' : (name === 'schedule_required' ? 'P-C1' : 'O02');
        note = name === 'origin_city' && lt === 'carrier_rate_cards'
          ? 'blank origin_city = country-level quote (Q1); a value must equal the owning service city, otherwise the row is held for review'
          : 'moved only when every child row of the service agrees; a disagreement is held as a conflict, nothing is overwritten';
      }
      if (/^(carrier_id|lead_time_id|service_schedule_id|rate_card_id)$/.test(name) && action === 'KEEP_SAME_NAME') idNote = 'LEGACY_ID_PRESERVED';
      if (name === 'service_id') idNote = 'PRESERVED_OR_1_TO_N (split only when the legacy service has more than one origin-city group)';
      rows.push({ legacy_table: lt, seq: i + 1, legacy_column: name, action, target, id_handling: idNote, rule, note });
    });
  }
  return rows;
}

module.exports = { TABLES, LEGACY_HEADERS, LEGACY_TARGET_TABLE, LEGACY_SPECIAL, legacyMap, SRC, ROUTE_INH };
