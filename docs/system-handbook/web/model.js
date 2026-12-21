(function (root) {
  'use strict';
  const SCHEMA = 'UNIVERSAL_KM_NOTES_V1';
  const TYPES = ['question', 'suggestion', 'record'];
  const STATUSES = ['open', 'discussing', 'closed', 'adopted'];
  const MAX_NOTES = 500;
  const MAX_JSON_BYTES = 1048576;
  function requireThat(condition, message) { if (!condition) throw new Error(message); }
  function cleanString(value, max, label, required) {
    requireThat(typeof value === 'string', label + '格式錯誤');
    const result = value.trim();
    requireThat(result.length <= max && (!required || result.length > 0), label + '長度不符');
    return result;
  }
  function validateNote(input, nodeIds) {
    requireThat(input && typeof input === 'object' && !Array.isArray(input), '筆記格式錯誤');
    const note = {
      id: cleanString(input.id, 100, '筆記編號', true),
      nodeId: cleanString(input.nodeId, 100, '節點編號', true),
      type: input.type, status: input.status,
      content: cleanString(input.content, 4000, '筆記內容', true),
      author: cleanString(input.author, 100, '提出者', true),
      decisionSource: cleanString(input.decisionSource || '', 1000, '決策來源', false),
      createdAt: input.createdAt, updatedAt: input.updatedAt,
      deletedAt: input.deletedAt || null
    };
    requireThat(/^[a-zA-Z0-9_-]+$/.test(note.id), '筆記編號含不支援字元');
    requireThat(nodeIds.has(note.nodeId), '有未知節點：' + note.nodeId);
    requireThat(TYPES.includes(note.type) && STATUSES.includes(note.status), '筆記分類或狀態錯誤');
    for (const date of [note.createdAt, note.updatedAt, note.deletedAt].filter(Boolean)) {
      requireThat(typeof date === 'string' && Number.isFinite(Date.parse(date)), '筆記時間格式錯誤');
    }
    requireThat(Number.isFinite(Date.parse(note.createdAt)) && Number.isFinite(Date.parse(note.updatedAt)), '筆記缺少時間');
    requireThat(note.status !== 'adopted' || note.decisionSource.length > 0, '已採用的筆記必須附決策來源');
    return note;
  }
  function emptyWorkspace(version) {
    return {schema: SCHEMA, architectureVersion: version, revision: 0, notes: [], positions: {}};
  }
  function validateWorkspace(input, architecture) {
    requireThat(input && typeof input === 'object' && input.schema === SCHEMA, '不支援的檔案格式');
    requireThat(typeof input.architectureVersion === 'string' && input.architectureVersion.length <= 120, '缺少架構版本');
    requireThat(Number.isSafeInteger(input.revision) && input.revision >= 0, '版本編號不正確');
    requireThat(Array.isArray(input.notes) && input.notes.length <= MAX_NOTES, '筆記數量超過上限');
    const nodeIds = new Set(architecture.nodes.map(n => n.id));
    const notes = input.notes.map(note => validateNote(note, nodeIds));
    requireThat(new Set(notes.map(n => n.id)).size === notes.length, '檔案內有重複筆記編號');
    const positions = {};
    requireThat(input.positions === undefined || input.positions && typeof input.positions === 'object' && !Array.isArray(input.positions), '位置資料格式錯誤');
    for (const [view, values] of Object.entries(input.positions || {})) {
      requireThat(/^(flow|tree-[a-zA-Z0-9_-]+)$/.test(view), '未知畫布視圖');
      requireThat(values && typeof values === 'object' && !Array.isArray(values), '位置資料格式錯誤');
      const coordinates = {};
      requireThat(Object.keys(values).length <= architecture.nodes.length, '位置數量超過上限');
      for (const [id, point] of Object.entries(values)) {
        requireThat(nodeIds.has(id), '位置包含未知節點');
        requireThat(point && Number.isFinite(point.x) && Number.isFinite(point.y) && Math.abs(point.x) <= 100000 && Math.abs(point.y) <= 100000, '位置超出有效範圍');
        coordinates[id] = {x: point.x, y: point.y};
      }
      positions[view] = coordinates;
    }
    requireThat(Object.keys(positions).length <= architecture.nodes.length + 1, '視圖數量超過上限');
    const result = {schema: SCHEMA, architectureVersion: input.architectureVersion, revision: input.revision, notes, positions};
    if (input.viewState !== undefined) {
      const state = input.viewState;
      requireThat(state && ['tree', 'flow'].includes(state.mode) && nodeIds.has(state.rootId) && nodeIds.has(state.selectedId), '架構視圖狀態不正確');
      result.viewState = {mode: state.mode, rootId: state.rootId, selectedId: state.selectedId};
    }
    requireThat(new TextEncoder().encode(JSON.stringify(result)).length <= MAX_JSON_BYTES - 1024, '工作區超過 1 MB 上限，請先分批封存備份');
    return result;
  }
  function importPlan(local, incoming) {
    const current = new Map(local.notes.map(n => [n.id, n]));
    const added = [], same = [], conflicts = [];
    for (const note of incoming.notes) {
      const previous = current.get(note.id);
      if (!previous) added.push(note);
      else if (JSON.stringify(previous) === JSON.stringify(note)) same.push(note.id);
      else conflicts.push({id: note.id, local: previous, incoming: note});
    }
    return {added, same, conflicts, versionMismatch: local.architectureVersion !== incoming.architectureVersion};
  }
  function mergeWorkspace(local, incoming, choices, usePositions) {
    const merged = new Map(local.notes.map(n => [n.id, n]));
    for (const note of incoming.notes) {
      if (!merged.has(note.id) || choices[note.id] === 'incoming') merged.set(note.id, note);
    }
    requireThat(merged.size <= MAX_NOTES, '合併後筆記超過 500 筆');
    return {...local, revision: Math.max(local.revision, incoming.revision) + 1,
      notes: [...merged.values()], positions: usePositions ? incoming.positions : local.positions,
      ...(usePositions && incoming.viewState ? {viewState: incoming.viewState} : {})};
  }
  function searchNodes(architecture, query, status) {
    const text = query.trim().toLocaleLowerCase();
    return architecture.nodes.filter(n => (!status || n.status === status) &&
      (!text || [n.label, n.subtitle, n.branch, n.description].join(' ').toLocaleLowerCase().includes(text)));
  }
  const api = {SCHEMA, TYPES, STATUSES, MAX_NOTES, MAX_JSON_BYTES, emptyWorkspace, validateNote, validateWorkspace, importPlan, mergeWorkspace, searchNodes};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KMCanvasModel = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
