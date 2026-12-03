'use strict';
// Offline audit only. The input is a controlled Sheets export; no Google writes or dispatch.
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const RA = require('../assets/js/core/supply-planning-route-authority.js');
const inputFile = process.argv[2], outputFile = process.argv[3], migrationFile = process.argv[4];
if (!inputFile || !outputFile) throw Error('Usage: node tools/audit-carrier-logistics.cjs input.json output.json [winit-migration.json]');
const data = JSON.parse(fs.readFileSync(inputFile, 'utf8'));
const c = vm.createContext({ console, Utilities: { formatDate: d => d.toISOString().slice(0, 10) } });
for (const name of ['17_carrier_handlers.gs', '22_shipment_dispatch_handlers.gs', '31_shipment_receipt_route_handlers.gs']) {
  vm.runInContext(fs.readFileSync(path.join(root, 'assets/specs/active/apps-script', name), 'utf8'), c, { filename: name });
}
const S = x => String(x ?? '').trim();
const active = r => !/^(false|inactive|disabled|0|no)$/i.test(S(r.is_active));
const day = n => typeof n === 'number' ? new Date((n - 25569) * 86400000).toISOString().slice(0, 10) : n;
const simulation = JSON.parse(JSON.stringify(data));
if (migrationFile) {
  const migration = JSON.parse(fs.readFileSync(migrationFile, 'utf8'));
  for (const [table, updates] of Object.entries(migration.records)) {
    const pk = { carrier_rate_cards: 'rate_card_id', carrier_lead_times: 'lead_time_id', carrier_service_schedules: 'service_schedule_id', shipment_route_templates: 'route_template_id' }[table];
    for (const u of updates) {
      const matches = simulation[table].filter(r => r[pk] === u.id);
      if (matches.length !== 1) throw Error('MIGRATION_ID_NOT_UNIQUE: ' + u.id);
      matches[0].service_id = u.service_id;
      if (u.pricing_rule) matches[0].pricing_rule = u.pricing_rule;
    }
  }
}
// Activation is simulated per row, never applied to Sheets. This tests inactive candidates too.
simulation.shipment_route_templates.forEach(r => { r.is_active = true; });
const matrices = Object.fromEntries(Object.entries(simulation).map(([name, rows]) => {
  const headers = [...new Set(rows.flatMap(Object.keys))];
  return [name, [headers, ...rows.map(r => headers.map(k => /^effective_(from|to)$/.test(k) ? day(r[k]) : r[k] ?? ''))]];
}));
const book = { getSheetByName(name) {
  if (!matrices[name]) return null;
  return { getDataRange: () => ({ getValues: () => matrices[name] }) };
} };
function duplicates(rows, key) {
  const count = {}; rows.forEach(r => { const k = S(r[key]); if (k) count[k] = (count[k] || 0) + 1; });
  return Object.keys(count).filter(k => count[k] > 1);
}
const masters = data.carriers, warehouses = data.warehouses.filter(active);
const routeCache = new Map();
const cardResults = simulation.carrier_rate_cards.map(card => {
  const issues = [], id = card.rate_card_id;
  if (masters.filter(r => r.carrier_id === card.carrier_id).length !== 1) issues.push('CARRIER_ID_NOT_UNIQUE');
  const code = S(card.destination_warehouse_code);
  const destinations = warehouses.filter(w => S(w.country) === S(card.destination_country)
    && (code ? S(w.warehouse_code) === code : /^(3pl|fba|wfs)$/i.test(S(w.warehouse_type))));
  if (code && !destinations.length) issues.push('DESTINATION_CODE_UNKNOWN');
  const sources = warehouses.filter(w => S(w.country) === S(card.origin_country));
  const routeCounts = {}, routeExamples = {};
  for (const dest of destinations) {
    const legalSources = sources; // Resolver authority is origin country / explicit warehouse, not company-name equality.
    if (!legalSources.length) continue;
    // Warehouses with the same resolver-visible identity are equivalent for this matching audit.
    const scopeSeen = new Set();
    const scopedSources = legalSources.filter(source => {
      const explicit = simulation.shipment_route_templates.some(t => t.origin_warehouse_id === source.warehouse_id);
      const key = explicit ? source.warehouse_id : [source.country, source.company].join('|');
      if (scopeSeen.has(key)) return false; scopeSeen.add(key); return true;
    });
    for (const source of scopedSources) {
      const ship = { source_warehouse_id: source.warehouse_id, destination_warehouse_id: dest.warehouse_id,
        country: card.destination_country, carrier_id: card.carrier_id, shipping_method: card.shipping_method,
        last_mile_delivery: card.last_mile_delivery, shipments_customs_type: card.customs_type, rate_card_id: id, etd: '2026-12-03' };
      const cacheKey = JSON.stringify([source.warehouse_id, dest.warehouse_id, card.carrier_id, card.service_id || '', card.shipping_method, card.last_mile_delivery, card.customs_type]);
      let r = routeCache.get(cacheKey);
      if (!r) {
        try { r = c.csdResolveTemplate_(book, k => ship[k] ?? '', ''); } catch (e) { r = { code: 'ROUTE_AUDIT_EXCEPTION' }; }
        routeCache.set(cacheKey, r);
      }
      const key = r.ok ? 'MATCHED' : r.code || 'UNKNOWN'; routeCounts[key] = (routeCounts[key] || 0) + 1;
      if (!routeExamples[key]) routeExamples[key] = { source: source.warehouse_id, destination: dest.warehouse_id, template: r.templateId || '' };
    }
  }
  if (!Object.keys(routeCounts).length) issues.push('NO_PHYSICAL_LANE_TO_VERIFY');
  const leads = data.carrier_lead_times.filter(r => r.carrier_id === card.carrier_id).map(r => ({ ...r, is_active: true }));
  if (migrationFile) for (const r of leads) {
    const mapped = simulation.carrier_lead_times.find(x => x.lead_time_id === r.lead_time_id);
    r.service_id = mapped.service_id;
  }
  const lead = RA.leadDays({ carrierId: card.carrier_id, serviceId: card.service_id, originCountry: card.origin_country,
    destinationCountry: card.destination_country, lastMile: card.last_mile_delivery }, leads, card.shipping_method);
  if (lead.days === null) issues.push(lead.source || 'LEAD_TIME_UNKNOWN');
  const freight = c.shippingFreight_(card, { grossWeightKg: 200, cbm: 1, cartons: 10 });
  if (freight.freight === '' && freight.unknown !== 'RATE_TIER_NOT_APPLICABLE') issues.push(freight.unknown || 'FREIGHT_UNKNOWN');
  return { id, carrier_id: card.carrier_id, stored_status: card.status, service_id: card.service_id || '', issues,
    route_counts: routeCounts, route_examples: routeExamples, lead, sample_freight: freight.freight, sample_reason: freight.unknown || '', sample_currency: card.currency };
});
const templateResults = simulation.shipment_route_templates.map(t => {
  const nodes = data.shipment_route_template_nodes.filter(n => n.route_template_id === t.route_template_id);
  const issues = [];
  if (!nodes.length) issues.push('NO_NODES');
  if (duplicates(nodes, 'route_template_node_id').length) issues.push('DUPLICATE_NODE_ID');
  if (duplicates(nodes, 'node_sequence').length) issues.push('DUPLICATE_SEQUENCE');
  for (const n of nodes) if (S(n.logistics_location_id) && data.logistics_locations.filter(l => l.logistics_location_id === n.logistics_location_id).length !== 1) issues.push('LOCATION_ID_NOT_UNIQUE');
  return { id: t.route_template_id, carrier_id: t.carrier_id, issues: [...new Set(issues)], node_count: nodes.length };
});
const scheduleResults = data.carrier_service_schedules.map(r => ({ id: r.service_schedule_id,
  missing: ['cargo_cutoff_weekday', 'scheduled_departure_weekday', 'schedule_timezone'].filter(k => S(r[k]) === '') })).filter(r => r.missing.length);
const summary = [...new Set(masters.map(r => r.carrier_id).concat(cardResults.map(r => r.carrier_id)))].map(id => {
  const cards = cardResults.filter(r => r.carrier_id === id), templates = templateResults.filter(r => r.carrier_id === id);
  return { carrier_id: id, cards: cards.length, active_cards: cards.filter(r => r.stored_status === 'active').length,
    cards_with_route_match: cards.filter(r => r.route_counts.MATCHED).length,
    cards_with_any_issue: cards.filter(r => r.issues.length || Object.keys(r.route_counts).some(k => k !== 'MATCHED')).length,
    templates: templates.length, templates_with_node_issue: templates.filter(r => r.issues.length).length };
});
const report = { mode: 'OFFLINE_ACTIVATION_SIMULATION_NOT_NATIVE', counts: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v.length])),
  duplicate_rate_ids: duplicates(data.carrier_rate_cards, 'rate_card_id'), summary, cards: cardResults, templates: templateResults,
  incomplete_schedules: scheduleResults, business_writes: 0,
  limits: ['sample freight only, not every tier or surcharge', 'route matching does not prove binding, documents, booking or dispatch', 'all activation flags are simulation-only', 'unverified pricing-rule source conditions remain open'] };
fs.writeFileSync(outputFile, JSON.stringify(report, null, 2));
const csv = value => '"' + String(value ?? '').replace(/"/g, '""') + '"';
fs.writeFileSync(outputFile.replace(/\.json$/, '') + '.csv', '\uFEFF' + [
  ['rate_card_id', 'carrier_id', 'stored_status', 'service_id', 'issues', 'route_results', 'lead_days', 'sample_reason'],
  ...cardResults.map(r => [r.id, r.carrier_id, r.stored_status, r.service_id, r.issues.join('; '), JSON.stringify(r.route_counts), r.lead.days, r.sample_reason])
].map(row => row.map(csv).join(',')).join('\r\n'));
console.log(JSON.stringify({ counts: report.counts, summary, incomplete_schedules: scheduleResults.length, business_writes: 0 }, null, 2));
