'use strict';
// Synthetic reference model of the B1 contract. Not product code.
const isBlank = v => v === null || v === undefined || v === '';
const CONFIRMED_EDITORS = new Set(['ADMIN', 'COO']);                        // Q11
function canEditRoute({ role, confirmed }) {
  if (confirmed === true) return CONFIRMED_EDITORS.has(role) ? 'ALLOW' : 'DENY';
  if (confirmed === false) return 'UNDECIDED';                              // Q11 only covers confirmed routes
  return 'DENY';                                                            // unknown state is not treated as unconfirmed
}
function editRoute({ role, confirmed, nodes, events, next }) {
  const permission = canEditRoute({ role, confirmed });
  if (permission !== 'ALLOW') return { result: permission, nodes, events };
  const kept = new Set(next.map(n => n.shipment_route_id));
  const orphan = events.filter(e => e.shipment_route_id && !kept.has(e.shipment_route_id));
  if (orphan.length) return { result: 'NEEDS_DECISION', reason: 'NODE_HAS_EVENTS', nodes, events };
  return { result: 'APPLIED', nodes: next, events };                       // events are never touched
}
function locateNode(node, locations) {
  if (node.is_destination_placeholder === true) return { state: 'PLACEHOLDER' };
  if (isBlank(node.logistics_location_id)) {
    const hint = locations.filter(l => !isBlank(node.node_code) && l.location_code === node.node_code).map(l => l.logistics_location_id);
    return { state: 'UNMAPPED', hintOnly: hint };                           // equal codes are a hint, never a mapping
  }
  const hit = locations.filter(l => l.logistics_location_id === node.logistics_location_id);
  return hit.length === 1 ? { state: 'MAPPED', location: hit[0] } : { state: 'BROKEN_REFERENCE' };
}
const INHERIT = ['origin_country', 'destination_country', 'destination_region', 'carrier_id', 'last_mile_delivery'];
function gateR1(template, services) {
  if (isBlank(template.service_id)) return { pass: false, reason: 'NO_SERVICE' };
  const s = services.find(x => x.service_id === template.service_id);
  if (!s) return { pass: false, reason: 'SERVICE_NOT_FOUND' };
  const diff = INHERIT.filter(c => (isBlank(template[c]) ? null : template[c]) !== (isBlank(s[c]) ? null : s[c]));
  return diff.length ? { pass: false, reason: 'CONFLICT', diff } : { pass: true };
}
const PLACE = ['country', 'region', 'city', 'latitude', 'longitude'];
function gateR2(node, locations) {
  const at = locateNode(node, locations);
  if (at.state === 'PLACEHOLDER') { const only = PLACE.filter(c => !isBlank(node[c])); return only.length ? { pass: false, reason: 'PLACEHOLDER_HAS_VALUES', only } : { pass: true }; }
  if (at.state !== 'MAPPED') return { pass: false, reason: at.state };
  const diff = PLACE.filter(c => !isBlank(node[c]) && node[c] !== at.location[c]);
  return diff.length ? { pass: false, reason: 'CONFLICT', diff } : { pass: true };
}
function appendEvent(events, e) {
  if (isBlank(e.source_event_id)) return { result: 'APPENDED_NO_DEDUPE_KEY', events: [...events, e] };
  const same = events.find(x => x.source === e.source && x.source_event_id === e.source_event_id);
  if (!same) return { result: 'APPENDED', events: [...events, e] };
  const eq = ['event_time', 'event_type', 'raw_status', 'shipment_id'].every(k => same[k] === e[k]);
  return { result: eq ? 'DUPLICATE' : 'REVIEW_NEEDED', events };
}
function currentPosition(events) {
  const replaced = new Set(events.map(e => e.supersedes_event_id).filter(v => !isBlank(v)));
  const live = events.filter(e => !replaced.has(e.shipment_event_id)), timed = live.filter(e => !isBlank(e.event_time));
  if (!timed.length) return { state: 'UNKNOWN', untimed: live.length };
  const max = Math.max(...timed.map(e => Date.parse(e.event_time)));
  const top = timed.filter(e => Date.parse(e.event_time) === max);
  return top.length > 1 ? { state: 'AMBIGUOUS', ids: top.map(e => e.shipment_event_id) } : { state: 'KNOWN', id: top[0].shipment_event_id, untimed: live.length - timed.length };
}
function deriveActual({ stored, events, arrivalTypes }) {
  if (!arrivalTypes) return { state: 'UNKNOWN_EVENT_TYPE_MEANING', value: stored };
  const replaced = new Set(events.map(e => e.supersedes_event_id).filter(Boolean));
  const dates = [...new Set(events.filter(e => !replaced.has(e.shipment_event_id) && arrivalTypes.includes(e.event_type)).map(e => e.event_time.slice(0, 10)))];
  if (!dates.length) return { state: isBlank(stored) ? 'NO_FACT' : 'STORED_ONLY', value: stored };
  if (dates.length > 1) return { state: 'AMBIGUOUS', value: stored };
  return isBlank(stored) || stored === dates[0] ? { state: 'MATCH', value: dates[0] } : { state: 'CONFLICT', value: stored, event: dates[0] };
}
module.exports = { canEditRoute, editRoute, locateNode, gateR1, gateR2, appendEvent, currentPosition, deriveActual };
