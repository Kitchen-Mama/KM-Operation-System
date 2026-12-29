# -*- coding: utf-8 -*-
"""Room C review model: sources, role matrix, open questions, shared cell texts.

Everything here is an AI review candidate. Nothing in this file is an accepted
permission, and nothing is configured from it.
"""

ROLES = ['OPS', 'SHIP', 'MGR', 'PUR', 'FIN', 'CEO', 'CFO', 'COO', 'PM', 'ADMIN']
ZH = {'OPS': '營運專員', 'SHIP': '船務', 'MGR': '營運採購主管', 'PUR': '採購', 'FIN': '財務',
      'CEO': 'CEO', 'CFO': 'CFO', 'COO': '營運長', 'PM': 'PM', 'ADMIN': '管理員'}
# Roles the older draft had not opened yet. Listing them now is not a contradiction.
NOT_OPEN_BEFORE = {'MGR', 'FIN', 'CEO', 'CFO', 'PM'}

VERBS = ['Read', 'Add', 'Edit', 'Submit', 'Approve', 'Confirm', 'Cancel', 'Delete', 'Import', 'Retry']
STATUSES = ['CONFIRMED', 'PROPOSED', 'CONFLICT', 'UNKNOWN', 'NOT_BUSINESS_REVIEW']
FIELDS = ['owner_role', 'owner_allowed_action', 'owner_company_site_warehouse_scope',
          'owner_editable_fields', 'owner_approval', 'owner_sod']


def _m(**kw):
    return {r: set(kw.get(r, '')) for r in ROLES}


# R=Read A=Add E=Edit S=Submit. ADMIN is printed as 最高權限，可以匯入等動作.
_ALLR = dict.fromkeys(['OPS', 'SHIP', 'MGR', 'PUR', 'FIN', 'CEO', 'CFO', 'COO', 'PM'], 'R')
MATRIX = {
    'R4': _m(**{**_ALLR, 'OPS': 'ESR', 'SHIP': 'ESR', 'MGR': 'ESR', 'ADMIN': 'RAESI'}),
    'R5': _m(**{**_ALLR, 'MGR': 'ESR', 'PUR': 'ESR', 'PM': 'AER', 'ADMIN': 'RAESI'}),
    'R6': _m(**{**_ALLR, 'OPS': 'AR', 'SHIP': 'AR', 'MGR': 'AR', 'ADMIN': 'RAESI'}),
    'R7': _m(**{**_ALLR, 'SHIP': 'ER', 'MGR': 'ER', 'ADMIN': 'RAESI'}),
    'R8': _m(**{**_ALLR, 'SHIP': 'ER', 'MGR': 'ER', 'ADMIN': 'RAESI'}),
    'R9': _m(OPS='EA', SHIP='EA', MGR='EA', ADMIN='RAESI'),
    'R10': _m(**{**_ALLR, 'PM': 'AER', 'ADMIN': 'RAESI'}),
    'R11': _m(**{**_ALLR, 'SHIP': 'AER', 'MGR': 'AER', 'ADMIN': 'RAESI'}),
    'R12': _m(ADMIN='RAESI'),
}
ROW_ZH = {'R4': '列4 出貨', 'R5': '列5 下單', 'R6': '列6 Campaign Performance', 'R7': '列7 Shipment Center',
          'R8': '列8 倉儲系統', 'R9': '列9 Site Inventory', 'R10': '列10 SKU Management',
          'R11': '列11 報價管理', 'R12': '列12 Administration'}
LETTER = {'Read': 'R', 'Add': 'A', 'Edit': 'E', 'Submit': 'S', 'Import': 'I'}

IMG = 'inputs/owner-roles/workflow-%d.png'
WB = 'inputs/events/permissions-initial.xlsx'
OD = 'OWNER-DECISIONS.md'
RM = 'inputs/brief/sku-roadmap.js'
DT = 'inputs/brief/data-tasks.js'

# id -> (file, location, authority, short paraphrase or short quote)
SOURCES = {
    'IMG-R2': (IMG % 1, '流程架構 分頁 B2', 'OWNER_LATEST', '同一角色維護一個即可，不依多公司拆多個角色；站點與工廠動作可追溯到公司層級'),
    'IMG-R4B': (IMG % 1, '流程架構 分頁 B4', 'OWNER_LATEST', '出貨流程：路線建立→編輯→送出→計畫（Edit/Add Carrier or Note or SKU）→核准或退回→出貨草稿回填→Confirm→文件'),
    'IMG-R4E': (IMG % 1, '流程架構 分頁 E4', 'OWNER_LATEST', '營運專員／船務／營運採購主管 Edit/Submit/Read；採購、財務、CEO、CFO、COO、PM 為 Read；管理員最高權限可匯入'),
    'IMG-R5B': (IMG % 2, '流程架構 分頁 B5', 'OWNER_LATEST', '下單流程：規劃→Send Request→草稿送出→核准或退回→PO（ETD、ETA、Factory PO id）→Send PO→收貨；Forecast Management 可 Add/Edit'),
    'IMG-R5E': (IMG % 2, '流程架構 分頁 E5', 'OWNER_LATEST', '營運採購主管、採購 Edit/Submit/Read；PM Add/Edit/Read；其餘 Read；管理員最高權限可匯入'),
    'IMG-R6E': (IMG % 2, '流程架構 分頁 B6、E6', 'OWNER_LATEST', '添加或監控 Campaign：營運專員、船務、營運採購主管 Add/Read；其餘 Read；管理員最高權限'),
    'IMG-R7B': (IMG % 2, '流程架構 分頁 B7', 'OWNER_LATEST', '更新 ETA 與 Position、Shipment Receive 數量；Shipment Overview 查歷史或重新下載文件'),
    'IMG-R7E': (IMG % 3, '流程架構 分頁 E7', 'OWNER_LATEST', '船務、營運採購主管 Edit/Read；其餘 Read；管理員最高權限'),
    'IMG-R8': (IMG % 3, '流程架構 分頁 B8、E8', 'OWNER_LATEST', '查詢或小更新工廠／海外倉庫存：船務、營運採購主管 Edit/Read；其餘 Read；管理員最高權限'),
    'IMG-R9': (IMG % 3, '流程架構 分頁 B9、E9', 'OWNER_LATEST', 'Site Inventory 的 Add or edit SKU and Marketplace：營運專員、船務、營運採購主管 Edit/Add；管理員最高權限；未列其他角色'),
    'IMG-R10': (IMG % 4, '流程架構 分頁 B10、E10（前段角色見 workflow-3.png）', 'OWNER_LATEST', 'SKU Details／Regional：PM Add/Edit/Read；其餘 Read；管理員最高權限'),
    'IMG-R11': (IMG % 4, '流程架構 分頁 B11、E11', 'OWNER_LATEST', 'Carrier 報價：船務、營運採購主管 Add/Edit/Read；其餘 Read；管理員最高權限'),
    'IMG-R12': (IMG % 4, '流程架構 分頁 B12、E12', 'OWNER_LATEST', 'Administration 主要是管理員的管理介面，只列管理員'),
    'OD-Q4': (OD, 'Q4', 'OWNER_LATEST', '使用者自行維護完整的物流服務與範本'),
    'OD-Q5': (OD, 'Q5', 'OWNER_LATEST', '使用者可在兩頁 AI Support 手動要求全站重配；屬未來契約，不是現在開權限；未指明角色'),
    'OD-Q6': (OD, 'Q6', 'OWNER_LATEST', '各種 PO 編號未證明同義，人工給號時點未定'),
    'OD-Q10': (OD, 'Q10', 'OWNER_LATEST', '稅務資料獨立；匯率與稅率分開；優先序未定'),
    'OD-Q11': (OD, 'Q11', 'OWNER_LATEST', '已確認的出貨路線只有管理員與營運長可編輯'),
    'OD-Q12': (OD, 'Q12', 'OWNER_LATEST', '採用提供圖中的角色與責任；不得把 Live 共用密碼排程權限轉成階段二個人權限'),
    'OD-REG': (OD, 'Already Confirmed / SKU Regional Details', 'OWNER_LATEST', 'Regional 併入 marketplace_skus，不另建 sku_regional_details'),
    'OD-MIX': (OD, 'Already Confirmed / production_schedule 條', 'OWNER_LATEST', '混箱自動化尚無已核准的完整使用流程'),
    'BR-SKU': (RM, '第 24 行 SKU-PERMISSION', 'OWNER_DECIDED', 'SKU Details 由 PM 維護；Regional 識別欄由營運專員／採購／船務／管理員，合規欄由 PM／管理員；未配置 Live 權限'),
    'BR-CANCEL': (DT, '第 151 行 P2-DEC-DRAFT-CANCEL', 'OWNER_DECIDED', '僅未 Confirm 且未開始外部作業的草稿可取消並釋放預留；不自動開放取消權限'),
    'BR-READY': (DT, '第 241 行 P2-DEC-READY-CANCEL', 'OWNER_DECIDED', '有可信的未開始外部作業證據才可取消；已開始或未知則拒絕；不開角色'),
    'BR-HOLD': (DT, '第 153 行 P2-DEC-PO-HOLD', 'OWNER_DECIDED', '結果未知先查原請求與收據，由有權人員具名處理，不盲目重產；角色未因此開放'),
    'BR-STOCK': (DT, '第 291 行 P2-DEC-STOCK-CORRECTION', 'OWNER_DECIDED', '盤點修正須走另行核准的庫存調整命令，保留原因、證據、原值與稽核；不開角色'),
    'WB-APPR': (WB, '逐格來源與驗收（引 22-owner-decision-pack.md:113）', 'OLDER_POLICY', '主管開放前由營運長或管理員一層核准；自批、撤銷核准、刪除、取消、匯入、設定類未開放；管理員不能略過業務檢查'),
    'WB-DENY': (WB, '逐格來源與驗收（引 06-domain-contracts.md:126）', 'OLDER_POLICY', '未列出的動作一律拒絕，直到 Owner 指名'),
    'WB-CO': (WB, '逐格來源與驗收（引 01-blueprint:71、06:146）', 'OLDER_POLICY', '同一職能可處理 KM、ResUS、ResTW；不自動擴大到 KT，也未宣告 KT 禁止；公司由權威實體推導'),
    'WB-ROLE': (WB, '逐格來源與驗收（引 role-policy.json:47-51）', 'OLDER_POLICY', '舊角色草稿：採購與船務繼承營運專員；營運長可核准；預測、活動由營運專員寫入'),
    'WB-PRICE': (WB, '逐格來源與驗收（引 role-policy.json:76）', 'OLDER_POLICY', '站點價格更新只允許 price 欄，由營運專員（含繼承者）與管理員執行'),
    'WB-SKU': (WB, '逐格來源與驗收（引 role-policy.json:77）', 'OLDER_POLICY', 'SKU 主檔不從公司推導（company_from NONE）；舊草稿只有管理員'),
    'WB-WH': (WB, '逐格來源與驗收（引 role-policy.json:64）', 'OLDER_POLICY', '倉庫讀取不從公司推導（company_from NONE）'),
    'WB-GUARD': (WB, '逐格來源與驗收（引 role-policy.json:87、22:79）', 'OLDER_POLICY', 'Confirm 須過核准狀態、核准數量、庫存、Listing condition、防重送檢查；不符即拒絕'),
    'CSV': ('inputs/events/EVENTS-BY-PAGE.csv', '本列行號見 source_csv_line', 'ENGINEERING_EVIDENCE', '工程盤點：現有控制、欄位與狀態轉換；不是授權'),
}

# id -> (title, question, example, options, reviewer recommendation, impact)
QUESTIONS = {
    'Q1': ('出貨計畫與採購需求由誰核准',
           '新角色圖寫了「Approve or Reject」這一步，但沒有任何角色列出 Approve，營運長只列 Read；較早規則是營運長或管理員一層核准。現在由誰核准？',
           '船務送出一張美國站出貨計畫後，營運長打開頁面：他可以按核准，還是只能看？',
           'A 營運長或管理員一層核准（沿用較早規則）｜B 營運採購主管一層核准｜C 主管先核、營運長再核',
           'A；並保留「不得核准自己送出的那一張」，管理員也適用'),
    'Q2': ('管理員「最高權限」包含哪些高風險動作',
           '新圖寫管理員「最高權限，可以匯入等動作」；較早規則則把取消、刪除、設定列為連管理員都未開放。匯入已被新圖點名，其餘三類是否也開放？一般人員能否取消自己被退回的單、移除未送出的草稿列？匯入是否只限管理員？',
           '出貨計畫被退回後，流程寫「再送出或取消」：是送出的人自己取消，還是要找管理員？船務拿到 Carrier 新報價檔，能自己匯入，還是只能逐筆新增？',
           'A 取消、刪除、設定只開給管理員；未送出草稿的移除視為編輯；匯入只限管理員｜B 送出者另可取消自己被退回的單，船務另可匯入報價｜C 全部維持未開放',
           'B；刪除主檔資料仍建議只用停用，不開放實刪'),
    'Q3': ('站點 SKU、價格與稅率各由誰改',
           '三個來源不同：已定調是識別欄由營運專員／採購／船務／管理員、合規欄由 PM／管理員；新圖「Site Inventory」是營運專員／船務／主管可增改；新圖「SKU Management」只有 PM 可增改。價格與稅率不屬於任何一組。',
           '美國站某 SKU 要從 29.99 改成 27.99：由營運專員改，還是 PM 改？採購能不能補 ASIN？',
           'A 識別欄＝營運專員、採購、船務、主管；合規欄＝PM；價格＝營運專員、主管；稅率＝PM｜B 價格與稅率都歸 PM｜C 其他分法',
           'A（管理員皆可）；並請確認稅率是否應由財務負責'),
    'Q4': ('公司範圍 All 是否包含 KT，且是否不再依站點或倉庫限制個人',
           '新圖寫 All，同一角色不依公司拆分；較早規則只列 KM、ResUS、ResTW，KT 未定。也沒有來源說明能否只看某些站點或倉庫。',
           '負責美國 Amazon 的營運專員，能不能修改日本站或 KT 的出貨計畫？',
           'A All＝三家公司，KT 另議，不限站點與倉庫｜B All 含 KT，不限站點與倉庫｜C 要能依站點或倉庫限制個人',
           'A'),
    'Q5': ('船務回報物流位置，算不算「編輯已確認路線」',
           '已定調已確認路線只有管理員與營運長可編輯；新圖又寫船務與主管可更新 ETA 與 Position。',
           '貨櫃到長灘港，船務按「回報位置」；另一次要把中轉港由洛杉磯改成奧克蘭。',
           'A 回報進度由船務與主管做，改路線節點只限管理員與營運長｜B 兩者都只限管理員與營運長',
           'A'),
    'Q6': ('PM 在「下單」的 Add/Edit 涵蓋到哪裡，採購能否手動新增需求單',
           '新圖列5 給 PM Add/Edit，但沒有 Submit；給採購與主管 Edit/Submit，但沒有 Add。',
           '新品要備貨：PM 只改預測，還是也能建立採購需求單、改 PO 日期？採購能不能不經規劃直接手動開一張需求草稿？',
           'A PM 只涵蓋預測；手動新增需求單由採購與主管做｜B PM 也可新增與編輯需求單，不含送出與 PO｜C PM 涵蓋整個下單流程但不含送出',
           'A'),
    'Q7': ('營運專員能否編輯出貨草稿並按 Confirm',
           '新圖列4 給營運專員、船務、主管 Edit/Submit，流程包含回填出貨資料與 Confirm；列7 卻只給營運專員 Read；較早規則只有船務與管理員能 Confirm。圖中沒有 Confirm 這個動詞。',
           '營運專員在平台後台建好貨件，回系統填 Shipment ID 與箱號後，是自己按 Confirm，還是交給船務按？',
           'A 營運專員可回填草稿，Confirm 只限船務與主管｜B 三個角色都可回填並 Confirm｜C 回填與 Confirm 都只限船務與主管',
           'A（管理員皆可）'),
    'Q8': ('庫存調整由誰核准',
           '已定調盤點修正要走「另行核准」的調整命令，但沒寫核准人；新圖讓船務與主管可小更新庫存。',
           '工廠盤點少 40 件，船務輸入調整後：由主管核准才入帳，還是當下就入帳？',
           'A 船務提出、主管核准｜B 提出後由營運長或管理員核准｜C 小於指定數量免核准（請給數量）',
           'A；提出人與核准人不得同一人'),
    'Q9': ('誰可以按重算與 AI Plan',
           '已定調「使用者」可手動要求全站重配，但沒寫是哪些角色。',
           '營運專員在訂單規劃頁只有 Read：PO 數量改了以後，他能不能按「重算全部站點」？',
           'A 限該頁有 Edit 的角色｜B 所有能看該頁的角色｜C 單站可由 Edit 角色按，全站只限主管與管理員',
           'A'),
}

COMPANY_ENTITY = {
    'plan': 'shipping_plan.company', 'shipment': 'shipment.company', 'site': 'site.company',
    'request': 'request_order.company', 'po': '採購單所屬公司（舊政策未列推導欄位，待工程確認）',
}


def scope_cell(kind):
    if kind in COMPANY_ENTITY:
        return dict(value='公司：All，同一角色不依公司拆分（KT 是否包含待定）；公司由 %s 推導。站點／倉庫：待定，無來源支持限制或不限制。' % COMPANY_ENTITY[kind],
                    status='CONFLICT', src=['IMG-R2', 'WB-CO', 'OD-Q12'], conf='MEDIUM', q=['Q4'],
                    reason='新圖寫 All；較早規則只明列 KM、ResUS、ResTW 且 KT 未定。並列差異，不自行產生列層級規則。')
    if kind == 'stock':
        return dict(value='公司：All（KT 待定）；倉庫：待定，未列哪些角色可動哪些工廠或海外倉。', status='UNKNOWN',
                    src=['IMG-R2', 'WB-WH'], conf='LOW', q=['Q4'],
                    reason='舊政策的倉庫讀取不從公司推導，新圖也未寫倉庫層級限制，無法判定實際可動範圍。')
    if kind == 'global':
        return dict(value='SKU 主檔為全公司共用，不依公司切分；站點與倉庫不適用本主檔。', status='PROPOSED',
                    src=['WB-SKU', 'IMG-R2'], conf='MEDIUM', q=[],
                    reason='舊政策明列 SKU 主檔不從公司推導，與新圖同一角色不拆公司一致；仍待驗收。')
    if kind == 'tax':
        return dict(value='待定：費率依產品系列與公司法人實體關聯，但誰可以改哪一家公司的費率沒有來源。', status='UNKNOWN', src=['OD-Q10', 'IMG-R2'],
                    conf='LOW', q=['Q3', 'Q4'], reason='稅務資料獨立於 SKU 主檔，不能套用主檔不分公司的規則。')
    if kind == 'carrier':
        return dict(value='待定：來源未說明承運商報價是否分公司或倉庫維護。', status='UNKNOWN', src=['IMG-R2', 'IMG-R11'],
                    conf='LOW', q=['Q4'], reason='新圖只列報價角色；All 是角色原則，不能直接當成報價資料的切分規則。')
    if kind == 'admin':
        return dict(value='待定：設定類資料影響全系統，來源未列公司、站點或倉庫限制。', status='UNKNOWN', src=['IMG-R2', 'IMG-R12'],
                    conf='LOW', q=['Q4'], reason='Administration 只寫由管理員管理，未寫資料範圍。')
    return dict(value='待定：來源未說明本動作的資料範圍。', status='UNKNOWN', src=['CSV'], conf='LOW', q=[],
                reason='工程盤點未提供可對應公司、站點或倉庫的業務證據。')


def approval_cell(kind):
    t = {
        'unk': ('待定：來源未寫本動作是否需要核准（不等於不需核准）。', 'UNKNOWN', ['CSV'], 'LOW', [], '新圖與較早政策都沒有列出本動作的核准規則，保留未知。'),
        'read': ('待定：讀取類未見核准規則（不等於不需核准）。', 'UNKNOWN', ['CSV'], 'LOW', [], '來源只列可讀角色，沒有明寫讀取免核准，因此不代填。'),
        'submit_plan': ('送出後必須經過核准或退回；核准人待定（較早規則：營運長或管理員一層）。', 'CONFLICT', ['IMG-R4B', 'IMG-R4E', 'WB-APPR'], 'MEDIUM', ['Q1'], '流程明列核准步驟，但新圖沒有角色列 Approve，且營運長只列 Read。'),
        'submit_req': ('送出後必須經過核准或退回；核准人待定（較早規則：營運長或管理員一層）。', 'CONFLICT', ['IMG-R5B', 'IMG-R5E', 'WB-APPR'], 'MEDIUM', ['Q1'], '流程明列核准步驟，但新圖沒有角色列 Approve，且營運長只列 Read。'),
        'approve_plan': ('本動作就是核准關卡；由誰擔任、一層或兩層待定。', 'CONFLICT', ['IMG-R4B', 'IMG-R4E', 'WB-APPR'], 'MEDIUM', ['Q1'], '較早規則為營運長或管理員一層且限主管未開放期間；新圖已列主管，前提已改變。'),
        'approve_req': ('本動作就是核准關卡；由誰擔任、一層或兩層待定。', 'CONFLICT', ['IMG-R5B', 'IMG-R5E', 'WB-APPR'], 'MEDIUM', ['Q1'], '較早規則為營運長或管理員一層且限主管未開放期間；新圖已列主管，前提已改變。'),
        'after_plan': ('前置：出貨計畫必須已核准。本動作本身是否另需核准，來源未列。', 'PROPOSED', ['IMG-R4B', 'CSV'], 'MEDIUM', ['Q1'], '流程順序為核准後才進出貨草稿；核准人身分仍待定。'),
        'confirm': ('前置：計畫已核准，且通過數量、來源、庫存與狀態檢查；Confirm 是否另需第二人核准未列。', 'PROPOSED', ['IMG-R4B', 'WB-APPR', 'WB-GUARD'], 'MEDIUM', ['Q1'], '不因此另創 Confirm 核准人；檢查不符時拒絕，不提供帶錯強行核准。'),
        'after_req': ('前置：採購需求必須已核准。本動作本身是否另需核准，來源未列。', 'PROPOSED', ['IMG-R5B', 'CSV'], 'MEDIUM', ['Q1'], '流程順序為核准後才進採購單工作區；核准人身分仍待定。'),
        'later_plan': ('本步只產生出貨計畫；核准發生在後續「送出出貨計畫」之後。', 'PROPOSED', ['IMG-R4B'], 'HIGH', [], '流程先送出路線、建立計畫，再送出計畫並核准；不可視為已核准。'),
        'later_req': ('本步只產生採購需求草稿；核准發生在後續送出需求草稿之後。', 'PROPOSED', ['IMG-R5B'], 'HIGH', [], '流程先 Send Request，再送出需求草稿並核准；不可視為已核准。'),
        'stock': ('須另行核准並保留原因、證據、原值與稽核；核准人待定。', 'PROPOSED', ['BR-STOCK'], 'MEDIUM', ['Q8'], '已定調採核准制調整命令，但該決策未指定核准人，也未開放角色。'),
        'cancel_ship': ('待定：沒有核准人來源。取消條件已定：未 Confirm、且能證明外部作業未開始，未知就拒絕。', 'UNKNOWN', ['BR-CANCEL', 'BR-READY'], 'MEDIUM', ['Q2'], '條件已定調，但兩項決策都明寫不因此開放取消權限。'),
        'nbr': ('NOT_BUSINESS_REVIEW', 'NOT_BUSINESS_REVIEW', ['CSV'], 'NONE', [], '系統或工程控制，不足以判斷業務核准。'),
    }[kind]
    return dict(value=t[0], status=t[1], src=t[2], conf=t[3], q=t[4], reason=t[5])


def sod_cell(kind):
    t = {
        'unk': ('待定：來源未列互斥職務（不等於可以兼任）。', 'UNKNOWN', ['CSV'], 'LOW', [], '沒有來源支持限制，也沒有來源證明可兼任；不自行發明。'),
        'approve': ('不得核准自己送出的同一張單；管理員是否同樣受限待定。', 'PROPOSED', ['WB-APPR'], 'MEDIUM', ['Q1'], '較早規則明列自批未開放；其他互斥職務沒有來源，不外推。'),
        'submit': ('送出者不得成為同一張單的核准者。', 'PROPOSED', ['WB-APPR'], 'MEDIUM', ['Q1'], '由「自批未開放」從送出端反向描述同一條規則，不是新增規則。'),
        'nbr': ('NOT_BUSINESS_REVIEW', 'NOT_BUSINESS_REVIEW', ['CSV'], 'NONE', [], '系統或工程控制，不足以判斷職務分離。'),
    }[kind]
    return dict(value=t[0], status=t[1], src=t[2], conf=t[3], q=t[4], reason=t[5])
