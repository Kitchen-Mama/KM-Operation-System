'use strict';
const H1 = 'H1 確認工作', H2 = 'H2 產出文件', O1 = '舊 shipment_confirm_jobs', O2 = '舊 generated_documents';
const to = (d, note, refs = 'E3', authority = 'PROPOSAL') => ({ to: d, note, refs, authority });
const unk = note => ({ to: '（留在舊表）', note, refs: 'E3', authority: 'UNKNOWN' });
const same = (cols, h) => Object.fromEntries(cols.map(c => [c, to(h + '.' + c, '同名；是否同一張表未證實')]));
module.exports = {
  id: 'B2', md: 'JOBS-DOCUMENTS.md', csv: 'jobs-document-columns.csv', roles: { FINAL: '最終保留', REFERENCE: '舊表，只供對照' },
  sourceTabs: ['confirmation_jobs（H1，實際表名未定）', 'generated_documents（H2）', '（舊表）shipment_confirm_jobs', '（舊表）generated_documents（歷史）'],
  legacyTables: ['H1_confirmation_job', 'H2_generated_document', 'shipment_confirm_jobs', 'generated_documents'],
  tabs: {
    'confirmation_jobs（H1，實際表名未定）': { name: H1, role: 'FINAL' }, 'generated_documents（H2）': { name: H2, role: 'FINAL' },
    '（舊表）shipment_confirm_jobs': { name: O1, role: 'REFERENCE', final: 'REFERENCE' }, '（舊表）generated_documents（歷史）': { name: O2, role: 'REFERENCE', final: 'REFERENCE' }
  },
  overrides: {
    [H1]: {
      job_type: { authority: 'UNKNOWN', refs: 'E2' }, status: { authority: 'UNKNOWN', refs: 'E1' }, stage: { authority: 'UNKNOWN', refs: 'E1' },
      request_key: { refs: 'P-J1' }, dispatch_committed_at: { refs: 'P-J2' }, generation: { refs: 'P-J3' }, lease_expires_at: { refs: 'P-J3' },
      last_error_code: { note: '只存最後一次；較早的失敗會被蓋掉' }, last_error_message: { refs: 'P-J5', note: '只存最後一次；是否可能含敏感內容待核' }
    },
    [H2]: { status: { authority: 'UNKNOWN', refs: 'E1' }, job_id: { refs: 'P-J4' }, email_status: { refs: 'P-J7' }, file_url: { refs: 'P-J6' }, pdf_file_url: { refs: 'P-J6' } },
    [O1]: {
      ...same(['job_id', 'request_key', 'shipment_id', 'accepted_revision', 'input_fingerprint', 'source', 'stage', 'generation', 'last_error_code', 'last_error_message', 'updated_at', 'completed_at'], H1),
      state: to(H1 + '.status', '值域是否相同未知'), attempts: to(H1 + '.attempt_count', '可能同義'),
      lease_until_ms: to(H1 + '.lease_expires_at', '毫秒的時間基準未證實，不可直接轉'), next_eligible_ms: to(H1 + '.next_attempt_at', '同上'),
      dispatch_outcome: to(H1 + '.dispatch_committed_at（只能部分對應）', '結果不是時間；失敗或不明的結果沒有地方放'),
      documents_json: to(H2 + '.job_id（一工作多文件）', '逐份拆列前要核對內容'),
      accepted_by: to(H1 + '.requested_by', '接受人不一定等於申請人'), accepted_at: to(H1 + '.created_at', '接受時間不一定等於建立時間'),
      request_id: unk('H1 沒有此欄'), environment_id: unk('H1 沒有此欄'), route_mode: unk('H1 沒有此欄'), route_template_id: unk('H1 沒有此欄'),
      lease_owner: unk('H1 沒有；是否刻意拿掉待答'), wait_count: unk('H1 沒有此欄'), last_error_stage: unk('H1 沒有；失敗發生在哪一步會遺失'),
      last_error_at: unk('H1 沒有；失敗時間會遺失'), run_key: unk('H1 沒有此欄'), contract_version: unk('H1 沒有此欄')
    },
    [O2]: {
      ...same(['document_id', 'template_id', 'template_key', 'template_version', 'related_entity_type', 'related_entity_id', 'document_type', 'carrier_id', 'file_name', 'file_id', 'file_url', 'pdf_file_id', 'pdf_file_url', 'output_folder_id', 'generated_by', 'generated_at', 'status', 'email_status', 'email_sent_at', 'regenerated_from_document_id', 'note', 'created_at', 'updated_at'], H2),
      series: to(H2 + '.series_id', '文字能否唯一對到系列待核'),
      sku: unk('H2 沒有此欄'), supplier_id: unk('H2 沒有此欄'), factory_id: unk('H2 沒有此欄'), country: unk('H2 沒有此欄'), marketplace: unk('H2 沒有此欄'), language: unk('H2 沒有此欄')
    }
  },
  additions: {}
};
