/* C0-SKU-INTERACTIONS-1 — SKU Add / Edit form model (no DOM), minimal-change payload builder and account-scoped Add drafts. CANDIDATE.
 *
 * Form (IA01 / IA02 / IA06 / IA08 / IA12, Owner D02 / D03 / D04 / D07):
 *  - fields are GENERAL only. Price / currency keys do not exist in the model, cannot be set, are stripped from drafts and refused
 *    by the server anyway (IA01, AC09). There is no Brand field (C group).
 *  - Edit sends ONLY what the user changed, plus expected_updated_at (DE05). Opening and cancelling sends nothing. A name-only edit
 *    of a raw EOL SKU sends no lifecycle; a legacy lb / in / g group or a legacy tag text is not rewritten unless that group is edited.
 *  - measures: one group = dimensions (+ shared unit) or one weight (+ unit); input kg / cm only; the second item size shares
 *    item_dimension_unit (D03): if the stored shared unit is not cm and the other item set has values, editing one set sends both.
 *  - R1 (MI1-01) stored-value protection: every key remembers whether its STORED value + STORED unit converts EXACTLY to the
 *    4-decimal kg / cm input (canonicalPrefill). A group that is sent (edited, or co-sent because of the shared item unit) may not
 *    carry a key the user did not type whose stored value is inexact (0.0001 in = 0.000254 cm), below 0.0001, invalid or of an
 *    unknown unit: the measure change is REFUSED with a named code (STORED_VALUE_NOT_EXACT_IN_CANONICAL / ..._INVALID_... /
 *    STORED_UNIT_UNKNOWN_NOT_CONVERTIBLE, plus SHARED_ITEM_UNIT_OTHER_SET_NOT_CONVERTIBLE on a co-sent set). Nothing is rounded,
 *    cleared or re-interpreted silently; a name-only edit (no measure group) is unaffected and keeps every stored value + unit.
 *    A key counts as typed once setMeasure() was called for it (the UI calls it from the input's change event).
 *  - lifecycle: the four canonical choices; Running is offered only when the SKU already is Running (create-as-Running and
 *    non-Running -> Running need the inventory baseline the Dev tables do not have: the server refuses, the form says so first).
 *  - magnet: '' (keep) / true / false; an unrecognised stored text is shown raw and kept unless the user picks a value.
 *  - tags: arrays; a tag with '+' or a duplicate (case-insensitive) is refused before sending; a legacy text stays one chip.
 * Drafts (IA13, DA15-DA18): only for Add; key = prefix + account id + 'new'; schema version + input units recorded; sensitive keys
 * never stored; corrupt / other-schema drafts are reported, not silently dropped; storage refusal says "not saved"; Clear Draft
 * removes only this account's Add draft (never other keys, never storage.clear()).
 */
(function (root) {
  'use strict';
  var U = (typeof module === 'object' && module.exports && typeof require === 'function') ? require('./km-sku-units.js') : root.KMSkuUnits;
  var TEXT = ['product_name', 'product_name_cn', 'category', 'product_manager', 'gs1_code', 'image_url', 'units_per_carton'];
  var ENUMS = { gs1_type: ['UPC', 'EAN', 'GTIN'], battery_type: ['no_battery', 'alkaline_battery', 'lithium_battery'] };
  var LIFECYCLES = ['Upcoming SKU', 'Running in the Market', 'Phasing Out', 'Closure'];
  var SIZE = { item_size: ['item', 'item_dimension_unit'], item_size_2: ['item2', 'item_dimension_unit'], package_size: ['package', 'package_dimension_unit'], carton_size: ['carton', 'carton_dimension_unit'] };
  var WEIGHT = { item_weight: 'itemWeight', package_weight: 'packageWeight', carton_weight: 'cartonWeight' };
  var SENSITIVE = /(^|_)(price|msrp|currency|fx|referral|fee|cost)|^msrp$|price|currency/i;
  var DRAFT_SCHEMA = 1, DRAFT_PREFIX = 'km.sku.draft.v1:';
  var DTO_TEXT = { product_name: 'productName', product_name_cn: 'productNameCn', category: 'category', product_manager: 'productManager', image_url: null, units_per_carton: 'unitsPerCarton', gs1_code: null };

  function lifecycleGroupOf(item) { return item && item.lifecycleView ? item.lifecycleView.group : null; }
  function groupState(kind, vals, unit) {
    var keys = kind === 'dim' ? ['length', 'width', 'height'] : ['value'], out = {}, state = 'OK', exact = true, info = {};
    keys.forEach(function (k) {
      var raw = vals ? vals[k] : null, p = U.canonicalPrefill(kind, raw, unit);
      out[k] = p.text; if (p.state === 'UNKNOWN_UNIT') state = 'UNKNOWN_UNIT'; else if (p.state === 'BELOW_RESOLUTION' && state === 'OK') state = 'BELOW_RESOLUTION'; else if (p.state === 'INVALID' && state === 'OK') state = 'INVALID';
      if (!p.exact && p.state === 'OK') exact = false;
      info[k] = { state: p.state, exact: p.state === 'EMPTY' || (p.state === 'OK' && p.exact), present: p.state !== 'EMPTY' };
    });
    var storedUnit = typeof unit === 'string' && unit.trim() !== '' ? unit.trim() : null;
    return { values: out, original: Object.assign({}, out), keys: info, touched: {}, storedUnit: storedUnit, state: state, exact: exact, dirty: false, ack: false,
      legacy: storedUnit !== null && storedUnit.toLowerCase() !== (kind === 'dim' ? 'cm' : 'kg') };
  }

  /** item = DTO from the read API (null for Add) */
  function createForm(item) {
    var f = { mode: item ? 'edit' : 'create', skuId: item ? item.skuId : null, expectedUpdatedAt: item ? item.updatedAt : null, fields: {}, original: {}, dirty: {}, measures: {}, tags: {}, series: { mode: 'keep' },
      lifecycle: { original: item ? item.lifecycle : null, group: lifecycleGroupOf(item), canonical: item && item.lifecycleView ? item.lifecycleView.canonical : null, value: '' }, magnet: { raw: item && item.magnet ? item.magnet.raw : null, recognized: item && item.magnet ? item.magnet.recognized : true, original: item && item.magnet ? item.magnet.value : null, value: '' } };
    TEXT.forEach(function (k) {
      var v = null;
      if (item) v = k === 'image_url' ? (item.image ? item.image.ref : null) : k === 'gs1_code' ? (item.gs1 ? item.gs1.code : null) : item[DTO_TEXT[k]];
      f.fields[k] = v == null ? '' : String(v); f.original[k] = f.fields[k];
    });
    f.fields.gs1_type = item && item.gs1 && item.gs1.type ? item.gs1.type : ''; f.original.gs1_type = f.fields.gs1_type;
    f.fields.battery_type = item && item.batteryType ? item.batteryType : ''; f.original.battery_type = f.fields.battery_type;
    if (!item) { f.fields.sku = ''; f.fields.inventory_condition = ''; }
    Object.keys(SIZE).forEach(function (g) { var d = item ? item[SIZE[g][0]] : null; f.measures[g] = groupState('dim', d, d ? d.unit : null); });
    Object.keys(WEIGHT).forEach(function (g) { var w = item ? item[WEIGHT[g]] : null; f.measures[g] = groupState('weight', w, w ? w.unit : null); });
    ['material', 'product_use'].forEach(function (k) {
      var t = item ? item[k === 'material' ? 'materialTags' : 'productUseTags'] : null;
      f.tags[k] = { list: t ? t.tags.slice() : [], legacy: !!(t && t.legacy), original: t ? t.tags.slice() : [], dirty: false };
    });
    f.seriesOriginal = item && item.series ? { seriesId: item.series.seriesId, name: item.series.name } : null;
    f.meta = { createdAt: item && item.createdAt ? String(item.createdAt) : null, updatedAt: item && item.updatedAt ? String(item.updatedAt) : null };   // Logs tab: server timestamps only
    return f;
  }
  function setField(f, k, v) {
    if (k === 'sku' || k === 'inventory_condition') { if (f.mode === 'create') f.fields[k] = String(v == null ? '' : v); return f; }
    if (TEXT.indexOf(k) >= 0 || ENUMS[k]) { f.fields[k] = String(v == null ? '' : v); f.dirty[k] = f.fields[k] !== f.original[k]; }
    return f;
  }
  function setLifecycle(f, v) { f.lifecycle.value = LIFECYCLES.indexOf(v) >= 0 ? v : ''; return f; }
  function setMagnet(f, v) { f.magnet.value = v === 'true' || v === 'false' ? v : ''; return f; }
  function setMeasure(f, group, key, text) { var m = f.measures[group]; if (!m || !(key in m.values)) return f; m.values[key] = String(text == null ? '' : text); m.touched[key] = true; m.dirty = Object.keys(m.values).some(function (k) { return m.values[k] !== m.original[k]; }); return f; }
  function ackUnknown(f, group, on) { var m = f.measures[group]; if (m) m.ack = !!on; return f; }
  function setTags(f, k, list) { var t = f.tags[k]; if (!t) return f; t.list = (list || []).map(function (x) { return String(x).trim(); }).filter(function (x) { return x !== ''; }); t.dirty = JSON.stringify(t.list) !== JSON.stringify(t.original); t.legacy = t.legacy && !t.dirty; return f; }
  function setSeries(f, s) { f.series = s && (s.mode === 'existing' || s.mode === 'new' || s.mode === 'none' || s.mode === 'keep') ? s : { mode: 'keep' }; return f; }

  /** client checks mirror the server; problems are { field, code } like the server's */
  function buildPayload(f) {
    var body = {}, problems = [], acks = [];
    if (f.mode === 'create') {
      var sku = (f.fields.sku || '').trim(); if (sku === '' || sku.length > 64) problems.push({ field: 'sku', code: 'SKU_CODE_INVALID' }); else body.sku = sku;
      if (f.fields.inventory_condition !== 'NEW' && f.fields.inventory_condition !== 'LIKE_NEW') problems.push({ field: 'inventory_condition', code: 'CONDITION_REQUIRED' }); else body.inventory_condition = f.fields.inventory_condition;
    }
    TEXT.concat(Object.keys(ENUMS)).forEach(function (k) {
      var send = f.mode === 'create' ? f.fields[k] !== '' : f.dirty[k];
      if (!send) return;
      var v = f.fields[k].trim();
      if (k === 'units_per_carton' && v !== '' && !/^[1-9][0-9]{0,8}$/.test(v)) { problems.push({ field: k, code: 'UNITS_PER_CARTON_INVALID' }); return; }
      if (ENUMS[k] && v !== '' && ENUMS[k].indexOf(v) < 0) { problems.push({ field: k, code: 'ENUM_INVALID' }); return; }
      body[k] = v === '' ? null : v;
    });
    if (f.lifecycle.value !== '') {
      var toRunning = f.lifecycle.value === 'Running in the Market';
      if (toRunning && (f.mode === 'create' || f.lifecycle.group !== 'RUNNING')) problems.push({ field: 'lifecycle', code: 'RUNNING_BASELINE_NOT_AVAILABLE' });
      // choosing the canonical name of the group the SKU is already in is NOT a change (raw 'Active' / 'EOL' are kept, never rewritten)
      else if (f.mode === 'create' || (f.lifecycle.value !== f.lifecycle.original && f.lifecycle.value !== f.lifecycle.canonical)) body.lifecycle = f.lifecycle.value;
    }
    if (f.magnet.value !== '') { var mb = f.magnet.value === 'true'; if (f.mode === 'create' || mb !== f.magnet.original || !f.magnet.recognized) body.magnet = mb; }
    ['material', 'product_use'].forEach(function (k) {
      var t = f.tags[k]; if (f.mode === 'edit' ? !t.dirty : !t.list.length) return;
      var seen = {}, bad = null;
      t.list.forEach(function (x) { if (x.indexOf('+') >= 0) bad = bad || 'TAG_CONTAINS_SEPARATOR'; else if (seen[x.toLowerCase()]) bad = bad || 'TAG_DUPLICATE'; else if (x.length > 80) bad = bad || 'TAG_INVALID'; seen[x.toLowerCase()] = 1; });
      if (bad) problems.push({ field: k, code: bad }); else body[k] = t.list;
    });
    if (f.series.mode === 'existing') body.series = { series_id: f.series.seriesId };
    else if (f.series.mode === 'new') { var n = (f.series.name || '').trim(); if (!n) problems.push({ field: 'series', code: 'SERIES_NAME_INVALID' }); else body.series = { new_series_name: n }; }
    else if (f.series.mode === 'none' && (f.mode === 'edit' && f.seriesOriginal && f.seriesOriginal.seriesId !== null)) body.series = null;
    var measures = {}, cosent = {}, dirtyGroups = Object.keys(f.measures).filter(function (g) { return f.measures[g].dirty; });
    // D03: the shared item unit — a legacy non-cm shared unit with STORED values in the other set: send both sets (R1: "stored values"
    // is decided from the stored keys, not from the prefill text, so a below-resolution / invalid / unknown-unit value is never missed)
    if ((dirtyGroups.indexOf('item_size') >= 0) !== (dirtyGroups.indexOf('item_size_2') >= 0)) {
      var other = dirtyGroups.indexOf('item_size') >= 0 ? 'item_size_2' : 'item_size', om = f.measures[other];
      var hasStored = Object.keys(om.keys).some(function (k) { return om.keys[k].present; });
      // R2 (MI2-01): only a stored 'cm' may be shared silently; a null / '' / whitespace unit (storedUnit === null) is NOT "fine" —
      // decided from "stored values exist / the stored unit is known", never from truthiness. The co-sent unknown set then needs the
      // acknowledgement + every stored value re-entered, or the change is refused naming that set.
      var unitIsCm = om.storedUnit !== null && om.storedUnit.toLowerCase() === 'cm';
      if (hasStored && !unitIsCm) { dirtyGroups.push(other); cosent[other] = true; }
    }
    dirtyGroups.forEach(function (g) {
      var m = f.measures[g], isDim = !!SIZE[g], vals = {}, any = false, blocked = false;
      if (m.state === 'UNKNOWN_UNIT' && !m.ack) { problems.push({ field: g, code: cosent[g] ? 'SHARED_ITEM_UNIT_OTHER_SET_NOT_CONVERTIBLE' : 'UNIT_UNKNOWN_ACK_REQUIRED' }); return; }
      // R1 (MI1-01): an untyped key whose stored value does not convert exactly is never sent as a rounded / blank / guessed value
      Object.keys(m.values).forEach(function (k) {
        var ki = m.keys[k];
        if (m.touched[k] || !ki.present || ki.exact) return;
        blocked = true;
        problems.push({ field: g + '.' + k, code: ki.state === 'UNKNOWN_UNIT' ? 'STORED_UNIT_UNKNOWN_NOT_CONVERTIBLE' : ki.state === 'INVALID' ? 'STORED_VALUE_INVALID_NOT_CONVERTIBLE' : 'STORED_VALUE_NOT_EXACT_IN_CANONICAL' });
      });
      if (blocked) { if (cosent[g]) problems.push({ field: g, code: 'SHARED_ITEM_UNIT_OTHER_SET_NOT_CONVERTIBLE' }); return; }
      Object.keys(m.values).forEach(function (k) { var p = U.parseInput(m.values[k]); if (!p.ok) problems.push({ field: g + '.' + k, code: p.code }); else { vals[k] = p.value; if (p.value !== null) any = true; } });
      vals.unit = any ? (isDim ? 'cm' : 'kg') : null;
      measures[g] = vals; if (m.state === 'UNKNOWN_UNIT') acks.push(g);
    });
    if (Object.keys(measures).length) body.measures = measures;
    if (acks.length) body.acknowledge_unknown_unit = acks;
    if (f.mode === 'edit') {
      if (!Object.keys(body).length && !problems.length) return { body: null, problems: [], nothing: true };
      body.expected_updated_at = f.expectedUpdatedAt;
    }
    Object.keys(body).forEach(function (k) { if (SENSITIVE.test(k)) delete body[k]; });   // defence in depth; the model has no such key
    return { body: problems.length ? null : body, problems: problems, nothing: false };
  }

  // ------------------------------------------------------------------------------------------------ Add drafts (account scoped)
  function draftFields(f) {
    var o = { fields: {}, measures: {}, tags: {}, lifecycle: f.lifecycle.value, magnet: f.magnet.value, series: f.series };
    Object.keys(f.fields).forEach(function (k) { if (!SENSITIVE.test(k)) o.fields[k] = f.fields[k]; });
    Object.keys(f.measures).forEach(function (g) { o.measures[g] = f.measures[g].values; });
    Object.keys(f.tags).forEach(function (k) { o.tags[k] = f.tags[k].list; });
    return o;
  }
  function createDraftStore(opts) {
    var storage = opts && opts.storage || null, account = null;
    function key() { return DRAFT_PREFIX + account + ':new'; }
    return {
      setAccount: function (id) { account = typeof id === 'string' && id !== '' ? id : null; },
      save: function (f) {
        if (account === null || f.mode !== 'create') return { saved: false, reason: 'NO_ACCOUNT' };
        if (!storage) return { saved: false, reason: 'STORAGE_UNAVAILABLE' };
        var rec = { schema: DRAFT_SCHEMA, units: { dim: 'cm', weight: 'kg' }, savedAt: new Date().toISOString(), data: draftFields(f) };
        try { storage.setItem(key(), JSON.stringify(rec)); return { saved: true }; } catch (e) { return { saved: false, reason: 'STORAGE_REFUSED' }; }
      },
      load: function () {
        if (account === null || !storage) return { state: 'NONE' };
        var s; try { s = storage.getItem(key()); } catch (e) { return { state: 'STORAGE_REFUSED' }; }
        if (s === null || s === undefined) return { state: 'NONE' };
        var rec; try { rec = JSON.parse(s); } catch (e) { return { state: 'CORRUPT' }; }
        if (!rec || rec.schema !== DRAFT_SCHEMA || !rec.data || !rec.units || rec.units.dim !== 'cm' || rec.units.weight !== 'kg') return { state: 'CORRUPT' };
        var f = createForm(null), d = rec.data;
        Object.keys(d.fields || {}).forEach(function (k) { if (!SENSITIVE.test(k) && k in f.fields) f.fields[k] = String(d.fields[k]); });
        Object.keys(d.measures || {}).forEach(function (g) { if (f.measures[g]) Object.keys(f.measures[g].values).forEach(function (k) { setMeasure(f, g, k, (d.measures[g] || {})[k] || ''); }); });
        Object.keys(d.tags || {}).forEach(function (k) { if (f.tags[k]) setTags(f, k, d.tags[k]); });
        setLifecycle(f, d.lifecycle); setMagnet(f, d.magnet); setSeries(f, d.series);
        return { state: 'RESTORED', form: f, savedAt: rec.savedAt };
      },
      /** DA17: only this account's Add draft */
      clear: function () { if (account === null || !storage) return false; try { storage.removeItem(key()); return true; } catch (e) { return false; } },
      key: function () { return account === null ? null : key(); },
    };
  }
  var api = { createForm: createForm, setField: setField, setLifecycle: setLifecycle, setMagnet: setMagnet, setMeasure: setMeasure, ackUnknown: ackUnknown, setTags: setTags, setSeries: setSeries,
    buildPayload: buildPayload, createDraftStore: createDraftStore, LIFECYCLES: LIFECYCLES, ENUMS: ENUMS, SIZE: SIZE, WEIGHT: WEIGHT, DRAFT_PREFIX: DRAFT_PREFIX, SENSITIVE: SENSITIVE };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.KMSkuForm = api;
})(typeof window !== 'undefined' ? window : this);
