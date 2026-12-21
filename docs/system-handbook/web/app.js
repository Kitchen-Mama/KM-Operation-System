(function () {
  'use strict';
  const data = window.KMArchitecture;
  const model = window.KMCanvasModel;
  const {sections} = window.KMNodePresentation;
  const $ = id => document.getElementById(id);
  const storageKey = 'universal-km.canvas.workspace.v1';
  const statuses = {confirmed: '已定規則', current: '現況', pending: '待核對', future: '未來擴充'};
  const noteTypes = {question: '問題', suggestion: '建議', record: '討論紀錄'};
  const noteStatuses = {open: '未處理', discussing: '討論中', closed: '已結案', adopted: '已採用'};
  const nodeMap = new Map(data.nodes.map(node => [node.id, node]));
  const branchIcons = {organization:'building-2',rules:'calculator',workflows:'workflow',sites:'globe',inventory:'warehouse','supply-chain':'factory',planning:'chart-no-axes-combined',shipping:'truck',governance:'shield-check',intelligence:'brain-circuit'};
  let workspace = model.emptyWorkspace(data.version);
  let persistedRaw = null;
  let volatile = false;
  let corruptRaw = null;
  let selectedId = data.rootId;
  let viewRoot = data.rootId;
  let view = 'tree';
  let panel = 'details';
  let locked = false;
  let query = '';
  let statusFilter = '';
  let allNotes = false;
  let archivedNotes = false;
  let importPending = null;
  let editingId = null;
  let noteOriginal = '';
  let lastGraphImage = '';
  let toastTimer;
  let cy;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function icon(name) {
    const node = element('i'); node.dataset.lucide = name; return node;
  }
  function icons() { if (window.lucide) window.lucide.createIcons({attrs: {'aria-hidden': 'true'}}); }
  function button(text, action, className, iconName) {
    const node = element('button', className || '', text);
    node.type = 'button';
    if (iconName) node.prepend(icon(iconName));
    node.addEventListener('click', action);
    return node;
  }
  function iconButton(name, label, action) {
    const node = button('', action, 'icon-button', name);
    node.title = label; node.setAttribute('aria-label', label); return node;
  }
  function notify(message) {
    clearTimeout(toastTimer); $('toast').textContent = message; $('toast').hidden = false;
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5500);
  }
  function dateText(value) {
    return new Intl.DateTimeFormat('zh-TW', {month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false}).format(new Date(value));
  }
  function storageLabel() {
    $('save-state').classList.toggle('error', volatile || !!corruptRaw);
    $('save-label').textContent = corruptRaw ? '暫存待還原' : volatile ? '尚未保存 · 請匯出' : workspace.revision ? '已保存於此瀏覽器' : '本機工作區';
  }
  function readWorkspace() {
    try {
      persistedRaw = localStorage.getItem(storageKey);
      if (persistedRaw) workspace = model.validateWorkspace(JSON.parse(persistedRaw), data);
      if (workspace.viewState) {
        view = workspace.viewState.mode; viewRoot = workspace.viewState.rootId; selectedId = workspace.viewState.selectedId;
      }
    } catch (error) {
      if (persistedRaw) corruptRaw = persistedRaw;
      else volatile = true;
      notify(persistedRaw ? '暫存格式無法讀取，原始資料保留；請先匯出備份。' : '瀏覽器暫存無法使用；請匯出保存筆記。');
    }
    storageLabel();
  }
  function commit(next) {
    const valid = model.validateWorkspace({...next, architectureVersion: data.version}, data);
    if (corruptRaw) throw new Error('原始暫存待還原，請先匯出備份，再匯入有效工作區。');
    let raw;
    try { raw = localStorage.getItem(storageKey); }
    catch (_) { raw = persistedRaw; volatile = true; }
    if (raw !== persistedRaw) throw new Error('另一個分頁已更新筆記。請先匯出目前內容，再重新載入並匯入合併。');
    workspace = valid;
    try {
      const encoded = JSON.stringify(workspace);
      localStorage.setItem(storageKey, encoded);
      persistedRaw = encoded; volatile = false;
    } catch (_) { volatile = true; }
    storageLabel();
    renderTree(); renderInspector();
    if (view === 'report') renderReport();
    if (volatile) notify('筆記目前只在記憶體，請立即匯出備份。');
  }
  function notesFor(id) { return workspace.notes.filter(note => note.nodeId === id && !note.deletedAt); }
  function persistNavigation() {
    if (view === 'report') return;
    const state = {mode: view, rootId: viewRoot, selectedId};
    if (JSON.stringify(state) === JSON.stringify(workspace.viewState)) return;
    try { commit({...workspace, revision: workspace.revision + 1, viewState: state}); }
    catch (error) { notify(error.message); }
  }
  function children(id) { return id===data.rootId?data.domainIds.map(id=>nodeMap.get(id)):data.nodes.filter(node=>node.parent===id); }
  function treeButton(node, child) {
    const item = button('', () => selectNode(node.id, true), 'tree-button' + (child ? ' child' : '') + (node.id === selectedId ? ' selected' : '') + (!node.parent ? ' root' : ''));
    item.dataset.nodeId = node.id;
    item.setAttribute('aria-current', node.id === selectedId ? 'true' : 'false');
    item.append(icon(!node.parent ? 'orbit' : branchIcons[node.id] || 'corner-down-right'));
    item.lastChild.className = 'tree-icon';
    item.append(element('span', 'label', node.label));
    if (notesFor(node.id).length) item.append(element('span', 'note-bubble', String(notesFor(node.id).length)));
    if (children(node.id).length) { item.append(icon('chevron-right')); item.lastChild.className = 'tree-chevron'; }
    return item;
  }
  function renderTree() {
    const tree = $('node-tree'); tree.replaceChildren();
    $('node-count').textContent = String(data.nodes.length);
    $('architecture-version').textContent = data.version;
    if (query || statusFilter) {
      const matches = model.searchNodes(data, query, statusFilter);
      matches.forEach(node => tree.append(treeButton(node, false)));
      if (!matches.length) tree.append(element('p', 'tree-empty', '沒有符合的節點'));
    } else {
      tree.append(treeButton(nodeMap.get(data.rootId), false));
      for (const node of children(data.rootId)) {
        tree.append(treeButton(node, false));
        if (node.id === viewRoot || children(node.id).some(child => child.id === selectedId)) {
          children(node.id).forEach(child => tree.append(treeButton(child, true)));
        }
      }
    }
    icons();
  }
  function setInspector(open) {
    $('inspector').classList.toggle('is-open', open);
    $('toggle-inspector').setAttribute('aria-expanded', String(open));
  }
  function setNav(open) {
    $('sidebar').classList.toggle('is-open', open);
    $('nav-scrim').hidden = !open;
    $('toggle-nav').setAttribute('aria-expanded', String(open));
  }
  function selectNode(id, navigate) {
    if (!nodeMap.has(id)) return;
    selectedId = id;
    if (navigate) {
      if (view !== 'tree') setView('tree');
      if (view === 'tree') {
        viewRoot = children(id).length ? id : nodeMap.get(id).parent || data.rootId;
        clearFilter(false); renderGraph();
      }
      setNav(false);
    }
    if (cy) { cy.nodes().unselect(); cy.getElementById(id).select(); }
    renderTree(); renderInspector();
    persistNavigation();
    if (window.innerWidth <= 900) setInspector(true);
  }
  function openBranch(id) {
    if (!children(id).length) return;
    viewRoot = id; selectedId = id; clearFilter(false); setView('tree');
    renderGraph(); renderTree(); renderInspector(); persistNavigation(); setInspector(false);
  }
  function clearFilter(render) {
    query = ''; statusFilter = ''; $('node-search').value = ''; $('status-filter').value = '';
    if (render !== false) { renderGraph(); renderTree(); }
  }
  function renderBreadcrumbs() {
    const target = $('breadcrumbs'); target.replaceChildren();
    const home = button('全貌', () => { selectedId = data.rootId; viewRoot = data.rootId; clearFilter(false); setView('tree'); renderGraph(); renderTree(); renderInspector(); persistNavigation(); });
    target.append(home);
    const label = query || statusFilter ? '篩選結果' : view === 'flow' ? '業務閉環' : nodeMap.get(viewRoot).label;
    target.append(icon('chevron-right'), element('span', '', label));
    $('view-name').textContent = label;
    const selected = nodeMap.get(selectedId);
    $('open-selected').disabled = !children(selected.id).length || view === 'flow';
    icons();
  }
  function graphNodes() {
    if (view === 'flow') return data.flow.map(id => nodeMap.get(id)).filter(node => !statusFilter || node.status === statusFilter).filter(node => !query || model.searchNodes(data, query, '').some(match => match.id === node.id));
    if (query || statusFilter) return model.searchNodes(data, query, statusFilter);
    return [nodeMap.get(viewRoot), ...children(viewRoot)];
  }
  function graphKey() { return view === 'flow' ? 'flow' : 'tree-' + viewRoot; }
  function positionsFor(nodes) {
    const positions = {};
    if (view === 'flow') {
      const cols=window.innerWidth<=640?2:3,step=window.innerWidth<=640?265:280;
      data.flow.forEach((id,i)=>{const row=Math.floor(i/cols),col=row%2?cols-1-i%cols:i%cols;positions[id]={x:col*step,y:row*190};});
    } else {
      const filtered = query || statusFilter;
      const cols = window.innerWidth <= 640 ? 2 : nodes.length <= 4 ? 2 : 3;
      let index = 0;
      nodes.forEach(node => {
        if (!filtered && node.id === viewRoot) positions[node.id] = {x: (cols - 1) * 265 / 2, y: 0};
        else { positions[node.id] = {x: (index % cols) * 265, y: (filtered ? 0 : 170) + Math.floor(index / cols) * 155}; index++; }
      });
    }
    if (!query && !statusFilter) {
      const saved = workspace.positions[graphKey()] || {};
      for (const node of nodes) if (saved[node.id]) positions[node.id] = saved[node.id];
    }
    return positions;
  }
  function renderGraph() {
    if (!cy) return;
    const nodes = graphNodes();
    const ids = new Set(nodes.map(node => node.id));
    const positions = positionsFor(nodes);
    const elements = nodes.map(node => ({group: 'nodes', data: {id: node.id,
      displayLabel: (view === 'flow' ? data.flowLabels[data.flow.indexOf(node.id)] : node.label) + '\n' + node.subtitle},
      classes: node.id === data.rootId ? 'root-node' : node.status, position: positions[node.id]}));
    if (view === 'flow') {
      data.flow.forEach((id, index) => {
        const next = data.flow[(index + 1) % data.flow.length];
        if (ids.has(id) && ids.has(next)) elements.push({group: 'edges', data: {id: 'flow-' + id, source: id, target: next, label: index === data.flow.length - 1 ? '閉環目標' : ''}, classes: index === data.flow.length - 1 ? 'planned-edge' : ''});
      });
    } else {
      for (const node of nodes) if (ids.has(node.parent)) elements.push({group: 'edges', data: {id: 'edge-' + node.id, source: node.parent, target: node.id, label: ''}});
    }
    cy.batch(() => { cy.elements().remove(); cy.add(elements); cy.nodes().unselect(); cy.getElementById(selectedId).select(); cy.nodes().forEach(node => { if (locked) node.lock(); else node.unlock(); }); });
    $('graph-empty').hidden = nodes.length > 0;
    $('visible-count').textContent = nodes.length + ' 個節點';
    renderBreadcrumbs();
    requestAnimationFrame(() => { cy.resize(); if (nodes.length) cy.fit(cy.elements(), window.innerWidth <= 640 ? 32 : 62); updateZoom(); });
  }
  function updateZoom() { if (cy) $('zoom-value').value = Math.round(cy.zoom() * 100) + '%'; }
  function savePositions() {
    if (query || statusFilter) return;
    const coordinates = {};
    cy.nodes().forEach(node => { coordinates[node.id()] = {...node.position()}; });
    try { commit({...workspace, revision: workspace.revision + 1, positions: {...workspace.positions, [graphKey()]: coordinates}}); }
    catch (error) { notify(error.message); }
  }
  function initializeGraph() {
    cy = window.cytoscape({container: $('graph'), elements: [], layout: {name: 'preset'},
      minZoom: .25, maxZoom: 2.5, boxSelectionEnabled: false,
      selectionType: 'single', style: [
        {selector: 'node', style: {'shape': 'round-rectangle', 'corner-radius': 8, 'width': 205, 'height': 104,
          'background-color': '#ffffff', 'border-width': 1.2, 'border-color': '#becfc2',
          'label': 'data(displayLabel)', 'font-family': 'Segoe UI, Microsoft JhengHei, sans-serif', 'font-size': 15,
          'color': '#344b3a', 'text-wrap': 'wrap', 'text-max-width': 184, 'text-valign': 'center', 'text-halign': 'center', 'line-height': 1.65}},
        {selector: '.confirmed', style: {'background-color': '#f2f8f1', 'border-color': '#a8c0a8', 'color': '#315b3c'}},
        {selector: '.current', style: {'border-color': '#aec6d0', 'color': '#385868'}},
        {selector: '.pending', style: {'background-color': '#fffaf0', 'border-color': '#d7bc86', 'color': '#8c6c2e'}},
        {selector: '.future', style: {'background-color': '#f5f5f7', 'border-color': '#c1c4cb', 'color': '#696d78', 'border-style': 'dashed'}},
        {selector: '.root-node', style: {'background-color': '#304638', 'color': '#ffffff', 'border-color': '#304638', 'font-size': 17, 'width': 230, 'height': 94}},
        {selector: 'node:selected', style: {'border-color': '#e74959', 'border-width': 2.5, 'overlay-opacity': 0}},
        {selector: 'edge', style: {'width': 1.5, 'line-color': '#cbd8ce', 'target-arrow-color': '#b9cbbd', 'target-arrow-shape': 'triangle', 'arrow-scale': .65,
          'curve-style': 'bezier', 'label': 'data(label)', 'font-size': 10, 'color': '#7d8e80', 'text-background-color': '#f9fbf9', 'text-background-opacity': 1, 'text-background-padding': 5}},
        {selector: '.planned-edge', style: {'line-style': 'dashed', 'line-color': '#bdc4ce', 'target-arrow-color': '#bdc4ce'}}
      ]});
    cy.on('tap', 'node', event => selectNode(event.target.id(), false));
    cy.on('dbltap', 'node', event => openBranch(event.target.id()));
    cy.on('dragfree', 'node', savePositions);
    cy.on('zoom', updateZoom);
    $('graph').addEventListener('keydown', event => {
      if (event.target !== $('graph')) return;
      const moves = {ArrowLeft: {x: 45, y: 0}, ArrowRight: {x: -45, y: 0}, ArrowUp: {x: 0, y: 45}, ArrowDown: {x: 0, y: -45}};
      if (moves[event.key]) { event.preventDefault(); cy.panBy(moves[event.key]); }
      if (event.key === 'Enter') openBranch(selectedId);
    });
  }
  function renderInspector() {
    const node = nodeMap.get(selectedId);
    const body = $('inspector-body'); body.replaceChildren();
    $('selected-id').textContent = node.id;
    $('notes-count').textContent = String(notesFor(node.id).length);
    document.querySelectorAll('[data-panel]').forEach(tab => tab.setAttribute('aria-selected', String(tab.dataset.panel === panel)));
    if (panel === 'notes') { renderNotes(body); icons(); return; }
    body.append(element('span', 'eyebrow', node.branch), element('h2', 'inspector-title', node.label));
    const badge = element('span', 'status-badge'); badge.append(element('b', 'legend-dot ' + node.status), document.createTextNode(statuses[node.status]));
    body.append(badge, window.KMNodeDetails.render(node, data.sources, text => button('記錄討論', () => openNote(null, text), 'text-button node-question-action', 'message-square-plus')));
    const sources = element('section', 'detail-section'); sources.append(element('h3', '', '來源與版本'));
    for (const id of node.sourceIds) {
      const source = data.sources[id]; const item = element('div', 'source-item');
      const link = element('a', '', source.label); link.href = source.href; link.target = '_blank'; link.rel = 'noopener'; link.append(icon('arrow-up-right'));
      item.append(link, element('p', '', source.excerpt)); sources.append(item);
    }
    sources.append(element('p', 'small-meta', '架構索引 · ' + data.version)); body.append(sources);
    if (children(node.id).length) body.append(button('展開分支', () => openBranch(node.id), 'text-button branch-button', 'corner-down-right'));
    icons();
  }
  function renderNotes(body) {
    const toolbar = element('div', 'notes-toolbar');
    const select = element('select'); select.setAttribute('aria-label', '筆記範圍');
    for (const [value, label] of [['node', '目前節點'], ['all', '全部節點']]) { const option = element('option', '', label); option.value = value; select.append(option); }
    select.value = allNotes ? 'all' : 'node'; select.addEventListener('change', () => { allNotes = select.value === 'all'; renderInspector(); });
    const archiveLabel = element('label'); const archive = element('input'); archive.type = 'checkbox'; archive.checked = archivedNotes;
    archive.addEventListener('change', () => { archivedNotes = archive.checked; renderInspector(); }); archiveLabel.append(archive, document.createTextNode('封存'));
    toolbar.append(select, archiveLabel); body.append(toolbar);
    const notes = workspace.notes.filter(note => (allNotes || note.nodeId === selectedId) && !!note.deletedAt === archivedNotes).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    if (!notes.length) { const empty = element('div', 'empty-notes'); empty.append(icon('sticky-note'), element('p', '', archivedNotes ? '沒有封存筆記' : '尚無討論筆記')); body.append(empty); return; }
    for (const note of notes) {
      const card = element('article', 'note-card' + (note.deletedAt ? ' is-archived' : '')); card.dataset.noteId = note.id;
      const top = element('div', 'note-top'); top.append(element('span', '', noteTypes[note.type]), element('span', 'note-status', noteStatuses[note.status]));
      card.append(top);
      if (allNotes) card.append(button(nodeMap.get(note.nodeId).label, () => selectNode(note.nodeId, true), 'note-node-label'));
      card.append(element('p', 'note-content', note.content));
      if (note.decisionSource) card.append(element('p', 'note-source', '來源：' + note.decisionSource));
      const footer = element('div', 'note-footer'); footer.append(element('span', 'note-author', note.author), element('time', '', dateText(note.updatedAt)));
      if (note.deletedAt) footer.append(iconButton('archive-restore', '還原筆記', () => archiveNote(note, false)));
      else footer.append(iconButton('pencil', '編輯筆記', () => openNote(note)), iconButton('archive', '封存筆記', () => archiveNote(note, true)));
      card.append(footer); body.append(card);
    }
  }
  function noteSignature() { return ['note-type', 'note-status', 'note-content', 'note-author', 'note-source'].map(id => $(id).value).join('\u0000'); }
  function openNote(note, initialText) {
    editingId = note ? note.id : null;
    if (note) selectedId = note.nodeId;
    $('note-form').reset();
    $('note-dialog-title').textContent = note ? '編輯筆記' : '新增筆記';
    $('note-node-name').textContent = nodeMap.get(selectedId).label;
    $('note-type').value = note ? note.type : 'question';
    $('note-status').value = note ? note.status : 'open';
    $('note-content').value = note ? note.content : initialText || '';
    $('note-author').value = note ? note.author : workspace.notes.filter(n => !n.deletedAt).at(-1)?.author || '';
    $('note-source').value = note ? note.decisionSource : '';
    $('note-error').hidden = true; requiredSource(); noteOriginal = noteSignature();
    $('note-dialog').showModal(); $('note-content').focus();
  }
  function closeNote() {
    if (noteSignature() !== noteOriginal && !window.confirm('放棄尚未儲存的筆記？')) return;
    $('note-dialog').close();
  }
  function requiredSource() {
    const needed = $('note-status').value === 'adopted';
    $('note-source').required = needed; $('decision-required').hidden = !needed;
  }
  function saveNote(event) {
    event.preventDefault();
    const previous = editingId ? workspace.notes.find(note => note.id === editingId) : null;
    const now = new Date().toISOString();
    try {
      const note = model.validateNote({id: previous?.id || 'note-' + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(16).slice(2)),
        nodeId: selectedId, type: $('note-type').value, status: $('note-status').value,
        content: $('note-content').value, author: $('note-author').value, decisionSource: $('note-source').value,
        createdAt: previous?.createdAt || now, updatedAt: now, deletedAt: null}, new Set(nodeMap.keys()));
      const notes = workspace.notes.filter(item => item.id !== note.id).concat(note);
      commit({...workspace, revision: workspace.revision + 1, notes});
      $('note-dialog').close(); panel = 'notes'; renderInspector();
      notify(volatile ? '筆記尚未持久保存，請匯出。' : '筆記已保存');
    } catch (error) { $('note-error').textContent = error.message; $('note-error').hidden = false; }
  }
  function archiveNote(note, archive) {
    try {
      const now = new Date().toISOString();
      commit({...workspace, revision: workspace.revision + 1, notes: workspace.notes.map(item => item.id === note.id ? {...item, deletedAt: archive ? now : null, updatedAt: now} : item)});
      notify(archive ? '筆記已封存，可在封存清單還原' : '筆記已還原');
    } catch (error) { notify(error.message); }
  }
  function download(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], {type}));
    const link = element('a'); link.href = url; link.download = name; document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function exportWorkspace() {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    if (corruptRaw) { download('universal-km-recovery-' + stamp + '.txt', corruptRaw, 'text/plain'); notify('原始暫存已匯出；請匯入有效工作區還原。'); return; }
    download('universal-km-notes-' + stamp + '.json', JSON.stringify({...workspace, exportedAt: new Date().toISOString()}, null, 2), 'application/json');
    notify('工作區已匯出');
  }
  async function previewImport(file) {
    try {
      if (!file) return;
      if (file.size > 1048576) throw new Error('檔案超過 1 MB 上限');
      const incoming = model.validateWorkspace(JSON.parse(await file.text()), data);
      importPending = {incoming, plan: model.importPlan(workspace, incoming), revision: workspace.revision};
      renderImport(); $('import-dialog').showModal();
    } catch (error) { notify('匯入失敗：' + error.message); }
    finally { $('import-file').value = ''; }
  }
  function renderImport() {
    const target = $('import-preview'); target.replaceChildren();
    const {plan, incoming} = importPending;
    const summary = element('div', 'import-summary');
    for (const [count, label] of [[plan.added.length, '新增'], [plan.same.length, '相同'], [plan.conflicts.length, '衝突']]) { const item = element('span'); item.append(element('strong', '', String(count)), document.createTextNode(label)); summary.append(item); }
    target.append(summary);
    if (plan.versionMismatch) target.append(element('p', 'import-warning', '架構版本不同：' + incoming.architectureVersion + '。筆記不會更新架構規則。'));
    if (corruptRaw) target.append(element('p', 'import-warning', '此操作會還原暫存。請先匯出原始備份；套用前仍會保留一份本機還原副本。'));
    for (const conflict of plan.conflicts) {
      const group = element('fieldset', 'import-conflict'); group.dataset.conflictId = conflict.id;
      group.append(element('legend', '', nodeMap.get(conflict.local.nodeId).label));
      for (const [key, title, note] of [['local', '保留本機', conflict.local], ['incoming', '使用匯入', conflict.incoming]]) {
        const label = element('label'); const input = element('input'); input.type = 'radio'; input.name = 'conflict-' + conflict.id; input.value = key; input.checked = key === 'local';
        label.append(input, element('span', '', title + ' · ' + dateText(note.updatedAt) + (note.deletedAt ? ' · 已封存' : '') + '\n' + note.content.slice(0, 220))); group.append(label);
      }
      target.append(group);
    }
    const layoutLabel = element('label', 'import-position'); const layout = element('input'); layout.type = 'checkbox'; layout.id = 'import-positions';
    layoutLabel.append(layout, document.createTextNode('同時套用匯入版面')); target.append(layoutLabel);
  }
  function applyImport() {
    if (!importPending) return;
    try {
      if (workspace.revision !== importPending.revision) {
        importPending.plan = model.importPlan(workspace, importPending.incoming); importPending.revision = workspace.revision;
        renderImport(); notify('本機內容已變更，請重新核對衝突'); return;
      }
      const choices = Object.create(null);
      $('import-preview').querySelectorAll('[data-conflict-id]').forEach(group => { choices[group.dataset.conflictId] = group.querySelector('input:checked').value; });
      const next = model.mergeWorkspace(workspace, importPending.incoming, choices, $('import-positions').checked);
      if (corruptRaw) {
        if (!window.confirm('已匯出原始暫存備份，現在還原工作區？')) return;
        localStorage.setItem(storageKey + '.recovery', corruptRaw); corruptRaw = null;
      }
      commit(next); $('import-dialog').close(); importPending = null;
      if ($('import-positions').checked && workspace.viewState) {
        viewRoot = workspace.viewState.rootId; selectedId = workspace.viewState.selectedId; setView(workspace.viewState.mode); renderTree(); renderInspector();
      } else if (view !== 'report') renderGraph();
      notify(volatile ? '已合併，請匯出保存' : '筆記已合併');
    } catch (error) { notify('未套用匯入：' + error.message); }
  }
  function snapshotGraph() {
    if (!cy || !cy.nodes().length) return lastGraphImage;
    try { lastGraphImage = cy.png({full: true, bg: '#ffffff', maxWidth: 1500, maxHeight: 1000}); } catch (_) {}
    return lastGraphImage;
  }
  function renderReport() {
    const root = $('report-content'); root.replaceChildren();
    const header = element('header', 'report-brand'); const logo = element('img'); logo.src = '../../../assets/img/logo_only_red.png'; logo.alt = 'Kitchen Mama';
    const title = element('div'); title.append(element('h2', '', data.title), element('p', 'eyebrow', '架構討論摘要 · 暫用名稱'));
    header.append(logo, title, element('div', 'report-date', new Intl.DateTimeFormat('zh-TW', {dateStyle: 'long'}).format(new Date()) + '\n' + data.version)); root.append(header);
    root.append(element('p', 'report-lead', sections(nodeMap.get(data.rootId)).overview));
    if (lastGraphImage) { const picture = element('img', 'report-graph'); picture.src = lastGraphImage; picture.alt = '目前架構視圖'; root.append(picture); }
    root.append(element('h3', 'report-heading', '系統分支'));
    const branches = element('div', 'report-facts');
    for (const node of children(data.rootId)) { const item = element('section', 'report-fact'); item.append(element('h3', '', node.label), element('p', '', sections(node).overview)); branches.append(item); }
    root.append(branches);
    function evidenceGroup(key, title, entriesFor) {
      const group = element('section', 'report-evidence'); group.dataset.reportSection = key;
      group.append(element('h3', 'report-heading', title));
      for (const node of data.nodes) {
        const entries = entriesFor(sections(node)); if (!entries.length) continue;
        const item = element('section', 'report-fact'), list = element('ul', 'node-section-list');
        item.append(element('h4', 'km-h6', node.label));
        for (const entry of entries) {
          const row = element('li', 'km-body', entry.text), source = data.sources[entry.sourceId];
          if (source) { const link = element('a', 'km-tag', '來源'); link.href = source.href; link.title = source.label; row.append(' ', link); }
          list.append(row);
        }
        item.append(list); group.append(item);
      }
      root.append(group);
    }
    evidenceGroup('decisions', '已定內容 · 不代表全部已實作', view => view.decisions);
    evidenceGroup('blueprint', '藍圖規則／流程 · 待與 Live 核對', view => view.state.filter(entry => entry.kind === 'blueprint'));
    root.append(element('h3', 'report-heading', '待確認事項'));
    for (const node of data.nodes) {
      const questions = sections(node).questions;
      if (!questions.length) continue;
      const item = element('section', 'report-fact'); item.append(element('h3', '', node.label), ...questions.map(question => element('p', '', question.text))); root.append(item);
    }
    if ($('report-notes').checked) {
      const notes = workspace.notes.filter(n => !n.deletedAt);
      root.append(element('h3', 'report-heading', '討論筆記 · ' + notes.length));
      if (!notes.length) root.append(element('p', 'report-lead', '尚無討論筆記'));
      else {
        const table = element('table', 'report-table');
        const head = element('thead'); const row = element('tr'); ['節點／狀態', '討論內容'].forEach(label => row.append(element('th', '', label))); head.append(row); table.append(head);
        const body = element('tbody');
        for (const note of notes) {
          const line = element('tr'); const scope = element('td'); scope.append(element('strong', '', nodeMap.get(note.nodeId).label), element('p', 'report-status', noteTypes[note.type] + ' · ' + noteStatuses[note.status]));
          const content = element('td'); content.append(element('p', '', note.content), element('p', 'small-meta', note.author + ' · ' + dateText(note.updatedAt)));
          if (note.decisionSource) content.append(element('p', '', '來源：' + note.decisionSource));
          line.append(scope, content); body.append(line);
        }
        table.append(body); root.append(table);
      }
    }
    root.append(element('p', 'report-footnote', '來源為既有文件與 Owner 答覆的架構索引；非最新 Live 盤點。筆記與「已採用」標記不會自動改動正式規則、資料或權限。'));
  }
  function setView(next) {
    if (next === 'report' && view !== 'report') snapshotGraph();
    view = next;
    if (next === 'report') { setInspector(false); setNav(false); }
    document.querySelectorAll('[data-view]').forEach(tab => tab.setAttribute('aria-selected', String(tab.dataset.view === view)));
    $('canvas-view').hidden = view === 'report'; $('report-view').hidden = view !== 'report';
    if (view === 'report') renderReport(); else { renderGraph(); persistNavigation(); }
    icons();
  }
  function printReport() { if (view !== 'report') setView('report'); renderReport(); window.print(); }
  function bind() {
    document.querySelectorAll('[data-view]').forEach(tab => tab.addEventListener('click', () => setView(tab.dataset.view)));
    document.querySelectorAll('[data-panel]').forEach(tab => tab.addEventListener('click', () => { panel = tab.dataset.panel; renderInspector(); }));
    document.querySelectorAll('[data-select]').forEach(item => item.addEventListener('click', () => selectNode(item.dataset.select, true)));
    $('node-search').addEventListener('input', event => { query = event.target.value; if (view === 'report') setView('tree'); renderTree(); renderGraph(); });
    $('status-filter').addEventListener('change', event => { statusFilter = event.target.value; if (view === 'report') setView('tree'); renderTree(); renderGraph(); });
    $('clear-filter').addEventListener('click', () => clearFilter());
    $('open-selected').addEventListener('click', () => openBranch(selectedId));
    $('zoom-in').addEventListener('click', () => cy.zoom({level: cy.zoom() * 1.2, renderedPosition: {x: cy.width() / 2, y: cy.height() / 2}}));
    $('zoom-out').addEventListener('click', () => cy.zoom({level: cy.zoom() / 1.2, renderedPosition: {x: cy.width() / 2, y: cy.height() / 2}}));
    $('fit-graph').addEventListener('click', () => { if (cy.nodes().length) cy.fit(cy.elements(), 45); });
    $('reset-layout').addEventListener('click', () => {
      try { const positions = {...workspace.positions}; delete positions[graphKey()]; commit({...workspace, revision: workspace.revision + 1, positions}); renderGraph(); }
      catch (error) { notify(error.message); }
    });
    $('lock-layout').addEventListener('click', () => { locked = !locked; $('lock-layout').setAttribute('aria-pressed', String(locked)); $('lock-layout').title = locked ? '解鎖節點位置' : '鎖定節點位置'; $('lock-layout').setAttribute('aria-label', $('lock-layout').title); cy.nodes().forEach(node => { if (locked) node.lock(); else node.unlock(); }); });
    $('toggle-nav').addEventListener('click', () => setNav(!$('sidebar').classList.contains('is-open')));
    $('nav-scrim').addEventListener('click', () => setNav(false));
    $('toggle-inspector').addEventListener('click', () => setInspector(!$('inspector').classList.contains('is-open')));
    $('close-inspector').addEventListener('click', () => setInspector(false));
    $('add-note').addEventListener('click', () => openNote(null));
    $('note-close').addEventListener('click', closeNote); $('note-cancel').addEventListener('click', closeNote);
    $('note-dialog').addEventListener('cancel', event => { event.preventDefault(); closeNote(); });
    $('note-status').addEventListener('change', requiredSource); $('note-form').addEventListener('submit', saveNote);
    $('export-button').addEventListener('click', exportWorkspace);
    $('import-button').addEventListener('click', () => $('import-file').click());
    $('import-file').addEventListener('change', event => previewImport(event.target.files[0]));
    $('import-confirm').addEventListener('click', applyImport);
    for (const id of ['import-close', 'import-cancel']) $(id).addEventListener('click', () => { $('import-dialog').close(); importPending = null; });
    $('print-button').addEventListener('click', printReport); $('report-print').addEventListener('click', printReport);
    $('report-notes').addEventListener('change', renderReport);
    window.addEventListener('beforeprint', () => { if (view !== 'report') snapshotGraph(); renderReport(); });
    window.addEventListener('beforeunload', event => { if (volatile && workspace.revision || $('note-dialog').open && noteSignature() !== noteOriginal) { event.preventDefault(); event.returnValue = ''; } });
    window.addEventListener('storage', event => { if (event.key === storageKey && event.newValue !== persistedRaw) { $('save-label').textContent = '其他分頁已更新'; $('save-state').classList.add('error'); notify('另一個分頁已更新。請先匯出目前內容，再重新載入合併。'); } });
    let resizeTimer; window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (view !== 'report') renderGraph(); }, 160); });
  }
  try {
    readWorkspace();
    const requestedNode = new URLSearchParams(location.search).get('node');
    if (requestedNode && nodeMap.has(requestedNode)) {
      selectedId = requestedNode;
      viewRoot = nodeMap.get(requestedNode).parent || data.rootId;
      view = 'tree';
    }
    if (!window.cytoscape) throw new Error('畫布元件未載入，請確認 vendor/cytoscape.min.js 已保留。');
    initializeGraph(); bind(); renderTree(); setView(view); renderInspector(); icons();
  } catch (error) { $('fatal-message').textContent = error.message; $('fatal-message').hidden = false; }
})();
