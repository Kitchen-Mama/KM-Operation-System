/* C0-SKU-INTERACTIONS-1 — renderer + installer for the SKU workspace (Details + Handbook) over km-sku-workspace.js. CANDIDATE.
 * KMSkuWorkspaceUI.install({ workspace, session, units, doc, detailsRootId, handbookRootId }) -> frozen window.KMSkuApiMode
 *
 * Safety: every DB / API value goes through esc() (text and attribute); no inline script, no inline event handler, no style
 * attribute (CSP style-src 'self'): column widths are applied after each paint through the CSSOM (element.style), which CSP allows.
 * Images: only an ASSET reference (same-origin allow-listed path) becomes an <img>; an EXTERNAL https reference is "saved, not
 * displayed" (CSP img-src 'self'); an INVALID legacy text is shown as text; a load failure replaces only the image (capture listener).
 * Keyboard: dialogs are role=dialog aria-modal with focus moved in, Tab kept inside, Escape closing the top-most layer and focus
 * returned to the control that opened it; repaint restores focus to the same data-km-key control.
 * Listeners: attached once per root (mount is idempotent); unmount() removes them.
 * Not here: price / currency (never delivered), Brand (no trusted source: hidden), employee summary (not provided), real batch import
 * (EX07), Delete, Regional / Tax / Supplier writers.
 * R1 (C0-SKU-INTERACTIONS-R1):
 *  - DR06 each multi filter has a choice-search box: it narrows the DISPLAYED choices only; Select All still takes every current
 *    choice of that filter (the controller never sees the search text); chosen values hidden by the search stay chosen.
 *  - DR10 each header cell has a resize handle (role=separator): pointerdown / pointermove / pointerup drag (pointer capture in a
 *    real browser), ArrowLeft / ArrowRight +-10 px on the focused handle, Escape or pointercancel aborts without saving; the width is
 *    saved by stable column key for this page, so every lifecycle table repaints with it; Reset widths keeps filters / units.
 *  - DR12 More Options menu (Reload, Export template, Import preview): opening / closing only changes the screen; Escape or a click
 *    outside closes it (the outside click is then handled normally); a click inside it that is not an item does not close it;
 *    Export needs the read capability, Import preview only appears for admin ('sku.import.preview').
 *  - EX05 export = the whole authorised set (controller exportTemplate); the file is handed to opts.download(name, text) or, in a
 *    browser, a Blob download. EX06 import preview: the admin picks a local .csv; nothing is read when the picker is cancelled; the
 *    preview dialog lists new / update / unchanged / error rows and says that nothing was written. No writer is ever called.
 *  - DA02 the shared Add / Edit form has a Logs tab: server created_at / updated_at of the loaded SKU; an unsaved Add shows none.
 *  - MI1-01 a key whose stored value cannot be converted exactly is flagged; MI1-02 the Handbook detail offers "Add text in another
 *    language" to writers (first language included); MI1-03 a stale rename preview offers "Preview again"; MI1-04 a dialog with an
 *    unknown outcome is locked (inputs disabled) and "Retry save" re-sends the same request.
 */
(function (root) {
  'use strict';
  function formMod() { return root.KMSkuForm || (typeof module === 'object' && module.exports && typeof require === 'function' ? require('./km-sku-form.js') : null); }
  function esc(v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }

  var T = {
    en: {
      details: 'SKU Details', handbook: 'SKU Handbook', search: 'Search SKU / name', searchHb: 'Search SKU / name / Handbook text', allCond: 'All conditions', sortSku: 'SKU', sortName: 'Product name',
      category: 'Category', productLine: 'Product line', lifecycle: 'Lifecycle', series: 'Series', noSeries: '(no series)', selectAll: 'Select all', clearSel: 'Clear', clearFilters: 'Clear filters',
      reload: 'Reload', add: 'Add SKU', importBtn: 'Import', exportBtn: 'Export', signOut: 'Sign out', columns: 'Columns', showAll: 'Display all', resetWidths: 'Reset widths', width: 'width px',
      table: 'Table', cards: 'Cards', units: 'Units', uiLang: 'Interface', copyLang: 'Handbook text language', copyLangNone: '(not chosen)', view: 'View', edit: 'Edit', close: 'Close',
      general: 'General', sales: 'Sales', supplier: 'Supplier', logs: 'Logs', measures: 'Size & weight', save: 'Save', cancel: 'Cancel', clearDraft: 'Clear draft', retrySave: 'Retry save',
      notProvided: 'Not provided', salesNote: 'Price and currency are not available to any role yet (not authorised); nothing is read or sent.', supplierNote: 'Supplier data is not part of this slice.',
      logsNote: 'Only the stored timestamps exist; no author or audit trail is recorded, so none is shown.', createdAt: 'Created', updatedAt: 'Updated', rawRef: 'Raw reference', summary: 'Summary',
      summaryNone: 'Not provided (no reviewed summary source in Dev).', editCopy: 'Edit Handbook text', copyScope: 'Saving changes the text of EVERY SKU in this series for this language:', renameSeries: 'Rename series (all its SKUs)',
      of: 'of', shown: 'shown', matching: 'matching', total: 'authorised SKUs', loadMore: 'Load more', handbookBtn: 'Handbook', image: 'Image', imgNone: 'No image', imgExternal: 'External reference saved; not displayed (only same-origin images are allowed).',
      imgInvalid: 'Stored image reference is not valid; shown as text only.', imgFailed: 'Image could not be loaded.', unknownUnit: 'unknown unit: kept as stored, not converted', convertedFrom: 'stored as',
      aliasOf: 'stored as', unmapped: 'unmapped value', magnetYes: 'Yes', magnetNo: 'No', legacyTag: 'legacy text, kept as one value', running: 'Running needs the inventory baseline (not available in Dev)',
      keep: 'keep', none: 'none', existing: 'existing', newSeries: 'new', ackUnknown: 'I replace the value of unknown unit', unitBlank: 'no unit recorded', legacyKept: 'not changed unless you edit this group', inputUnit: 'Enter kg / cm only',
      draftRestored: 'Your unsaved Add draft was restored.', draftCorrupt: 'A saved draft could not be read; it was not used. Clear draft to remove it.', draftStorage: 'Drafts cannot be stored in this browser.',
      rounded: 'rounded from', small: 'small value: more decimals shown',
      more: 'More options', exportTpl: 'Export status template (all authorised SKUs)', importPreview: 'Import preview (CSV, nothing is saved)', optSearch: 'Search choices',
      resize: 'Resize column', logsUnsaved: 'Not saved yet: a new SKU has no timestamps until it is created.', notExact: 'stored value is not exact in cm / kg: type the value to change this group',
      newLang: 'Add Handbook text in another language', newLangPh: 'language code, e.g. en, zh-TW, ja', newLangBtn: 'Add language', repreview: 'Preview again',
      locked: 'Locked until the earlier save is resolved: Retry save re-sends exactly the same request.', importTitle: 'Import preview', importNote: 'Preview only: nothing was written. Real import is not part of this slice.',
      unresolved: 'An earlier save has an unknown result. Reopen it and press Retry save before starting another change.',
    },
    'zh-TW': {
      details: 'SKU 明細', handbook: 'SKU 手冊', search: '搜尋 SKU／品名', searchHb: '搜尋 SKU／品名／手冊文案', allCond: '全部品況', sortSku: 'SKU', sortName: '品名',
      category: '分類', productLine: '產品線', lifecycle: '生命週期', series: '系列', noSeries: '（無系列）', selectAll: '全選', clearSel: '清除', clearFilters: '清除篩選',
      reload: '重新讀取', add: '新增 SKU', importBtn: '匯入', exportBtn: '匯出', signOut: '登出', columns: '欄位', showAll: '顯示全部', resetWidths: '重設欄寬', width: '寬度 px',
      table: '表格', cards: '卡片', units: '單位', uiLang: '介面語言', copyLang: '手冊文案語言', copyLangNone: '（尚未選擇）', view: '檢視', edit: '編輯', close: '關閉',
      general: '一般', sales: '銷售', supplier: '供應商', logs: '紀錄', measures: '尺寸與重量', save: '儲存', cancel: '取消', clearDraft: '清除草稿', retrySave: '重試儲存',
      notProvided: '未提供', salesNote: '價格與幣別目前沒有任何角色獲授權；不讀取也不送出。', supplierNote: '供應商資料不在本切片。',
      logsNote: '只有系統時間戳；沒有作者或稽核紀錄，因此不顯示。', createdAt: '建立時間', updatedAt: '更新時間', rawRef: '原始參考', summary: '摘要',
      summaryNone: '未提供（Dev 沒有已審摘要來源）。', editCopy: '編輯手冊文案', copyScope: '儲存會改變此系列、此語言所有 SKU 的文案：', renameSeries: '系列更名（影響所有 SKU）',
      of: '／', shown: '筆顯示', matching: '筆符合', total: '筆已授權 SKU', loadMore: '載入更多', handbookBtn: '手冊', image: '圖片', imgNone: '無圖片', imgExternal: '已保存外部參照；不顯示（只允許同源圖片）。',
      imgInvalid: '已存圖片參照無效；只以文字顯示。', imgFailed: '圖片無法載入。', unknownUnit: '未知單位：保留原值，不換算', convertedFrom: '原存',
      aliasOf: '原存', unmapped: '未對應值', magnetYes: '有', magnetNo: '無', legacyTag: '舊文字，保留為單一值', running: 'Running 需要庫存基準（Dev 無）',
      keep: '不變', none: '無', existing: '既有', newSeries: '新增', ackUnknown: '我要以 kg／cm 取代未知單位的值', unitBlank: '未記錄單位', legacyKept: '未修改此組就不會改寫', inputUnit: '只輸入 kg／cm',
      draftRestored: '已恢復你尚未儲存的新增草稿。', draftCorrupt: '已存草稿無法讀取，未使用；可按「清除草稿」移除。', draftStorage: '此瀏覽器無法保存草稿。',
      rounded: '換算自', small: '數值很小：顯示更多小數位',
      more: '更多選項', exportTpl: '匯出狀態樣板（全部已授權 SKU）', importPreview: '匯入預覽（CSV，不會儲存）', optSearch: '搜尋選項',
      resize: '調整欄寬', logsUnsaved: '尚未儲存：新 SKU 建立前沒有時間戳。', notExact: '原值無法精確換成 cm／kg：要修改此組請自行輸入此值',
      newLang: '新增其他語言的手冊文案', newLangPh: '語言代碼，例如 en、zh-TW、ja', newLangBtn: '新增語言', repreview: '重新預覽',
      locked: '先前的儲存結果不明，暫時鎖定：「重試儲存」會送出完全相同的請求。', importTitle: '匯入預覽', importNote: '僅預覽：沒有寫入任何資料。真正匯入不在本切片。',
      unresolved: '先前有一筆儲存結果不明。請重新開啟並按「重試儲存」後，再進行其他變更。',
    },
  };
  var STATE = {
    en: { LOADING: 'Loading…', EMPTY: 'No SKU matches these conditions.', IDLE: 'Press Reload to read SKU data.', SIGNED_OUT: 'Please sign in to view SKU data.', INITIALIZING: 'Checking sign-in…', SIGNING_IN: 'Signing in…',
      REDIRECTING: 'Opening Google sign-in…', COMPLETING_SIGNIN: 'Finishing sign-in…', NOT_PROVISIONED: 'Your account is not set up yet.', FORBIDDEN: 'Your role does not include SKU data.', ACCESS_CHANGED: 'Your access changed. Please sign in again.',
      NOT_FOUND: 'This SKU was not found.', QUARANTINED: 'This SKU has a data problem and is held for review.', AMBIGUOUS: 'More than one Handbook text exists for this language; held for review.', NOT_SET: 'No Handbook text in this language.',
      SERIES_NOT_ASSIGNED: 'This SKU has no series, so it has no Handbook text.', CHANGING: 'SKU data is being updated right now. Try again in a moment.', SOURCE_FAILURE: 'The SKU data source is unavailable. Retry.',
      AUTH_SERVICE_DOWN: 'The sign-in service is unavailable. Retry.', AUTH_CLIENT_ERROR: 'The sign-in client did not answer. Retry or sign in again.', BAD_REQUEST: 'The request was not accepted.', NETWORK: 'Network problem. Retry.',
      BAD_RESPONSE: 'Unexpected answer from the server; nothing is shown.', CHOOSE_LANGUAGE: 'Choose a Handbook text language.', NO_LANGUAGE: 'This series has no Handbook text yet.', STALE: 'The list changed and was reloaded from the first page.',
      BAD_STATE: 'This view could not be updated. Reload the page.', CONFIG_MISSING: 'Dev configuration is missing or invalid; nothing is requested.' },
    'zh-TW': { LOADING: '讀取中…', EMPTY: '沒有符合條件的 SKU。', IDLE: '按「重新讀取」讀取 SKU 資料。', SIGNED_OUT: '請登入後查看 SKU 資料。', INITIALIZING: '確認登入中…', SIGNING_IN: '登入中…',
      REDIRECTING: '開啟 Google 登入…', COMPLETING_SIGNIN: '完成登入中…', NOT_PROVISIONED: '你的帳號尚未設定。', FORBIDDEN: '你的角色不包含 SKU 資料。', ACCESS_CHANGED: '你的權限已變更，請重新登入。',
      NOT_FOUND: '找不到此 SKU。', QUARANTINED: '此 SKU 資料有問題，暫停供審查。', AMBIGUOUS: '此語言有多份手冊文案，暫停供審查。', NOT_SET: '此語言沒有手冊文案。',
      SERIES_NOT_ASSIGNED: '此 SKU 沒有系列，因此沒有手冊文案。', CHANGING: 'SKU 資料正在更新，請稍後再試。', SOURCE_FAILURE: 'SKU 資料來源無法使用，請重試。',
      AUTH_SERVICE_DOWN: '登入服務無法使用，請重試。', AUTH_CLIENT_ERROR: '登入元件沒有回應，請重試或重新登入。', BAD_REQUEST: '請求未被接受。', NETWORK: '網路問題，請重試。',
      BAD_RESPONSE: '伺服器回應異常，不顯示任何資料。', CHOOSE_LANGUAGE: '請選擇手冊文案語言。', NO_LANGUAGE: '此系列尚無手冊文案。', STALE: '清單已變更，已從第一頁重新讀取。',
      BAD_STATE: '畫面無法更新，請重新整理頁面。', CONFIG_MISSING: 'Dev 設定缺少或無效，不發出任何請求。' },
  };
  var OUTCOME = {
    en: { REJECTED: 'Not saved: the server refused it. Nothing was written.', CONFLICT: 'Not saved: someone else updated this record. Close and reopen to see the current values.', NOT_COMMITTED: 'Not saved (nothing was written). You can retry.',
      OUTCOME_UNKNOWN: 'Result unknown: it MAY have been saved. "Retry save" re-sends the SAME request, which the server answers once — it cannot create a second record.', NOTHING_TO_CHANGE: 'Nothing changed.' },
    'zh-TW': { REJECTED: '未儲存：伺服器拒絕，沒有寫入。', CONFLICT: '未儲存：此紀錄已被他人更新。請關閉後重新開啟查看目前值。', NOT_COMMITTED: '未儲存（沒有寫入），可以重試。',
      OUTCOME_UNKNOWN: '結果不明：可能已儲存。按「重試儲存」會送出同一個請求，伺服器只會處理一次，不會建立第二筆。', NOTHING_TO_CHANGE: '沒有變更。' },
  };
  var NOTICE = {
    en: { SKU_SAVED: 'Saved.', SKU_CREATED_SAVED: 'SKU created.', SKU_SAVED_REFRESH_FAILED: 'Saved. Reading the new values failed — use Reload; do not save again.', SKU_CREATED_SAVED_REFRESH_FAILED: 'SKU created. Reading it back failed — use Reload; do not create it again.',
      COPY_SAVED: 'Handbook text saved.', COPY_SAVED_REFRESH_FAILED: 'Handbook text saved. Reading it back failed — choose the language again.', SERIES_RENAMED_SAVED: 'Series renamed.', SERIES_RENAMED_SAVED_REFRESH_FAILED: 'Series renamed. Reading back failed — use Reload.',
      DRAFT_KEPT: 'Draft kept on this device for your account.', DRAFT_NOT_SAVED: 'The draft could not be stored on this device.', WRITE_ACCESS_REMOVED: 'Your edit access was removed; the form was closed.', UPDATED_ELSEWHERE: 'Data changed on the other page; this page was refreshed.',
      LIST_CHANGED: 'The list changed and was reloaded from the first page.', SELECTION_GONE: 'The selected SKU is no longer available.', ACCOUNT_CHANGED: 'The signed-in account changed; all SKU data was cleared.', SERIES_SELECTION_NARROWED: 'Series choices no longer under the chosen categories were removed.',
      WRITE_OUTCOME_STILL_UNKNOWN: 'The earlier save still has an unknown result; it was NOT treated as unsaved. Reopen it and press Retry save.', EDIT_LOCKED_OUTCOME_UNKNOWN: 'This form is locked until the earlier save is resolved (Retry save).',
      UNRESOLVED_WRITE_REOPENED: 'The save with an unknown result was reopened.', UNRESOLVED_WRITE_BLOCKS_CLEAR: 'The draft cannot be cleared while an earlier create has an unknown result.',
      UNRESOLVED_WRITE_SETTLED_REJECTED: 'The earlier save was refused by the server (nothing written).', UNRESOLVED_WRITE_SETTLED_CONFLICT: 'The earlier save was not applied: the record changed.', UNRESOLVED_WRITE_SETTLED_NOT_COMMITTED: 'The earlier save was not written.',
      EXPORT_REFUSED: 'Export refused: the complete authorised SKU set could not be read at one revision; no file was made.', EXPORT_READY: 'Status template exported (all authorised SKUs).', SAVE_IN_PROGRESS_REOPENED: 'The earlier save is still being sent; its dialog was reopened.',
      SAVE_IN_PROGRESS_BLOCKS_CLEAR: 'The draft cannot be cleared while its save is still being sent.', ANOTHER_WRITE_IN_PROGRESS: 'Another save is still being sent or has an unknown result; finish it first.' },
    'zh-TW': { SKU_SAVED: '已儲存。', SKU_CREATED_SAVED: '已建立 SKU。', SKU_SAVED_REFRESH_FAILED: '已儲存。讀回新值失敗，請按重新讀取；不要再儲存一次。', SKU_CREATED_SAVED_REFRESH_FAILED: '已建立 SKU。讀回失敗，請按重新讀取；不要再建立一次。',
      COPY_SAVED: '手冊文案已儲存。', COPY_SAVED_REFRESH_FAILED: '手冊文案已儲存。讀回失敗，請重新選擇語言。', SERIES_RENAMED_SAVED: '系列已更名。', SERIES_RENAMED_SAVED_REFRESH_FAILED: '系列已更名。讀回失敗，請按重新讀取。',
      DRAFT_KEPT: '草稿已保存在此裝置（僅限你的帳號）。', DRAFT_NOT_SAVED: '無法在此裝置保存草稿。', WRITE_ACCESS_REMOVED: '你的編輯權限已移除，表單已關閉。', UPDATED_ELSEWHERE: '另一頁的資料已變更，本頁已更新。',
      LIST_CHANGED: '清單已變更，已從第一頁重新讀取。', SELECTION_GONE: '所選 SKU 已不存在。', ACCOUNT_CHANGED: '登入帳號已變更，已清除所有 SKU 資料。', SERIES_SELECTION_NARROWED: '已移除不屬於所選分類的系列。',
      WRITE_OUTCOME_STILL_UNKNOWN: '先前的儲存結果仍不明，不視為未儲存。請重新開啟並按「重試儲存」。', EDIT_LOCKED_OUTCOME_UNKNOWN: '先前的儲存結果釐清前，此表單鎖定（請按重試儲存）。',
      UNRESOLVED_WRITE_REOPENED: '已重新開啟結果不明的儲存。', UNRESOLVED_WRITE_BLOCKS_CLEAR: '先前的新增結果不明，暫時不能清除草稿。',
      UNRESOLVED_WRITE_SETTLED_REJECTED: '先前的儲存被伺服器拒絕（沒有寫入）。', UNRESOLVED_WRITE_SETTLED_CONFLICT: '先前的儲存未套用：紀錄已變更。', UNRESOLVED_WRITE_SETTLED_NOT_COMMITTED: '先前的儲存沒有寫入。',
      EXPORT_REFUSED: '匯出被拒：無法在同一版本讀到完整的已授權 SKU，沒有產生檔案。', EXPORT_READY: '已匯出狀態樣板（全部已授權 SKU）。', SAVE_IN_PROGRESS_REOPENED: '先前的儲存仍在送出中，已重新開啟該對話框。',
      SAVE_IN_PROGRESS_BLOCKS_CLEAR: '儲存仍在送出中，暫時不能清除草稿。', ANOTHER_WRITE_IN_PROGRESS: '另一筆儲存仍在送出中或結果不明，請先完成它。' },
  };
  var LG = { UPCOMING: 'Upcoming SKU', RUNNING: 'Running in the Market', PHASING_OUT: 'Phasing Out', CLOSURE: 'Closure', UNMAPPED: 'Unmapped', BLANK: '(blank)' };
  var RETRYABLE = { SOURCE_FAILURE: 1, AUTH_SERVICE_DOWN: 1, AUTH_CLIENT_ERROR: 1, NETWORK: 1, CHANGING: 1, BAD_RESPONSE: 1 };
  var NO_DATA = { SIGNED_OUT: 1, INITIALIZING: 1, SIGNING_IN: 1, REDIRECTING: 1, COMPLETING_SIGNIN: 1 };

  function L(v) { return T[v.prefs.uiLang] || T.en; }
  function stateLine(v, st, code, retry) {
    var txt = (STATE[v.prefs.uiLang] || STATE.en)[st] || st;
    return '<div class="km-sku-api-state" role="status" data-km-state="' + esc(st) + '">' + esc(txt) + (code ? ' <span class="km-sku-api-code">(' + esc(code) + ')</span>' : '') +
      (RETRYABLE[st] && retry ? ' <button type="button" class="km-sku-api-btn" data-km-act="retry" data-km-retry="' + esc(retry) + '" data-km-key="retry-' + esc(retry) + '">Retry</button>' : '') +
      (st === 'SIGNED_OUT' || st === 'ACCESS_CHANGED' ? ' <button type="button" class="km-sku-api-btn" data-km-act="signin">Sign in</button>' : '') + '</div>';
  }
  function noticeLine(v, n) { var t = n && ((NOTICE[v.prefs.uiLang] || NOTICE.en)[n]); return t ? '<div class="km-sku-api-notice" role="status" data-km-notice="' + esc(n) + '">' + esc(t) + '</div>' : ''; }
  function dash(v) { return v == null || String(v).trim() === '' ? '--' : esc(v); }

  // ------------------------------------------------------------------ value renderers (pure)
  function lifecycleText(lv) {
    if (!lv || lv.group === 'BLANK') return '--';
    if (lv.group === 'UNMAPPED') return esc(lv.raw) + ' <span class="km-sku-flag" data-km-flag="UNMAPPED">unmapped</span>';
    return esc(lv.canonical) + (lv.alias ? ' <span class="km-sku-flag" data-km-flag="ALIAS" title="stored as ' + esc(lv.raw) + '">' + esc(lv.raw) + '</span>' : '');
  }
  function measureText(U, v, kind, vals, unit) {
    var keys = kind === 'dim' ? ['length', 'width', 'height'] : ['value'];
    if (!vals || keys.every(function (k) { return vals[k] == null || String(vals[k]).trim() === ''; })) return '--';
    var pref = kind === 'dim' ? v.prefs.dim : v.prefs.weight, parts = [], st = 'OK', small = false, conv = false, outUnit = null;
    keys.forEach(function (k) { var d = U.display(kind, vals[k], unit, pref); if (d.state !== 'OK' && d.state !== 'EMPTY') st = d.state; if (d.small) small = true; if (d.converted) conv = true; if (d.unit) outUnit = d.unit; parts.push(d.text == null ? '--' : d.text); });
    var raw = keys.map(function (k) { return vals[k] == null ? '--' : String(vals[k]); }).join(' × ') + (unit ? ' ' + unit : '');
    if (st === 'UNKNOWN_UNIT' || st === 'INVALID') return esc(raw) + ' <span class="km-sku-flag" data-km-flag="' + st + '">' + esc(L(v).unknownUnit) + '</span>';
    return '<span data-km-measure="' + kind + '"' + (conv ? ' title="' + esc(L(v).convertedFrom + ' ' + raw) + '"' : '') + '>' + esc(parts.join(' × ') + ' ' + outUnit) + '</span>' + (small ? ' <span class="km-sku-flag" data-km-flag="SMALL">' + esc(L(v).small) + '</span>' : '');
  }
  function magnetText(v, m) { if (!m || m.raw === null) return '--'; if (m.recognized) return esc(m.value ? L(v).magnetYes : L(v).magnetNo); return esc(m.raw) + ' <span class="km-sku-flag" data-km-flag="MAGNET_UNKNOWN">' + esc(L(v).unmapped) + '</span>'; }
  function tagsText(v, t) { if (!t || !t.tags.length) return '--'; return t.tags.map(function (x) { return '<span class="km-sku-chip"' + (t.legacy ? ' data-km-flag="LEGACY_TAG" title="' + esc(L(v).legacyTag) + '"' : '') + '>' + esc(x) + '</span>'; }).join(' '); }
  function imageBlock(v, img, alt) {
    if (!img || img.kind === 'NONE') return '<span class="km-sku-img-state" data-km-img="NONE">' + esc(L(v).imgNone) + '</span>';
    if (img.kind === 'ASSET') return '<img class="km-sku-img" data-km-img="ASSET" src="' + esc(img.ref) + '" alt="' + esc(alt || '') + '" loading="lazy"><span class="km-sku-img-state" data-km-img-failed hidden>' + esc(L(v).imgFailed) + '</span>';
    if (img.kind === 'EXTERNAL') return '<span class="km-sku-img-state" data-km-img="EXTERNAL">' + esc(L(v).imgExternal) + ' <code>' + esc(img.ref) + '</code></span>';
    return '<span class="km-sku-img-state" data-km-img="INVALID">' + esc(L(v).imgInvalid) + ' <code>' + esc(img.ref) + '</code></span>';
  }
  function seriesText(s) { if (!s || s.seriesId == null) return '--'; return dash(s.name) + (s.mapping === 'CONFLICT' ? ' <span class="km-sku-api-conflict" data-km-flag="CONFLICT">CONFLICT</span>' : ''); }
  function cell(U, v, key, i) {
    switch (key) {
      case 'sku': return dash(i.sku); case 'productName': return dash(i.productName); case 'productNameCn': return dash(i.productNameCn); case 'category': return dash(i.category);
      case 'lifecycle': return lifecycleText(i.lifecycleView); case 'condition': return dash(i.inventoryCondition); case 'series': return seriesText(i.series); case 'pm': return dash(i.productManager);
      case 'itemSize': return measureText(U, v, 'dim', i.item, i.item && i.item.unit); case 'itemWeight': return measureText(U, v, 'weight', i.itemWeight, i.itemWeight && i.itemWeight.unit);
      case 'image': return i.image ? esc(i.image.kind) : '--'; case 'updatedAt': return dash(i.updatedAt);
    }
    return '--';
  }
  var COL_LABEL = { sku: 'SKU', productName: 'Product name', productNameCn: '中文品名', category: 'Category', lifecycle: 'Lifecycle', condition: 'Condition', series: 'Series', pm: 'PM', itemSize: 'Item size', itemWeight: 'Item weight', image: 'Image', updatedAt: 'Updated' };

  // ------------------------------------------------------------------ toolbar / filters
  function multi(v, key, label, choices, ui) {
    var chosen = v.query[key], fo = v.filterOptions, n = chosen.length;
    var term = ui && ui.optSearch && typeof ui.optSearch[key] === 'string' ? ui.optSearch[key].trim().toLowerCase() : '';
    var shown = term ? choices.filter(function (c) { return String(c.label).toLowerCase().indexOf(term) >= 0; }) : choices;   // DR06: display only
    var head = '<summary class="skuf-trigger" data-km-key="sum-' + key + '"><span class="skuf-trigger__label">' + esc(label) + (n ? ' (' + n + ')' : '') + (fo.status !== 'READY' ? ' …' : '') + '</span><span class="skuf-trigger__icon" aria-hidden="true">&#9662;</span></summary>';
    var search = fo.status === 'READY' ? '<input type="search" class="km-sku-optsearch" data-km-optsearch="' + key + '" data-km-key="os-' + key + '" value="' + esc(ui && ui.optSearch && ui.optSearch[key] || '') + '" placeholder="' + esc(L(v).optSearch) + '" aria-label="' + esc(label + ' ' + L(v).optSearch) + '"> <span class="km-sku-count" data-km-optshown="' + key + '">' + esc(shown.length) + '/' + esc(choices.length) + '</span>' : '';
    var body = fo.status !== 'READY' ? '<div class="km-sku-api-state--inline">' + esc(fo.status) + '</div>' : shown.map(function (c) {
      var on = chosen.some(function (x) { return x === c.value || (x !== null && c.value !== null && String(x).toLowerCase() === String(c.value).toLowerCase()); });
      var id = key + ':' + (c.value === null ? '__none__' : c.value);
      return '<label class="km-sku-check"><input type="checkbox" data-km-multi="' + key + '" data-km-value="' + esc(c.value === null ? '__none__' : c.value) + '" data-km-key="' + esc(id) + '"' + (on ? ' checked' : '') + (c.disabled ? ' disabled' : '') + '> ' + esc(c.label) + ' <span class="km-sku-count">' + esc(c.count) + '</span></label>';
    }).join('');
    // a chosen value the current choices no longer carry stays visible (never silently dropped)
    chosen.forEach(function (x) { if (!choices.some(function (c) { return c.value === x || (x !== null && c.value !== null && String(x).toLowerCase() === String(c.value).toLowerCase()); })) body += '<label class="km-sku-check" data-km-missing="1"><input type="checkbox" data-km-multi="' + key + '" data-km-value="' + esc(x === null ? '__none__' : x) + '" checked> ' + esc(x === null ? '(none)' : x) + ' (not in current data)</label>'; });
    return '<details class="km-sku-multi skuf-multi" data-km-filter="' + key + '">' + head + '<div class="km-sku-multi__body skuf-panel">' + search + '<div class="skuf-tools"><button type="button" class="km-sku-api-btn skuf-link" data-km-act="select-all" data-km-k="' + key + '">' + esc(L(v).selectAll) + '</button> <button type="button" class="km-sku-api-btn skuf-link" data-km-act="select-none" data-km-k="' + key + '">' + esc(L(v).clearSel) + '</button></div><div class="skuf-list">' + body + '</div></div></details>';
  }
  function moreMenu(v, ui) {
    var t = L(v), open = !!(ui && ui.moreOpen), c = v.capabilities;
    var items = '<button type="button" role="menuitem" class="km-sku-api-btn" data-km-act="reload" data-km-key="mi-reload">' + esc(t.reload) + '</button>' +
      (c.canExport ? '<button type="button" role="menuitem" class="km-sku-api-btn" data-km-act="export" data-km-key="mi-export">' + esc(t.exportTpl) + '</button>' : '') +
      (c.canImportPreview ? '<label class="km-sku-api-btn" role="menuitem" data-km-key="mi-import">' + esc(t.importPreview) + ' <input type="file" accept=".csv,text/csv" data-km-import-file="1" data-km-key="import-file"></label>' : '');
    return '<span class="km-sku-more more-options-dropdown" data-km-more="1"><button type="button" class="km-sku-api-btn btn-more-options" data-km-act="more-options" data-km-key="more-options" aria-haspopup="menu" aria-expanded="' + open + '">' + esc(t.more) + '</button>' +
      (open ? '<div class="km-sku-menu more-options-panel" role="menu" data-km-menu="more" aria-label="' + esc(t.more) + '">' + items + '</div>' : '') + '</span>';
  }
  function uiLanguages(v, handbook) {
    var tag = handbook ? 'div' : 'span';
    return '<' + tag + ' class="' + (handbook ? 'skuh-lang-toggle' : 'km-sku-group') + '" role="group" aria-label="' + esc(L(v).uiLang) + '">' + ['en', 'zh-TW'].map(function (l) {
      return '<button type="button" class="km-sku-api-btn' + (handbook ? ' skuh-lang-btn' + (v.prefs.uiLang === l ? ' is-active' : '') : '') + '" data-km-act="ui-lang" data-km-l="' + l + '" aria-pressed="' + (v.prefs.uiLang === l) + '">' + (l === 'en' ? 'EN' : '中文') + '</button>';
    }).join('') + '</' + tag + '>';
  }
  function toolbar(U, v, ui) {
    var t = L(v), fo = v.filterOptions, hb = v.page === 'handbook';
    var cats = fo.category.map(function (o) { return { value: o.value, label: o.value, count: o.count, disabled: !o.usable }; });
    var lgs = fo.lifecycleGroups.map(function (g) { return { value: g.group, label: (LG[g.group] || g.group) + (g.raws.length > 1 || (g.raws[0] && g.canonical && g.raws[0].value !== g.canonical) ? ' [' + g.raws.map(function (r) { return r.value; }).join(', ') + ']' : ''), count: g.count }; });
    var sers = fo.series.map(function (sx) { return { value: sx.seriesId, label: (sx.name || sx.seriesId) + (sx.mapping === 'CONFLICT' ? ' ⚠' : ''), count: sx.count }; }).concat(fo.noSeries ? [{ value: null, label: t.noSeries, count: fo.noSeries }] : []);
    var any = v.query.q || v.query.categories.length || v.query.lifecycleGroups.length || v.query.seriesIds.length || v.query.inventory_condition;
    var category = multi(v, 'categories', hb ? t.productLine : t.category, cats, ui), series = multi(v, 'seriesIds', t.series, sers, ui), lifecycle = multi(v, 'lifecycleGroups', t.lifecycle, lgs, ui);
    var search = '<input type="search" class="sku-search" data-km-input="q" data-km-key="q" value="' + esc(v.query.q || '') + '" placeholder="' + esc(hb ? t.searchHb : t.search) + '" aria-label="' + esc(hb ? t.searchHb : t.search) + '">';
    var copyLang = hb ? '<select class="km-sku-api-select" data-km-input="contentLanguage" data-km-key="clang" aria-label="' + esc(t.copyLang) + '"><option value="">' + esc(t.copyLang + ' ' + t.copyLangNone) + '</option>' +
      ['en', 'zh-TW', 'ja'].map(function (l) { return '<option value="' + l + '"' + (v.query.contentLanguage === l ? ' selected' : '') + '>' + l + '</option>'; }).join('') + '</select>' : '';
    var condition = '<select class="km-sku-api-select" data-km-input="inventory_condition" data-km-key="cond" aria-label="Condition"><option value="">' + esc(t.allCond) + '</option>' + ['NEW', 'LIKE_NEW'].map(function (c) { return '<option value="' + c + '"' + (v.query.inventory_condition === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select>';
    var sort = '<select class="km-sku-api-select" data-km-input="sort" data-km-key="sort" aria-label="Sort"><option value="sku"' + (v.query.sort === 'sku' ? ' selected' : '') + '>' + esc(t.sortSku) + '</option><option value="product_name"' + (v.query.sort === 'product_name' ? ' selected' : '') + '>' + esc(t.sortName) + '</option></select>';
    var clear = '<button type="button" class="km-sku-api-btn" data-km-act="clear" data-km-key="clear"' + (any ? '' : ' disabled') + '>' + esc(t.clearFilters) + '</button>';
    function hbFilter(label, control) { return '<div class="skuh-filter"><span class="km-sku-filter-label">' + esc(label) + '</span><div class="skuh-filter-mount">' + control + '</div></div>'; }
    var filters = hb ? '<div class="skuh-filters">' + hbFilter(t.productLine, category) + hbFilter(t.series, series) + hbFilter(t.lifecycle, lifecycle) + hbFilter(t.search, search) + hbFilter(t.copyLang, copyLang) + hbFilter(t.allCond, condition) + hbFilter('Sort', sort) + clear + '</div>' :
      '<div class="sku-toolbar__filters">' + category + series + search + '</div><div class="sku-toolbar__filters km-sku-secondary-filters">' + lifecycle + condition + sort + clear + '</div>';
    var units = '<details class="km-sku-multi km-sku-preferences" data-km-preferences="units"><summary data-km-key="sum-units">' + esc(t.units) + '</summary><div class="km-sku-multi__body"><span class="km-sku-group" role="group" aria-label="' + esc(t.units) + '">' + ['cm', 'in'].map(function (u) { return '<button type="button" class="km-sku-api-btn" data-km-act="unit-dim" data-km-u="' + u + '" aria-pressed="' + (v.prefs.dim === u) + '">' + u + '</button>'; }).join('') +
        ['kg', 'g', 'lb'].map(function (u) { return '<button type="button" class="km-sku-api-btn" data-km-act="unit-weight" data-km-u="' + u + '" aria-pressed="' + (v.prefs.weight === u) + '">' + u + '</button>'; }).join('') + '</span>' +
      (hb ? '' : uiLanguages(v, false)) + '</div></details>';
    var actions = '<div class="sku-toolbar__actions km-sku-page-actions">' + units +
      '<span class="km-sku-group" role="group" aria-label="view">' + [['table', t.table], ['cards', t.cards]].map(function (x) { return '<button type="button" class="km-sku-api-btn" data-km-act="view" data-km-v="' + x[0] + '" aria-pressed="' + (v.view === x[0]) + '">' + esc(x[1]) + '</button>'; }).join('') + '</span>' +
      columnsMenu(v) +
      '<button type="button" class="km-sku-api-btn" data-km-act="reload" data-km-key="reload">' + esc(t.reload) + '</button>' +
      (v.capabilities.canAdd ? '<button type="button" class="btn-add-sku" data-km-act="add" data-km-key="add">' + esc(t.add) + '</button>' : '') +
      moreMenu(v, ui) +
      '<button type="button" class="km-sku-api-btn" data-km-act="signout">' + esc(t.signOut) + '</button>' + (v.prefs.persisted === false && v.prefs.account ? ' <span class="km-sku-flag" data-km-flag="PREFS_NOT_PERSISTED">prefs: this page only</span>' : '') + '</div>';
    return hb ? filters + actions : '<div class="sku-toolbar km-sku-api-toolbar">' + filters + actions + '</div>';
  }
  function columnsMenu(v) {
    var t = L(v);
    return '<details class="km-sku-multi display-dropdown" data-km-columns="1"><summary class="btn-display" data-km-key="sum-cols" aria-label="' + esc(t.columns) + '">' + (v.prefs.uiLang === 'en' ? 'Display' : '顯示') + '</summary><div class="km-sku-multi__body display-panel">' +
      '<button type="button" class="km-sku-api-btn" data-km-act="cols-all">' + esc(t.showAll) + '</button> <button type="button" class="km-sku-api-btn" data-km-act="cols-reset">' + esc(t.resetWidths) + '</button>' +
      v.columns.map(function (c) {
        return '<div class="km-sku-colrow"><label class="km-sku-check"><input type="checkbox" data-km-col="' + c.key + '" data-km-key="col-' + c.key + '"' + (c.visible ? ' checked' : '') + (c.fixed ? ' disabled' : '') + '> ' + esc(COL_LABEL[c.key]) + '</label>' +
          ' <input type="number" min="60" max="600" step="10" class="km-sku-width" data-km-width-input="' + c.key + '" data-km-key="w-' + c.key + '" value="' + esc(c.width == null ? '' : c.width) + '" aria-label="' + esc(COL_LABEL[c.key] + ' ' + t.width) + '"></div>';
      }).join('') + '</div></details>';
  }

  // ------------------------------------------------------------------ list / cards
  function table(U, v, items) {
    var cols = v.columns.filter(function (c) { return c.visible; }), act = v.page === 'handbook' ? 'open' : 'select';
    return '<div class="dual-layer-table km-sku-semantic-table"><div class="km-sku-api-scroll" data-km-scroll="list"><table class="km-sku-api-table"><thead><tr>' + cols.map(function (c) { return '<th data-km-colkey="' + c.key + '"' + (c.width ? ' data-km-width="' + c.width + '"' : '') + (c.fixed ? ' class="km-sku-fixed"' : '') + '>' + esc(COL_LABEL[c.key]) + '<span class="km-sku-resize" role="separator" aria-orientation="vertical" tabindex="0" data-km-resize="' + c.key + '" data-km-key="rs-' + c.key + '" aria-label="' + esc(L(v).resize + ' ' + COL_LABEL[c.key]) + '"' + (c.width ? ' aria-valuenow="' + c.width + '"' : '') + '></span></th>'; }).join('') + '<th></th></tr></thead><tbody>' +
      items.map(function (i) {   // DR08: a click anywhere on the row selects by sku_id; DE02: double-click on the SKU cell = the same Edit entry (writers only)
        return '<tr data-km-sku="' + esc(i.skuId) + '" data-km-act="' + act + '" data-km-id="' + esc(i.skuId) + '"' + (v.selected === i.skuId ? ' class="is-selected" aria-selected="true"' : '') + '>' + cols.map(function (c) { return '<td' + (c.fixed ? ' class="km-sku-fixed"' : '') + (c.key === 'sku' && act === 'select' && v.capabilities.canEdit ? ' data-km-dbl="edit"' : '') + '>' + cell(U, v, c.key, i) + '</td>'; }).join('') +
          '<td><button type="button" class="km-sku-api-btn" data-km-act="' + act + '" data-km-id="' + esc(i.skuId) + '" data-km-key="open-' + esc(i.skuId) + '">' + esc(act === 'open' ? L(v).handbookBtn : L(v).view) + '</button></td></tr>';
      }).join('') + '</tbody></table></div></div>';
  }
  function cards(U, v, items) {
    var act = v.page === 'handbook' ? 'open' : 'select';
    var hb = v.page === 'handbook';
    return '<div class="km-sku-cards' + (hb ? ' skuh-card-grid' : '') + '" data-km-cards="1">' + items.map(function (i) {
      return '<article class="km-sku-card' + (hb ? ' skuh-card' : '') + '" data-km-sku="' + esc(i.skuId) + '"><div class="km-sku-card__img' + (hb ? ' skuh-card-img' : '') + '">' + imageBlock(v, i.image, i.productName) + '</div><div class="' + (hb ? 'skuh-card-body' : 'km-sku-card-body') + '"><h3 class="' + (hb ? 'skuh-card-name' : 'km-sku-card-name') + '">' + dash(i.productName) + '</h3><p class="km-sku-card__sku' + (hb ? ' skuh-card-sku' : '') + '">' + dash(i.sku) + '</p>' +
        '<p>' + lifecycleText(i.lifecycleView) + ' · ' + dash(i.category) + '</p><p>' + seriesText(i.series) + '</p>' +
        '<button type="button" class="km-sku-api-btn" data-km-act="' + act + '" data-km-id="' + esc(i.skuId) + '" data-km-key="open-' + esc(i.skuId) + '">' + esc(act === 'open' ? L(v).handbookBtn : L(v).view) + '</button></div></article>';
    }).join('') + '</div>';
  }
  // DR02 / HB05 / HB08: rows grouped by lifecycle GROUP in the four official groups (EOL rows sit in Phasing Out under their raw
  // value), then Unmapped / blank; order inside a group = the server's natural order. Collapsing is display state of this page
  // only. Counts: rows shown (loaded, filtered) and, from the filter choices, the whole authorised set of that group.
  var GROUP_ORDER = ['UPCOMING', 'RUNNING', 'PHASING_OUT', 'CLOSURE', 'UNMAPPED', 'BLANK'];
  function groupedList(U, v, ui) {
    var collapsed = (ui && ui.collapsed) || {}, t = L(v), all = {};
    v.filterOptions.lifecycleGroups.forEach(function (g) { all[g.group] = g.count; });
    return GROUP_ORDER.map(function (g) {
      var items = v.items.filter(function (i) { return (i.lifecycleView ? i.lifecycleView.group : 'UNMAPPED') === g; });
      if (!items.length) return '';
      var closed = !!collapsed[g];
      var hb = v.page === 'handbook';
      return '<section class="km-sku-lgroup ' + (hb ? 'skuh-lifecycle-group' : 'sku-lifecycle-section') + '" data-km-group="' + g + '"><h3 class="km-sku-lgroup__head ' + (hb ? 'skuh-lifecycle-title' : 'sku-section-header') + '"><button type="button" class="km-sku-api-btn" data-km-act="group-toggle" data-km-g="' + g + '" data-km-key="grp-' + g + '" aria-expanded="' + !closed + '"><span class="' + (hb ? 'skuh-arrow' : 'arrow') + '" aria-hidden="true">&#9660;</span>' + esc(LG[g] || g) + '</button> <span class="km-sku-count' + (hb ? ' skuh-count' : '') + '" data-km-group-count="' + items.length + '">' + esc(items.length) + ' ' + esc(t.shown) + (all[g] != null ? ' · ' + esc(all[g]) + ' ' + esc(t.total) : '') + '</span></h3>' +
        (closed ? '' : '<div class="' + (hb ? 'skuh-lifecycle-content' : 'km-sku-lifecycle-content') + '">' + (v.view === 'cards' ? cards(U, v, items) : table(U, v, items)) + '</div>') + '</section>';
    }).join('');
  }
  function listPart(U, v, ui) {
    var t = L(v), h = toolbar(U, v, ui);
    var fo = v.filterOptions;
    if (fo.status === 'ERROR' || fo.status === 'STALE') h += '<div class="km-sku-api-state km-sku-api-state--inline" role="status" data-km-options-error="' + esc(fo.status) + '">Filter choices ' + (fo.status === 'STALE' ? 'do not match the list shown' : 'could not be loaded') + (fo.error && fo.error.code ? ' (' + esc(fo.error.code) + ')' : '') + ' <button type="button" class="km-sku-api-btn" data-km-act="retry" data-km-retry="options">Retry</button></div>';
    h += noticeLine(v, v.session && v.session.notice) + noticeLine(v, v.notice);
    if (v.unresolved && !v.unresolved.onScreen) h += '<div class="km-sku-api-state" role="alert" data-km-unresolved="' + esc(v.unresolved.kind) + '">' + esc(t.unresolved) + '</div>';
    if (v.phase === 'ERROR') h += stateLine(v, v.error.state, v.error.code, 'list');
    else if (v.phase !== 'READY') h += stateLine(v, v.phase);
    else if (v.error) h += stateLine(v, v.error.state, v.error.code, v.failed === 'more' ? 'more' : null);
    if (v.phase === 'READY' || v.phase === 'EMPTY') h += '<div class="km-sku-count-line" data-km-count="' + esc(v.items.length) + '">' + esc(v.items.length) + ' ' + esc(t.of) + ' ' + esc(v.totalMatching) + ' ' + esc(t.matching) + (fo.total != null ? ' · ' + esc(fo.total) + ' ' + esc(t.total) : '') + '</div>';
    if (v.items.length) h += groupedList(U, v, ui);
    var qn = Array.isArray(v.quarantined) ? v.quarantined.length : 0;
    if (qn) h += '<div class="km-sku-api-quarantine" data-km-quarantined="' + qn + '">' + qn + ' record(s) held for data review are not listed.</div>';
    if (v.hasMore) h += '<button type="button" class="km-sku-api-btn" data-km-act="more" data-km-key="more">' + esc(t.loadMore) + '</button>';
    return h;
  }

  // ------------------------------------------------------------------ detail dialog (4 tabs)
  function dialog(id, label, inner, handbook) { return '<div class="km-sku-overlay' + (handbook ? ' skuh-modal-overlay is-open' : '') + '" data-km-overlay="' + id + '"><div class="km-sku-dialog' + (handbook ? ' skuh-modal' : '') + '" role="dialog" aria-modal="true" aria-label="' + esc(label) + '" data-km-dialog="' + id + '" tabindex="-1">' + inner + '</div></div>'; }
  function tabs(v, id, names, current) { return '<div class="km-sku-tabs" role="tablist">' + names.map(function (n) { return '<button type="button" role="tab" class="km-sku-api-btn" data-km-act="tab" data-km-dlg="' + id + '" data-km-tab="' + n + '" aria-selected="' + (current === n) + '" data-km-key="tab-' + id + '-' + n + '">' + esc(L(v)[n]) + '</button>'; }).join('') + '</div>'; }
  function detailDialog(U, v, tab) {
    var d = v.detail; if (!d) return '';
    var t = L(v), close = '<button type="button" class="km-sku-api-btn km-sku-close" data-km-act="close-detail" data-km-key="close-detail" aria-label="' + esc(t.close) + '">×</button>';
    if (d.state !== 'READY') return dialog('detail', t.view, close + stateLine(v, d.state === 'LOADING' ? 'LOADING' : d.state, d.code, 'detail') + (d.reasons ? '<ul>' + d.reasons.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul>' : ''));
    var i = d.item, cur = tab || 'general', body = '';
    if (cur === 'general') {
      var rows = [['SKU', dash(i.sku)], ['Product name', dash(i.productName)], ['中文品名', dash(i.productNameCn)], ['Category', dash(i.category)], ['Lifecycle', lifecycleText(i.lifecycleView)], ['Condition', dash(i.inventoryCondition)],
        ['Series', seriesText(i.series)], ['Product manager', dash(i.productManager)], ['GS1', dash(i.gs1 && i.gs1.code) + (i.gs1 && i.gs1.type ? ' (' + esc(i.gs1.type) + ')' : '')],
        ['Item size', measureText(U, v, 'dim', i.item, i.item && i.item.unit)], ['Item size (2nd set)', measureText(U, v, 'dim', i.item2, i.item2 && i.item2.unit)], ['Item weight', measureText(U, v, 'weight', i.itemWeight, i.itemWeight && i.itemWeight.unit)],
        ['Package size', measureText(U, v, 'dim', i.package, i.package && i.package.unit)], ['Package weight', measureText(U, v, 'weight', i.packageWeight, i.packageWeight && i.packageWeight.unit)],
        ['Carton size', measureText(U, v, 'dim', i.carton, i.carton && i.carton.unit)], ['Carton weight', measureText(U, v, 'weight', i.cartonWeight, i.cartonWeight && i.cartonWeight.unit)], ['Units per carton', dash(i.unitsPerCarton)],
        ['Material', tagsText(v, i.materialTags)], ['Product use', tagsText(v, i.productUseTags)], ['Battery', dash(i.batteryType)], ['Magnet', magnetText(v, i.magnet)], [t.image, imageBlock(v, i.image, i.productName)]];
      body = '<dl class="km-sku-api-detail" data-km-revision="' + esc(d.revision) + '">' + rows.map(function (r) { return '<dt>' + esc(r[0]) + '</dt><dd>' + r[1] + '</dd>'; }).join('') + '</dl>';
    } else if (cur === 'sales') body = '<p data-km-placeholder="sales">' + esc(t.notProvided) + ' — ' + esc(t.salesNote) + '</p>';
    else if (cur === 'supplier') body = '<p data-km-placeholder="supplier">' + esc(t.notProvided) + ' — ' + esc(t.supplierNote) + '</p>';
    else body = '<dl class="km-sku-api-detail" data-km-logs="1"><dt>' + esc(t.createdAt) + '</dt><dd>' + dash(i.createdAt) + '</dd><dt>' + esc(t.updatedAt) + '</dt><dd>' + dash(i.updatedAt) + '</dd></dl><p>' + esc(t.logsNote) + '</p>';
    var acts = (v.capabilities.canEdit ? '<button type="button" class="km-sku-api-btn" data-km-act="edit" data-km-key="edit">' + esc(t.edit) + '</button>' : '') +
      (v.capabilities.canRenameSeries && i.series && i.series.seriesId ? ' <button type="button" class="km-sku-api-btn" data-km-act="rename" data-km-sid="' + esc(i.series.seriesId) + '" data-km-key="rename">' + esc(t.renameSeries) + '</button>' : '');
    return dialog('detail', i.sku || t.view, close + '<h3>' + dash(i.sku) + ' — ' + dash(i.productName) + '</h3>' + tabs(v, 'detail', ['general', 'sales', 'supplier', 'logs'], cur) + '<div class="km-sku-tabpanel" role="tabpanel">' + body + '</div><div class="km-sku-footer">' + acts + '</div>');
  }

  // ------------------------------------------------------------------ editor dialog
  function fieldInput(name, label, value, opts) {
    return '<label class="km-sku-field" data-km-fieldwrap="' + name + '"><span>' + esc(label) + '</span><input type="text" data-km-field="' + name + '" data-km-key="f-' + name + '" value="' + esc(value) + '"' + (opts && opts.disabled ? ' disabled' : '') + '></label>';
  }
  function selectInput(name, label, value, choices) {
    return '<label class="km-sku-field" data-km-fieldwrap="' + name + '"><span>' + esc(label) + '</span><select data-km-field="' + name + '" data-km-key="f-' + name + '">' + choices.map(function (c) { return '<option value="' + esc(c[0]) + '"' + (value === c[0] ? ' selected' : '') + (c[2] ? ' disabled' : '') + '>' + esc(c[1]) + '</option>'; }).join('') + '</select></label>';
  }
  function editorDialog(U, v, tab, seriesOptions) {
    var e = v.editor; if (!e) return '';
    var t = L(v), f = e.form, cur = tab || 'general', body = '';
    var F = formMod();
    if (cur === 'general') {
      body = (f.mode === 'create' ? fieldInput('sku', 'SKU *', f.fields.sku) + selectInput('inventory_condition', 'Condition *', f.fields.inventory_condition, [['', '—'], ['NEW', 'NEW'], ['LIKE_NEW', 'LIKE_NEW']]) : '<p>SKU: ' + esc(f.fields.sku || '') + '</p>') +
        fieldInput('product_name', 'Product name', f.fields.product_name) + fieldInput('product_name_cn', '中文品名', f.fields.product_name_cn) + fieldInput('category', 'Category', f.fields.category) + fieldInput('product_manager', 'Product manager', f.fields.product_manager) +
        selectInput('lifecycle', 'Lifecycle', f.lifecycle.value, [['', f.mode === 'edit' ? t.keep + (f.lifecycle.original ? ' (' + f.lifecycle.original + ')' : '') : '—']].concat(F.LIFECYCLES.map(function (l) { return [l, l + (l === 'Running in the Market' && f.lifecycle.group !== 'RUNNING' ? ' — ' + t.running : ''), l === 'Running in the Market' && f.lifecycle.group !== 'RUNNING']; }))) +
        '<fieldset class="km-sku-field" data-km-fieldwrap="series"><legend>' + esc(t.series) + '</legend>' + ['keep', 'existing', 'new', 'none'].map(function (m) { return '<label><input type="radio" name="km-series-mode" data-km-series-mode="' + m + '" data-km-key="sm-' + m + '"' + (f.series.mode === m ? ' checked' : '') + '> ' + esc(t[m === 'new' ? 'newSeries' : m]) + '</label>'; }).join(' ') +
        (f.series.mode === 'existing' ? '<select data-km-series-id data-km-key="series-id"><option value="">—</option>' + seriesOptions.map(function (s) { return '<option value="' + esc(s.seriesId) + '"' + (f.series.seriesId === s.seriesId ? ' selected' : '') + '>' + esc(s.name || s.seriesId) + '</option>'; }).join('') + '</select>' : '') +
        (f.series.mode === 'new' ? '<input type="text" data-km-series-name data-km-key="series-name" value="' + esc(f.series.name || '') + '">' : '') + '</fieldset>' +
        fieldInput('gs1_code', 'GS1 code', f.fields.gs1_code) + selectInput('gs1_type', 'GS1 type', f.fields.gs1_type, [['', '—'], ['UPC', 'UPC'], ['EAN', 'EAN'], ['GTIN', 'GTIN']]) +
        selectInput('battery_type', 'Battery', f.fields.battery_type, [['', '—'], ['no_battery', 'no_battery'], ['alkaline_battery', 'alkaline_battery'], ['lithium_battery', 'lithium_battery']]) +
        selectInput('magnet', 'Magnet', f.magnet.value, [['', f.mode === 'edit' ? t.keep + (f.magnet.raw !== null ? ' (' + f.magnet.raw + ')' : '') : '—'], ['true', t.magnetYes], ['false', t.magnetNo]]) +
        ['material', 'product_use'].map(function (k) { var tg = f.tags[k]; return '<div class="km-sku-field" data-km-fieldwrap="' + k + '"><span>' + esc(k) + '</span> ' + tg.list.map(function (x, n) { return '<span class="km-sku-chip"' + (tg.legacy ? ' data-km-flag="LEGACY_TAG"' : '') + '>' + esc(x) + ' <button type="button" class="km-sku-api-btn" data-km-act="tag-remove" data-km-tag="' + k + '" data-km-n="' + n + '" aria-label="remove">×</button></span>'; }).join(' ') + ' <input type="text" data-km-tag-input="' + k + '" data-km-key="tag-' + k + '" placeholder="Enter / comma"></div>'; }).join('') +
        fieldInput('image_url', 'Image reference (/assets/sku-images/… or https://…)', f.fields.image_url) + fieldInput('units_per_carton', 'Units per carton', f.fields.units_per_carton);
    } else if (cur === 'measures') {
      body = '<p class="km-sku-hint">' + esc(t.inputUnit) + '</p>' + Object.keys(f.measures).map(function (g) {
        var m = f.measures[g], isDim = !!F.SIZE[g];
        return '<fieldset class="km-sku-field" data-km-fieldwrap="' + g + '"><legend>' + esc(g) + ' (' + (isDim ? 'cm' : 'kg') + ')</legend>' + Object.keys(m.values).map(function (k) {
          var ki = m.keys && m.keys[k], inexact = ki && ki.present && !ki.exact && !(m.touched && m.touched[k]);
          return '<label><span>' + esc(k) + '</span><input type="text" inputmode="decimal" data-km-measure-input="' + g + '" data-km-mk="' + k + '" data-km-key="m-' + g + '-' + k + '" value="' + esc(m.values[k]) + '"' + ((m.state === 'UNKNOWN_UNIT' && !m.ack) || e.locked ? ' disabled' : '') + '>' + (inexact ? ' <span class="km-sku-flag" data-km-flag="NOT_EXACT" data-km-notexact="' + g + '.' + k + '">' + esc(t.notExact) + '</span>' : '') + '</label>';
        }).join('') + (m.legacy && m.state !== 'UNKNOWN_UNIT' ? '<span class="km-sku-flag" data-km-flag="LEGACY_UNIT">' + esc(t.convertedFrom + ' ' + m.storedUnit + (m.exact ? '' : ' · ' + t.rounded + ' ' + m.storedUnit) + ' — ' + t.legacyKept) + '</span>' : '') +
          (m.state === 'UNKNOWN_UNIT' ? '<label class="km-sku-flag" data-km-flag="UNKNOWN_UNIT"><input type="checkbox" data-km-ack="' + g + '"' + (m.ack ? ' checked' : '') + '> ' + esc(t.ackUnknown) + (m.storedUnit === null ? ' (' + esc(t.unitBlank) + ')' : ' (' + esc(m.storedUnit) + ')') + '</label>' : '') +
          (m.state === 'BELOW_RESOLUTION' ? '<span class="km-sku-flag" data-km-flag="BELOW_RESOLUTION">below 0.0001 — not representable; enter a value or leave unchanged</span>' : '') + '</fieldset>';
      }).join('');
    } else if (cur === 'sales') body = '<p data-km-placeholder="sales">' + esc(t.notProvided) + ' — ' + esc(t.salesNote) + '</p>';
    else if (cur === 'logs') body = f.mode === 'create' || !f.meta || (!f.meta.createdAt && !f.meta.updatedAt) ? '<p data-km-logs="unsaved">' + esc(f.mode === 'create' ? t.logsUnsaved : t.notProvided) + '</p>' :
      '<dl class="km-sku-api-detail" data-km-logs="stored"><dt>' + esc(t.createdAt) + '</dt><dd>' + dash(f.meta.createdAt) + '</dd><dt>' + esc(t.updatedAt) + '</dt><dd>' + dash(f.meta.updatedAt) + '</dd></dl><p>' + esc(t.logsNote) + '</p>';
    else body = '<p data-km-placeholder="supplier">' + esc(t.notProvided) + ' — ' + esc(t.supplierNote) + '</p>';
    if (e.locked) body = '<div class="km-sku-api-notice" data-km-locked="editor">' + esc(t.locked) + '</div><fieldset disabled data-km-locked-fields="1">' + body + '</fieldset>';
    var oc = e.outcome, outcome = oc ? '<div class="km-sku-api-state" role="alert" data-km-outcome="' + esc(oc.state) + '">' + esc((OUTCOME[v.prefs.uiLang] || OUTCOME.en)[oc.code === 'NOTHING_TO_CHANGE' ? 'NOTHING_TO_CHANGE' : oc.state] || oc.state) + (oc.code ? ' <span class="km-sku-api-code">(' + esc(oc.code) + ')</span>' : '') + '</div>' : '';
    var probs = e.problems.length ? '<ul class="km-sku-problems" role="alert">' + e.problems.map(function (p) { return '<li data-km-problem="' + esc(p.field) + '"><button type="button" class="km-sku-api-btn" data-km-act="goto-problem" data-km-field-target="' + esc(p.field) + '">' + esc(p.field) + '</button>: ' + esc(p.code) + '</li>'; }).join('') + '</ul>' : '';
    var draft = e.draft ? (e.draft.state === 'RESTORED' ? '<div class="km-sku-api-notice">' + esc(t.draftRestored) + '</div>' : e.draft.state === 'CORRUPT' ? '<div class="km-sku-api-notice">' + esc(t.draftCorrupt) + '</div>' : e.draft.state === 'STORAGE_REFUSED' ? '<div class="km-sku-api-notice">' + esc(t.draftStorage) + '</div>' : '') : '';
    var footer = '<div class="km-sku-footer"><button type="button" class="km-sku-api-btn" data-km-act="save" data-km-key="save"' + (e.saving ? ' disabled' : '') + '>' + esc(oc && oc.state === 'OUTCOME_UNKNOWN' ? t.retrySave : t.save) + '</button> <button type="button" class="km-sku-api-btn" data-km-act="cancel-edit" data-km-key="cancel-edit">' + esc(t.cancel) + '</button>' +
      (f.mode === 'create' && !e.locked && !e.saving ? ' <button type="button" class="km-sku-api-btn" data-km-act="clear-draft">' + esc(t.clearDraft) + '</button>' : '') + '</div>';
    return dialog('editor', f.mode === 'create' ? t.add : t.edit, '<h3>' + esc(f.mode === 'create' ? t.add : t.edit + ' ' + (f.fields.sku || '')) + '</h3>' + draft + tabs(v, 'editor', ['general', 'measures', 'sales', 'supplier', 'logs'], cur) + '<div class="km-sku-tabpanel" role="tabpanel">' + body + '</div>' + probs + outcome + footer);
  }

  // ------------------------------------------------------------------ Handbook detail, copy editor, rename
  function handbookDialog(U, v, tab, ui) {
    var d = v.detail, hb = v.handbook; if (!v.selected) return '';
    var t = L(v), close = '<button type="button" class="km-sku-api-btn km-sku-close" data-km-act="close-detail" data-km-key="close-detail" aria-label="' + esc(t.close) + '">×</button>';
    var head = d && d.state === 'READY' ? '<h3>' + dash(d.item.sku) + ' — ' + dash(d.item.productName) + '</h3><div class="km-sku-card__img">' + imageBlock(v, d.item.image, d.item.productName) + '</div>' +
      '<p>' + lifecycleText(d.item.lifecycleView) + ' · ' + dash(d.item.category) + ' · ' + seriesText(d.item.series) + '</p><p>' + measureText(U, v, 'dim', d.item.item, d.item.item && d.item.item.unit) + ' · ' + measureText(U, v, 'weight', d.item.itemWeight, d.item.itemWeight && d.item.itemWeight.unit) + '</p>' : '';
    var c = hb.content || { state: 'LOADING' }, h = '';
    if (hb.languages && hb.languages.length) h += '<div class="km-sku-api-langs" role="group" aria-label="' + esc(t.copyLang) + '">' + hb.languages.map(function (l) { return '<button type="button" class="km-sku-api-btn" data-km-act="lang" data-km-lang="' + esc(l.language) + '" aria-pressed="' + (hb.language === l.language) + '" data-km-key="lang-' + esc(l.language) + '">' + esc(l.language) + '</button>'; }).join('') + '</div>';
    if (c.state !== 'READY') h += stateLine(v, c.state, c.code, hb.failed);
    else {
      var f = c.item;
      h += (c.seriesConflict ? '<div class="km-sku-api-conflict km-sku-api-conflict--block" data-km-flag="CONFLICT">Series name CONFLICT: the SKU keeps its own recorded series name.</div>' : '') +
        '<article data-km-revision="' + esc(c.revision) + '" lang="' + esc(f.language) + '"><h4>' + dash(f.productTitle) + '</h4><p class="km-sku-pre">' + dash(f.productDescription) + '</p>' +
        (f.bulletPoints.length ? '<ul>' + f.bulletPoints.map(function (b) { return '<li data-km-pos="' + esc(b.position) + '">' + esc(b.text) + '</li>'; }).join('') + '</ul>' : '') + '<p class="km-sku-api-kw">Keywords: ' + dash(f.genericKeyword) + '</p></article>' +
        '<p data-km-summary="none"><strong>' + esc(t.summary) + ':</strong> ' + esc(t.summaryNone) + '</p>' +
        '<details class="km-sku-raw" data-km-raw="1"><summary data-km-key="raw">' + esc(t.rawRef) + '</summary><dl class="km-sku-api-detail"><dt>source</dt><dd>product_features</dd><dt>series_id</dt><dd>' + esc(f.seriesId) + '</dd><dt>language</dt><dd>' + esc(f.language) + '</dd><dt>updated_at</dt><dd>' + dash(f.updatedAt) + '</dd><dt>revision</dt><dd>' + esc(c.revision) + '</dd>' +
        f.bulletPoints.map(function (b) { return '<dt>bullet_point_' + esc(b.position) + '</dt><dd class="km-sku-pre">' + esc(b.text) + '</dd>'; }).join('') + '<dt>generic_keyword</dt><dd>' + dash(f.genericKeyword) + '</dd></dl></details>';
    }
    if (v.capabilities.canEditCopy && hb.language && (c.state === 'READY' || c.state === 'NOT_SET')) h += '<div class="km-sku-footer"><button type="button" class="km-sku-api-btn" data-km-act="copy-open" data-km-key="copy-open">' + esc(t.editCopy) + '</button></div>';
    // R1 (MI1-02): writers can add the FIRST language, or any language the series does not have yet
    if (v.capabilities.canEditCopy && d && d.state === 'READY' && d.item.series && d.item.series.seriesId !== null && Array.isArray(hb.languages)) {
      var nl = ui && typeof ui.newLang === 'string' ? ui.newLang : '';
      h += '<div class="km-sku-newlang" data-km-newlang-block="1"><label><span>' + esc(t.newLang) + '</span> <input type="text" data-km-newlang="1" data-km-key="newlang" value="' + esc(nl) + '" placeholder="' + esc(t.newLangPh) + '"></label> <button type="button" class="km-sku-api-btn" data-km-act="copy-new" data-km-key="copy-new">' + esc(t.newLangBtn) + '</button>' +
        (ui && ui.newLangRefused ? ' <span class="km-sku-flag" data-km-newlang-refused="' + esc(ui.newLangRefused) + '">' + esc(ui.newLangRefused) + '</span>' : '') + '</div>';
    }
    return dialog('detail', (d && d.item && d.item.sku) || t.handbook, close + head + '<div class="km-sku-api-handbook skuh-modal-section" data-km-hb-sku="' + esc(v.selected) + '">' + h + '</div>', true);
  }
  function copyDialog(v) {
    var c = v.copy; if (!c) return '';
    var t = L(v), oc = c.outcome;
    return dialog('copy', t.editCopy, '<h3>' + esc(t.editCopy) + ' — ' + esc(c.seriesName || c.seriesId) + ' / ' + esc(c.language) + '</h3>' +
      '<div class="km-sku-api-notice" data-km-copy-scope="1">' + esc(t.copyScope) + ' ' + esc(c.affected.join(', ')) + (c.affectedComplete ? '' : ' (+ SKUs not loaded on this page)') + '</div>' +
      (c.isNew ? '<div class="km-sku-api-notice" data-km-copy-new="1">' + esc(L(v).newLang) + ': ' + esc(c.language) + '</div>' : '') +
      (c.locked ? '<div class="km-sku-api-notice" data-km-locked="copy">' + esc(t.locked) + '</div>' : '') + '<fieldset' + (c.locked ? ' disabled' : '') + ' class="km-sku-fieldset">' +
      '<label class="km-sku-field"><span>Title</span><input type="text" data-km-copy="product_title" data-km-key="c-title" value="' + esc(c.fields.product_title) + '"></label>' +
      '<label class="km-sku-field"><span>Description</span><textarea data-km-copy="product_description" data-km-key="c-desc">' + esc(c.fields.product_description) + '</textarea></label>' +
      c.fields.bullets.map(function (b, n) { return '<label class="km-sku-field"><span>Bullet ' + (n + 1) + '</span><input type="text" data-km-copy-bullet="' + n + '" data-km-key="c-b' + n + '" value="' + esc(b) + '"></label>'; }).join('') +
      '<label class="km-sku-field"><span>Keywords</span><input type="text" data-km-copy="generic_keyword" data-km-key="c-kw" value="' + esc(c.fields.generic_keyword) + '"></label></fieldset>' +
      (oc ? '<div class="km-sku-api-state" role="alert" data-km-outcome="' + esc(oc.state) + '">' + esc((OUTCOME[v.prefs.uiLang] || OUTCOME.en)[oc.state] || oc.state) + (oc.code ? ' (' + esc(oc.code) + ')' : '') + '</div>' : '') +
      '<div class="km-sku-footer"><button type="button" class="km-sku-api-btn" data-km-act="copy-save" data-km-key="copy-save"' + (c.saving ? ' disabled' : '') + '>' + esc(oc && oc.state === 'OUTCOME_UNKNOWN' ? t.retrySave : t.save) + '</button> <button type="button" class="km-sku-api-btn" data-km-act="copy-cancel">' + esc(t.cancel) + '</button></div>');
  }
  function renameDialog(v) {
    var r = v.rename; if (!r) return '';
    var t = L(v);
    if (r.state !== 'READY') return dialog('rename', t.renameSeries, stateLine(v, r.state, r.code, null) + '<div class="km-sku-footer"><button type="button" class="km-sku-api-btn" data-km-act="rename-cancel">' + esc(t.cancel) + '</button></div>');
    var stale = r.outcome && r.outcome.code === 'PREVIEW_STALE';
    return dialog('rename', t.renameSeries, '<h3>' + esc(t.renameSeries) + '</h3>' + (r.locked ? '<div class="km-sku-api-notice" data-km-locked="rename">' + esc(t.locked) + '</div>' : '') + '<p>' + esc(r.preview.registry_name) + ' → <input type="text" data-km-rename-name data-km-key="rename-name" value="' + esc(r.name) + '"' + (r.locked ? ' disabled' : '') + '></p>' +
      '<p data-km-rename-affected="' + esc(r.preview.affected.length) + '">' + r.preview.affected.map(function (a) { return esc(a.sku) + (a.series_text !== r.preview.registry_name ? ' (' + esc(a.series_text) + ')' : ''); }).join(', ') + '</p>' +
      (r.outcome ? '<div class="km-sku-api-state" role="alert" data-km-outcome="' + esc(r.outcome.state) + '">' + esc((OUTCOME[v.prefs.uiLang] || OUTCOME.en)[r.outcome.state] || r.outcome.state) + (r.outcome.code ? ' (' + esc(r.outcome.code) + ')' : '') + '</div>' : '') +
      '<div class="km-sku-footer">' + (stale ? '<button type="button" class="km-sku-api-btn" data-km-act="rename" data-km-sid="' + esc(r.seriesId) + '" data-km-key="rename-repreview">' + esc(t.repreview) + '</button>' :
        '<button type="button" class="km-sku-api-btn" data-km-act="rename-save"' + (r.saving ? ' disabled' : '') + '>' + esc(r.outcome && r.outcome.state === 'OUTCOME_UNKNOWN' ? t.retrySave : t.save) + '</button>') + ' <button type="button" class="km-sku-api-btn" data-km-act="rename-cancel">' + esc(t.cancel) + '</button></div>');
  }
  function importDialog(v) {
    var p = v.importPreview; if (!p) return '';
    var t = L(v), close = '<div class="km-sku-footer"><button type="button" class="km-sku-api-btn" data-km-act="import-close" data-km-key="import-close">' + esc(t.close) + '</button></div>';
    if (p.state !== 'READY') return dialog('import', t.importTitle, '<h3>' + esc(t.importTitle) + '</h3><div class="km-sku-api-state" role="alert" data-km-import-refused="' + esc(p.reason) + '">' + esc(p.reason) + (p.code ? ' (' + esc(p.code) + (p.line ? ', line ' + esc(p.line) : '') + ')' : '') +
      (p.problems ? '<ul>' + p.problems.map(function (x) { return '<li>' + esc(x.field) + ': ' + esc(x.code) + '</li>'; }).join('') + '</ul>' : '') + '</div><p data-km-import-note="1">' + esc(t.importNote) + '</p>' + close);
    return dialog('import', t.importTitle, '<h3>' + esc(t.importTitle) + '</h3><p data-km-import-counts="' + esc([p.counts.new, p.counts.update, p.counts.unchanged, p.counts.error].join('/')) + '">new ' + esc(p.counts.new) + ' · update ' + esc(p.counts.update) + ' · unchanged ' + esc(p.counts.unchanged) + ' · error ' + esc(p.counts.error) + ' · revision ' + esc(p.revision) + '</p>' +
      '<div class="km-sku-api-scroll"><table class="km-sku-api-table"><thead><tr><th>line</th><th>SKU</th><th>action</th><th>detail</th></tr></thead><tbody>' + p.rows.map(function (r) {
        return '<tr data-km-import-row="' + esc(r.line) + '" data-km-import-action="' + esc(r.action) + '"><td>' + esc(r.line) + '</td><td>' + dash(r.sku) + '</td><td>' + esc(r.action) + '</td><td>' + esc(r.problems.length ? r.problems.map(function (x) { return x.field + ': ' + x.code; }).join('; ') : r.changes.join(', ')) + '</td></tr>';
      }).join('') + '</tbody></table></div><p data-km-import-note="1">' + esc(t.importNote) + '</p>' + close);
  }

  function render(U, v, ui) {
    var t = L(v), hb = v.page === 'handbook';
    var heading = hb ? '<div class="skuh-header"><div class="skuh-header-top"><div><h2 id="skuh-title">' + esc(t.handbook) + '</h2><p id="skuh-subtitle">' + (v.prefs.uiLang === 'en' ? 'Learn product lines, SKU codes, lifecycle status, and key product knowledge.' : '產品線、SKU、生命週期與產品知識。') + '</p></div>' + uiLanguages(v, true) + '</div><div class="skuh-stats" id="skuh-stats"></div></div>' : '<h2>' + esc(t.details) + '</h2>';
    var h = '<div class="km-sku-api" data-km-page="' + (hb ? 'sku-handbook' : 'sku-details') + '" lang="' + esc(v.prefs.uiLang) + '">' + heading;
    if (NO_DATA[v.phase]) return h + noticeLine(v, v.session && v.session.notice) + stateLine(v, v.phase) + '</div>';
    h += listPart(U, v, ui);
    var seriesOptions = v.filterOptions.status === 'READY' ? v.filterOptions.series : [];
    if (v.selected && !v.editor) h += hb ? handbookDialog(U, v, ui.tab.detail, ui) : detailDialog(U, v, ui.tab.detail);
    h += editorDialog(U, v, ui.tab.editor, seriesOptions) + copyDialog(v) + renameDialog(v) + importDialog(v);
    return h + '</div>';
  }
  function renderConfigMissing(page) { return '<div class="km-sku-api" data-km-page="' + esc(page) + '">' + stateLine({ prefs: { uiLang: 'en' } }, 'CONFIG_MISSING') + '</div>'; }

  // ------------------------------------------------------------------ install / DOM wiring
  function install(opts) {
    if (root.KMSkuApiMode) throw new Error('SKU_API_MODE_ALREADY_INSTALLED');
    if (!opts || !opts.workspace || !opts.session || !opts.units) throw new Error('SKU_WORKSPACE_UI_NEEDS_WORKSPACE_SESSION_UNITS');
    var doc = opts.doc || root.document, ws = opts.workspace, sess = opts.session, U = opts.units, pages = [];
    var hidden = root.KMSkuApiModeRender && typeof root.KMSkuApiModeRender.hideLegacyChrome === 'function' ? root.KMSkuApiModeRender.hideLegacyChrome(doc, opts.detailsRootId) : [];
    function page(ctl, rootId) {
      var ui = { tab: { detail: 'general', editor: 'general' }, returnFocus: {}, mounted: false, collapsed: {}, optSearch: {}, moreOpen: false, drag: null, newLang: '', newLangRefused: null };
      // SH1-01 (C0-SKU-LIVE-SHELL-R1): optional view-complete notification. Fired once each time a load / retry / mount settles (after
      // its final paint), with no argument: the listener re-reads view() itself. It requests nothing and decides nothing; a listener
      // error is contained; the returned function unsubscribes (idempotent).
      var viewSubs = [];
      function onViewComplete(fn) {
        if (typeof fn !== 'function') return function () {};
        var rec = { fn: fn };
        viewSubs.push(rec);
        return function () { var i = viewSubs.indexOf(rec); if (i >= 0) viewSubs.splice(i, 1); };
      }
      function notifyView() { viewSubs.slice().forEach(function (r) { if (viewSubs.indexOf(r) < 0) return; try { r.fn(); } catch (e) { /* a listener cannot break the page */ } }); }
      function el() { return doc.getElementById(rootId); }
      function paint() {
        var e = el(); if (!e) return;
        var a = doc.activeElement, key = a && e.contains && e.contains(a) && a.getAttribute ? a.getAttribute('data-km-key') : null;
        var open = []; if (e.querySelectorAll) Array.prototype.forEach.call(e.querySelectorAll('details[open]'), function (x) { open.push(x.getAttribute('data-km-filter') || x.getAttribute('data-km-columns') || x.getAttribute('data-km-raw') || x.getAttribute('data-km-preferences')); });
        e.innerHTML = render(U, ctl.view(), ui);
        if (e.querySelectorAll) {
          Array.prototype.forEach.call(e.querySelectorAll('[data-km-width]'), function (th) { var w = Number(th.getAttribute('data-km-width')); if (w >= 60 && w <= 600) { th.style.width = w + 'px'; th.style.minWidth = w + 'px'; } });   // CSSOM, CSP-safe
          Array.prototype.forEach.call(e.querySelectorAll('details'), function (x) { var k = x.getAttribute('data-km-filter') || x.getAttribute('data-km-columns') || x.getAttribute('data-km-raw') || x.getAttribute('data-km-preferences'); if (k && open.indexOf(k) >= 0) x.setAttribute('open', ''); });
        }
        var target = key && e.querySelector ? e.querySelector('[data-km-key="' + key.replace(/["\\]/g, '') + '"]') : null;
        var dlg = e.querySelector ? e.querySelector('[data-km-dialog]:last-of-type') : null;
        var dlgs = e.querySelectorAll ? e.querySelectorAll('[data-km-dialog]') : [];
        var top = dlgs.length ? dlgs[dlgs.length - 1] : null;
        if (target && (!top || top.contains(target))) target.focus();
        else if (top && !(a && top.contains(a))) top.focus();   // a newly opened dialog takes focus
        void dlg;
      }
      function crash() { var e = el(); if (e) e.innerHTML = '<div class="km-sku-api">' + stateLine({ prefs: { uiLang: 'en' } }, 'BAD_STATE') + '</div>'; }
      function run(p) { paint(); return Promise.resolve(p).then(function () { paint(); notifyView(); }, function () { crash(); notifyView(); }); }
      function remember(name, t) { ui.returnFocus[name] = t && t.getAttribute ? t.getAttribute('data-km-key') : null; }
      function restore(name) { var k = ui.returnFocus[name]; ui.returnFocus[name] = null; var e = el(); var t = k && e ? e.querySelector('[data-km-key="' + k.replace(/["\\]/g, '') + '"]') : null; if (t) t.focus(); }
      function onClick(ev) {
        // DR12: a click outside the open menu closes it (and is then handled normally); a click inside that is not an item keeps it open
        if (ui.moreOpen) {
          var inMenu = ev.target && ev.target.closest ? ev.target.closest('[data-km-more]') : null;
          if (!inMenu) { ui.moreOpen = false; paint(); }
        }
        var ov = ev.target && ev.target.closest ? ev.target.closest('[data-km-overlay]') : null;
        if (ov && !ev.target.closest('[data-km-dialog]')) { closeDialog(ov.getAttribute('data-km-overlay')); return; }      // DA16: the mask itself, not the dialog
        var t = ev.target && ev.target.closest ? ev.target.closest('[data-km-act]') : null; if (!t || t.disabled) return;
        var a = t.getAttribute('data-km-act'), id = t.getAttribute('data-km-id');
        if (a === 'more-options') { ui.moreOpen = !ui.moreOpen; if (ui.moreOpen) remember('more', t); paint(); return; }
        if (ui.moreOpen && (a === 'reload' || a === 'export')) ui.moreOpen = false;       // a menu item closes the menu
        if (a === 'export') { run(ctl.exportTemplate().then(function (r) { if (r && r.state === 'READY') { download(r.filename, r.text); } return r; })); return; }
        if (a === 'import-close') { ctl.closeImportPreview(); paint(); restore('more'); return; }
        if (a === 'copy-new') { remember('copy', t); ui.newLangRefused = null; run(Promise.resolve(ctl.openCopyNew(ui.newLang)).then(function (r) { if (r && r.refused) ui.newLangRefused = r.reason; else ui.newLang = ''; return r; })); return; }
        if (a === 'group-toggle') { var g = t.getAttribute('data-km-g'); ui.collapsed[g] = !ui.collapsed[g]; paint(); return; }   // display only, no request
        if (a === 'signout') { run(sess.signOut()); return; }
        if (a === 'signin') { run(sess.signIn()); return; }
        if (a === 'select' || a === 'open') { remember('detail', t); ui.tab.detail = 'general'; run(ctl.select(id)); return; }
        if (a === 'close-detail') { ctl.closeDetail(); paint(); restore('detail'); return; }
        if (a === 'tab') { ui.tab[t.getAttribute('data-km-dlg')] = t.getAttribute('data-km-tab'); paint(); return; }
        if (a === 'add') { remember('editor', t); ui.tab.editor = 'general'; ctl.openAdd(); paint(); return; }
        if (a === 'edit') { remember('editor', t); ui.tab.editor = 'general'; ctl.openEdit(); paint(); return; }
        if (a === 'cancel-edit') { ctl.cancelEdit(); paint(); restore('editor'); return; }
        if (a === 'clear-draft') { ctl.clearDraft(); paint(); return; }
        if (a === 'save') { run(ctl.save()); return; }
        if (a === 'goto-problem') { var fld = String(t.getAttribute('data-km-field-target') || '').split('.')[0]; ui.tab.editor = /(_size|_weight)/.test(fld) ? 'measures' : 'general'; paint(); var e = el(); var w = e && e.querySelector('[data-km-fieldwrap="' + fld.replace(/["\\]/g, '') + '"] input, [data-km-fieldwrap="' + fld.replace(/["\\]/g, '') + '"] select'); if (w) w.focus(); return; }
        if (a === 'tag-remove') { var k = t.getAttribute('data-km-tag'), n = Number(t.getAttribute('data-km-n')); ctl.edit(function (f) { var l = f.tags[k].list.slice(); l.splice(n, 1); formMod().setTags(f, k, l); }); paint(); return; }
        if (a === 'copy-open') { remember('copy', t); ctl.openCopy(); paint(); return; }
        if (a === 'copy-cancel') { ctl.cancelCopy(); paint(); restore('copy'); return; }
        if (a === 'copy-save') { run(ctl.saveCopy()); return; }
        if (a === 'rename') { remember('rename', t); run(ctl.previewRename(t.getAttribute('data-km-sid'))); return; }
        if (a === 'rename-cancel') { ctl.cancelRename(); paint(); restore('rename'); return; }
        if (a === 'rename-save') { run(ctl.saveRename()); return; }
        if (a === 'unit-dim') { ctl.setUnits({ dim: t.getAttribute('data-km-u') }); return; }           // prefs.subscribe repaints both pages
        if (a === 'unit-weight') { ctl.setUnits({ weight: t.getAttribute('data-km-u') }); return; }
        if (a === 'ui-lang') { ctl.setUiLanguage(t.getAttribute('data-km-l')); return; }
        if (a === 'view') { ctl.setView(t.getAttribute('data-km-v')); return; }
        if (a === 'cols-all') { ctl.showAllColumns(); return; }
        if (a === 'cols-reset') { ctl.resetWidths(); return; }
        if (a === 'select-all') { run(ctl.selectAll(t.getAttribute('data-km-k'))); return; }
        if (a === 'select-none') { run(ctl.setArray(t.getAttribute('data-km-k'), [])); return; }
        var p = a === 'retry' ? ctl.retry(t.getAttribute('data-km-retry')) : a === 'reload' ? ctl.reload() : a === 'clear' ? ctl.clearFilters() : a === 'more' ? ctl.loadMore() : a === 'lang' ? ctl.chooseLanguage(t.getAttribute('data-km-lang')) : null;
        if (p) run(p);
      }
      function onChange(ev) {
        var x = ev.target; if (!x || !x.getAttribute) return;
        var k = x.getAttribute('data-km-input');
        if (k) { var val = x.value; run(k === 'q' ? ctl.setSearch(val) : k === 'sort' ? ctl.setSort(val) : k === 'inventory_condition' ? ctl.setCondition(val) : k === 'contentLanguage' ? ctl.setContentLanguage(val) : null); return; }
        var mk = x.getAttribute('data-km-multi');
        if (mk) { var cur = ctl.view().query[mk].slice(), raw = x.getAttribute('data-km-value'), vv = raw === '__none__' ? null : raw; cur = cur.filter(function (y) { return !(y === vv || (y !== null && vv !== null && String(y).toLowerCase() === String(vv).toLowerCase())); }); if (x.checked) cur.push(vv); run(ctl.setArray(mk, cur)); return; }
        var col = x.getAttribute('data-km-col'); if (col) { ctl.setColumnVisible(col, x.checked); return; }
        var wi = x.getAttribute('data-km-width-input'); if (wi) { ctl.setColumnWidth(wi, x.value === '' ? null : Number(x.value)); return; }
        var F = formMod();
        var fld = x.getAttribute('data-km-field');
        if (fld) { ctl.edit(function (f) { if (fld === 'lifecycle') F.setLifecycle(f, x.value); else if (fld === 'magnet') F.setMagnet(f, x.value); else F.setField(f, fld, x.value); }); paint(); return; }
        var sm = x.getAttribute('data-km-series-mode'); if (sm) { ctl.edit(function (f) { F.setSeries(f, { mode: sm }); }); paint(); return; }
        if (x.hasAttribute('data-km-series-id')) { ctl.edit(function (f) { F.setSeries(f, { mode: 'existing', seriesId: x.value }); }); paint(); return; }
        if (x.hasAttribute('data-km-series-name')) { ctl.edit(function (f) { F.setSeries(f, { mode: 'new', name: x.value }); }); paint(); return; }
        var mg = x.getAttribute('data-km-measure-input'); if (mg) { ctl.edit(function (f) { F.setMeasure(f, mg, x.getAttribute('data-km-mk'), x.value); }); paint(); return; }
        var ack = x.getAttribute('data-km-ack'); if (ack) { ctl.edit(function (f) { F.ackUnknown(f, ack, x.checked); }); paint(); return; }
        var tg = x.getAttribute('data-km-tag-input'); if (tg) { var parts = String(x.value).split(','); ctl.edit(function (f) { F.setTags(f, tg, f.tags[tg].list.concat(parts)); }); paint(); return; }
        if (x.hasAttribute('data-km-newlang')) { ui.newLang = String(x.value); ui.newLangRefused = null; return; }
        var os = x.getAttribute('data-km-optsearch'); if (os) { ui.optSearch[os] = String(x.value); paint(); return; }      // DR06: display only, no request
        if (x.hasAttribute('data-km-import-file')) {      // EX06: only a file the admin chose; a cancelled picker has no file and reads nothing
          var file = x.files && x.files[0]; ui.moreOpen = false;
          if (!file || typeof file.text !== 'function') { paint(); return; }
          run(Promise.resolve(file.size > 2 * 1024 * 1024 ? null : file.text()).then(function (txt) { return ctl.previewImport(txt === null ? undefined : txt, file.size); }));
          return;
        }
        var cp = x.getAttribute('data-km-copy'); if (cp) { ctl.editCopy(function (fl) { fl[cp] = x.value; }); return; }
        var cb = x.getAttribute('data-km-copy-bullet'); if (cb !== null && cb !== undefined && x.hasAttribute('data-km-copy-bullet')) { ctl.editCopy(function (fl) { fl.bullets[Number(cb)] = x.value; }); return; }
        if (x.hasAttribute('data-km-rename-name')) { ctl.setRenameName(x.value); return; }
      }
      /** Escape and a click on the overlay close a dialog the same way as its Cancel / Close (DA16): an editor keeps its Add draft and an
       *  unresolved write stays unresolved (MI1-04); nothing is sent */
      function closeDialog(which) {
        if (which === 'import') { ctl.closeImportPreview(); paint(); restore('more'); } else if (which === 'rename') { ctl.cancelRename(); paint(); restore('rename'); } else if (which === 'copy') { ctl.cancelCopy(); paint(); restore('copy'); }
        else if (which === 'editor') { ctl.cancelEdit(); paint(); restore('editor'); } else { ctl.closeDetail(); paint(); restore('detail'); }
      }
      function onKey(ev) {
        var e = el(); if (!e) return;
        var dlgs = e.querySelectorAll ? e.querySelectorAll('[data-km-dialog]') : []; var top = dlgs.length ? dlgs[dlgs.length - 1] : null;
        var rs = ev.target && ev.target.getAttribute ? ev.target.getAttribute('data-km-resize') : null;
        if (rs && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) { var cw = colWidth(rs); ctl.setColumnWidth(rs, clampW(cw + (ev.key === 'ArrowRight' ? 10 : -10))); if (ev.preventDefault) ev.preventDefault(); return; }
        if (ev.key === 'Escape' && ui.drag) { ui.drag = null; paint(); if (ev.preventDefault) ev.preventDefault(); return; }       // drag aborted, nothing saved
        if (ev.key === 'Escape' && ui.moreOpen) { ui.moreOpen = false; paint(); restore('more'); if (ev.preventDefault) ev.preventDefault(); return; }
        if (ev.key === 'Escape') {
          var open = e.querySelector && e.querySelector('details[open]');
          if (open && open.contains(ev.target)) { open.removeAttribute('open'); var s = open.querySelector('summary'); if (s) s.focus(); return; }
          if (!top) return;
          closeDialog(top.getAttribute('data-km-dialog'));
          if (ev.preventDefault) ev.preventDefault(); return;
        }
        if (ev.key === 'Enter' && ev.target && ev.target.getAttribute && ev.target.getAttribute('data-km-tag-input')) { if (ev.preventDefault) ev.preventDefault(); onChange({ target: ev.target }); return; }
        if (ev.key === 'Tab' && top) {               // keep focus inside the top-most dialog
          var f = Array.prototype.filter.call(top.querySelectorAll('button, input, select, textarea, summary, [tabindex="0"]'), function (n) { return !n.disabled; });
          if (!f.length) return; var first = f[0], last = f[f.length - 1];
          if (ev.shiftKey && (doc.activeElement === first || doc.activeElement === top)) { last.focus(); if (ev.preventDefault) ev.preventDefault(); }
          else if (!ev.shiftKey && doc.activeElement === last) { first.focus(); if (ev.preventDefault) ev.preventDefault(); }
        }
      }
      function onDbl(ev) {   // DE02: same Edit entry as the Edit button; nothing for read-only roles (the cell is not marked for them)
        var c = ev.target && ev.target.closest ? ev.target.closest('[data-km-dbl="edit"]') : null; if (!c) return;
        var row = c.closest ? c.closest('[data-km-id]') : null, id = row ? row.getAttribute('data-km-id') : null;
        if (!id || !ctl.view().capabilities.canEdit) return;
        remember('editor', row); run(ctl.select(id).then(function () { ctl.openEdit(); }));
      }
      // DR10: drag the header handle; the width is saved once, on release, by stable column key
      function clampW(n) { return Math.max(60, Math.min(600, Math.round(n))); }
      function colWidth(key) { var c = ctl.view().columns.filter(function (x) { return x.key === key; })[0]; if (c && c.width) return c.width; var e = el(), th = e && e.querySelector ? e.querySelector('th[data-km-colkey="' + key + '"]') : null; return th && th.offsetWidth >= 60 ? th.offsetWidth : 120; }
      function onPointerDown(ev) {
        var h = ev.target && ev.target.closest ? ev.target.closest('[data-km-resize]') : null; if (!h) return;
        var key = h.getAttribute('data-km-resize'); ui.drag = { key: key, startX: Number(ev.clientX) || 0, startW: colWidth(key), w: null };
        if (h.setPointerCapture && ev.pointerId !== undefined) { try { h.setPointerCapture(ev.pointerId); } catch (x) { /* capture is best effort */ } }
        if (ev.preventDefault) ev.preventDefault();
      }
      function onPointerMove(ev) {
        if (!ui.drag) return;
        ui.drag.w = clampW(ui.drag.startW + (Number(ev.clientX) || 0) - ui.drag.startX);
        var e = el(); if (e && e.querySelectorAll) Array.prototype.forEach.call(e.querySelectorAll('th[data-km-colkey="' + ui.drag.key + '"]'), function (th) { th.style.width = ui.drag.w + 'px'; th.style.minWidth = ui.drag.w + 'px'; });   // live, CSSOM
      }
      function onPointerUp() { var d = ui.drag; ui.drag = null; if (d && d.w !== null && d.w !== d.startW) ctl.setColumnWidth(d.key, d.w); }   // prefs.subscribe repaints every lifecycle table
      function onPointerCancel() { if (ui.drag) { ui.drag = null; paint(); } }
      function onInput(ev) { var x = ev.target; if (x && x.getAttribute && (x.getAttribute('data-km-optsearch') || x.hasAttribute('data-km-newlang'))) onChange(ev); }
      function download(name, text) {
        if (typeof opts.download === 'function') { opts.download(name, text); return; }
        var B = root.Blob, URLx = root.URL; if (!B || !URLx || !doc.createElement) return;
        var url = URLx.createObjectURL(new B(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' })), a = doc.createElement('a');
        a.href = url; a.download = name; a.click(); URLx.revokeObjectURL(url);
      }
      function onImgError(ev) { var x = ev.target; if (x && x.tagName === 'IMG' && x.getAttribute('data-km-img') === 'ASSET') { x.setAttribute('hidden', ''); x.setAttribute('data-km-img', 'FAILED'); var n = x.nextElementSibling; if (n && n.hasAttribute('data-km-img-failed')) n.removeAttribute('hidden'); } }
      var api = {
        mount: function () {
          var e = el(); if (!e) return Promise.resolve(null);
          if (!ui.mounted) { ui.mounted = true; e.addEventListener('click', onClick); e.addEventListener('change', onChange); e.addEventListener('input', onInput); e.addEventListener('keydown', onKey); e.addEventListener('dblclick', onDbl); e.addEventListener('error', onImgError, true);
            e.addEventListener('pointerdown', onPointerDown); e.addEventListener('pointermove', onPointerMove); e.addEventListener('pointerup', onPointerUp); e.addEventListener('pointercancel', onPointerCancel); }
          return run(sess.canRequest() ? ws.bindAccount().then(function () { return ctl.load(); }) : null);
        },
        unmount: function () { var e = el(); if (e && ui.mounted) { e.removeEventListener('click', onClick); e.removeEventListener('change', onChange); e.removeEventListener('input', onInput); e.removeEventListener('keydown', onKey); e.removeEventListener('dblclick', onDbl); e.removeEventListener('error', onImgError, true);
          e.removeEventListener('pointerdown', onPointerDown); e.removeEventListener('pointermove', onPointerMove); e.removeEventListener('pointerup', onPointerUp); e.removeEventListener('pointercancel', onPointerCancel); } ui.mounted = false; ui.drag = null; ui.moreOpen = false; },
        load: function () { return run(ws.bindAccount().then(function () { return ctl.load(); })); },
        retry: function (k) { return run(ctl.retry(k)); }, paint: paint, isMounted: function () { return ui.mounted; }, view: function () { return ctl.view(); }, ctl: ctl,
        onViewComplete: onViewComplete,
      };
      pages.push(api); return api;
    }
    var d = page(ws.details, opts.detailsRootId || 'skuDetailsSection'), hb = page(ws.handbook, opts.handbookRootId || 'skuh-content');
    opts.prefs.subscribe(function () { pages.forEach(function (p) { p.paint(); }); });           // D05: one prefs object, both pages repaint
    var last = sess.view().status;
    sess.subscribe(function (sv) { var became = sv.status === 'ACTIVE' && last !== 'ACTIVE'; last = sv.status; if (became) pages.forEach(function (p) { if (p.isMounted()) p.load(); }); else pages.forEach(function (p) { p.paint(); }); });
    var frozen = function (p) { return Object.freeze({ mount: p.mount, retry: p.retry, view: p.view, unmount: p.unmount, onViewComplete: p.onViewComplete }); };   // SH1-01: + optional onViewComplete
    var mode = Object.freeze({ active: true, details: frozen(d), handbook: frozen(hb), session: Object.freeze({ view: sess.view, signOut: sess.signOut }), refused: Object.freeze({ reason: 'IMPORT_WRITE_AND_DELETE_NOT_IN_THIS_SLICE' }), hiddenLegacyChrome: Object.freeze(hidden.slice()) });
    Object.defineProperty(root, 'KMSkuApiMode', { value: mode, writable: false, configurable: false, enumerable: true });
    return { mode: mode, pages: { details: d, handbook: hb } };
  }
  var exp = { install: install, render: render, renderConfigMissing: renderConfigMissing, esc: esc, measureText: measureText, lifecycleText: lifecycleText, imageBlock: imageBlock, T: T, NOTICE: NOTICE, OUTCOME: OUTCOME };
  if (typeof module === 'object' && module.exports) module.exports = exp; else root.KMSkuWorkspaceUI = exp;
})(typeof window !== 'undefined' ? window : this);
