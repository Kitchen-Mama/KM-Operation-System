# -*- coding: utf-8 -*-
"""Hand-reviewed specification for the 150 business actions.

A(id, row, verbs, ...) keys
  row    : Owner role-image row that governs the action
  v      : permission verbs (closed list); x: operations no source verb covers
  who    : explicit role lines [(verb, [roles])] when the row/verb lookup is not enough
  rs/rc  : role status / confidence   rr: role reason   rsrc: extra role sources
  es/er  : allowed-action status / reason
  f/fs   : editable fields / status   fsrc: sources   fr: reason
  ap/so/sc : approval / segregation / scope text keys in model.py
  q      : open questions touching the role or action   comp: compound event
  s      : concrete employee scenario
"""
ACTIONS = {}
RO = '唯讀，不可修改任何欄位'


def A(i, row, v, **k):
    assert i not in ACTIONS, i
    ACTIONS[i] = dict(row=row, v=v.split(), **k)


def R(i, row, sc, s, **k):
    """Plain read on a page the Owner workflow names."""
    k.setdefault('f', RO)
    k.setdefault('fs', 'CONFIRMED')
    k.setdefault('ap', 'read')
    A(i, row, 'Read', sc=sc, s=s, **k)


Q7R = '列4 流程包含出貨草稿回填與 Confirm，給營運專員 Edit/Submit；列7 的 Shipment Overview 只給營運專員 Read；較早規則只有船務與管理員。三者不一致。'
DENYR = '較早規則把取消、刪除、設定列為連管理員都未開放；新圖寫管理員最高權限但只點名匯入。兩者並列，不擇一。'
IMPR = '新圖明寫管理員可以匯入，取代較早的匯入未開放；是否只限管理員仍待定。匯入仍不得略過業務檢查。'
CALCR = '已定調使用者可手動要求重配，但沒指明角色；候選先限該頁有 Edit 的角色。'
ADMR = '本頁屬 Administration，新圖列12 只列管理員，取代較早的設定類未開放。'

# ---- Shipping Plan Review ---------------------------------------------------
R('ACT-SHIP-101', 'R4', 'plan', '財務打開出貨計畫頁看在途，只能重新整理，不能動任何按鈕。', comp='控制清單混入舊版卡片的 Cancel／Approve／Send Back／Done，讀取權不外推到這些按鈕')
A('ACT-SHIP-102', 'R4', 'Edit', sc='plan', f='出貨計畫明細數量', fs='PROPOSED', fsrc=['CSV', 'WB-ROLE'], fr='工程只寫入明細數量；不含 SKU 主檔與其他計畫欄位。', s='船務把某 SKU 由 480 改成 432 後儲存。')
A('ACT-SHIP-103', 'R4', 'Edit', sc='plan', rs='PROPOSED', rsrc=['OD-MIX'], rr='屬出貨計畫編輯，但混箱尚無已核准的完整流程，不把一般編輯權視為混箱規則已定。', f='混箱內的 SKU 與數量（組合規則未定，不可推定）', fs='PROPOSED', fsrc=['CSV', 'OD-MIX'], fr='流程有 Edit SKU，但混箱相容規則尚未核准。', s='營運專員想把兩個 SKU 併一箱；系統不能因為他能編輯就當作可混裝。')
A('ACT-SHIP-104', 'R4', 'Edit Submit', sc='plan', f='送出前的明細數量；超過工廠庫存時的原因', fs='PROPOSED', fsrc=['CSV'], fr='工程顯示送出前先存數量，超量需填原因；其他欄位不隨送出開放。', ap='submit_plan', so='submit', comp='先儲存數量再送出，應分成 Edit 與 Submit', s='船務送出 500 箱但工廠只剩 460，填寫原因後送出，等待核准。')
A('ACT-SHIP-105', 'R4', 'Approve', sc='plan', who=[('Approve', ['COO', 'ADMIN'])], rs='CONFLICT', rc='MEDIUM', rsrc=['IMG-R4B', 'WB-APPR', 'WB-ROLE'], rr='候選沿用較早規則；新圖沒有任何角色列 Approve，營運長只列 Read，且較早規則限主管未開放期間。', es='CONFLICT', er='流程有核准步驟，但新圖未授予任何角色 Approve。', f='只改核准狀態，不可改數量或明細', fs='PROPOSED', fsrc=['CSV'], fr='工程只顯示狀態轉換；沒有來源允許核准時順便改內容。', ap='approve_plan', so='approve', q=['Q1'], s='營運長收到通知，打開美國站計畫；依新圖只有 Read，依較早規則可以核准。')
A('ACT-SHIP-106', 'R4', 'Approve', sc='plan', who=[('Approve', ['COO', 'ADMIN'])], rs='CONFLICT', rc='MEDIUM', rsrc=['IMG-R4B', 'WB-APPR', 'WB-ROLE'], rr='退回與核准是同一個關卡，核准人未定則退回人也未定。', es='CONFLICT', er='退回屬 Approve 決定的一部分；新圖未授予任何角色。', f='只改為退回狀態；是否必填退回原因待定', fs='PROPOSED', fsrc=['CSV'], fr='流程寫退回後通知使用者，但沒有寫原因欄。', ap='approve_plan', so='approve', q=['Q1'], s='核准人發現目的倉不對而退回，送出者收到通知後修改再送。')
A('ACT-SHIP-107', 'R4', 'Cancel', sc='plan', who=[('Cancel', ['OPS', 'SHIP', 'MGR', 'ADMIN'])], rs='CONFLICT', rc='LOW', rsrc=['IMG-R4B', 'WB-APPR'], rr='流程寫退回後「再送出或取消」，暗示送出者可取消；較早規則則連管理員都未開放取消。', es='CONFLICT', er='只有被退回後取消有流程依據；其他狀態的取消沒有來源。', f='只改取消狀態；原因欄待定', fs='UNKNOWN', fsrc=['CSV'], fr='來源沒有寫取消時可填或必填的欄位。', q=['Q2'], s='計畫被退回且已不需要，送出的船務想取消而不是重送。')
A('ACT-SHIP-108', 'R4', 'Edit', x='Complete', sc='plan', rs='PROPOSED', rc='LOW', rr='流程沒有「標示完成」步驟；暫以出貨 Edit 角色為候選。', f='只改完成狀態', fs='PROPOSED', fsrc=['CSV'], fr='工程條件為計畫已出貨才可完成。', s='貨都發出後，船務把計畫標示完成。')
A('ACT-SHIP-109', 'R4', 'Retry', sc='plan', who=[('Retry', ['OPS', 'SHIP', 'MGR', 'ADMIN'])], rs='PROPOSED', rc='LOW', rsrc=['BR-HOLD'], rr='新圖沒有 Retry 動詞；候選為出貨 Edit/Submit 角色。重試須沿用原請求，不換號重建。', f='無可改欄位；只重試建立草稿', fs='PROPOSED', fsrc=['CSV'], fr='條件是計畫已核准但缺草稿。', ap='after_plan', s='核准後草稿沒出現，營運專員先查原請求結果再重試，避免產生兩張草稿。')
A('ACT-SHIP-110', 'R4', 'Add', sc='plan', who=[('Add', ['OPS', 'SHIP', 'MGR', 'ADMIN'])], rr='列4 流程明寫 Edit / Add Carrier or Note or SKU，由列4 的 Edit 角色執行。', f='出貨計畫備註（只新增，不改舊備註）', fs='CONFIRMED', fsrc=['IMG-R4B', 'CSV'], fr='流程點名 Note；工程為附加方式寫入。', s='船務補一句「等工廠週五交貨」；較早規則也讓營運長加備註，新圖只給 Read。')
R('ACT-SHIP-111', 'R4', 'plan', '採購查看可選的承運商與價格，但不能替計畫選定。', rr='屬計畫頁查詢；選定報價是另一個動作。')
A('ACT-SHIP-112', 'R4', 'Edit', sc='plan', rsrc=['IMG-R4B'], f='承運商、報價卡；同次送出的報關類型另列 ACT-SHIP-114', fs='PROPOSED', fsrc=['IMG-R4B', 'CSV'], fr='流程點名 Carrier；工程同一次呼叫會帶報關類型，不可順帶放行。', s='船務比較兩張報價後選定海運報價並儲存。')
A('ACT-SHIP-113', 'R4', 'Edit', sc='plan', rsrc=['IMG-R4B'], f='運輸服務欄位（不含價格）', fs='PROPOSED', fsrc=['CSV'], fr='工程顯示只寫服務欄位；沒有報價不能填 0 元。', s='尚無報價時，營運專員先存「海運慢船」，運費維持未報價。')
A('ACT-SHIP-114', 'R4', 'Edit', sc='plan', rs='PROPOSED', rr='屬計畫編輯，但流程未點名報關類型，且工程尚未對到控制。', f='報關類型', fs='PROPOSED', fsrc=['CSV'], fr='改報關類型會重新驗價，可能變成未報價。', s='船務把報關改為 DDP，系統重新驗價後顯示未報價。')
A('ACT-SHIP-190', 'R4', 'Add Edit Submit Approve Cancel', x='Complete', sc='none', who=[], rs='UNKNOWN', rr='舊版卡片只改瀏覽器暫存，不寫伺服器；不得把這些按鈕當成任何權限依據。', es='UNKNOWN', er='六種操作混在一個舊事件，且沒有伺服器效果；建議由工程決定退役。', f='待定：僅瀏覽器暫存，沒有正式欄位', fs='UNKNOWN', fsrc=['CSV'], fr='沒有正式寫入，無法定義可改欄位。', comp='送出、取消、核准、退回、完成、備註混成一列', s='員工在舊卡片按核准，其他人看不到任何變化，容易誤以為已核准。')

# ---- Shipment Overview ------------------------------------------------------
R('ACT-SHIP-201', 'R7', 'shipment', '採購開啟 Shipment Overview 查歷史出貨並重新下載文件。', comp='控制清單混入儲存與確認類標籤，讀取權不外推')
A('ACT-SHIP-202', 'R4', 'Edit', sc='shipment', rs='CONFLICT', rc='MEDIUM', rsrc=['IMG-R4B', 'IMG-R7E', 'WB-ROLE'], rr=Q7R, f='箱號、Shipment ID、Reference ID、ETD、ETA、Warehouse', fs='CONFIRMED', fsrc=['IMG-R4B', 'CSV'], fr='列4 流程逐一點名這些回填欄位；未點名欄位不開放。', ap='after_plan', q=['Q7'], comp='控制清單含 Save service、Ready、Cancel，須與欄位儲存分開', s='營運專員在 Amazon 後台建好貨件，回系統填 Shipment ID 與箱號。')
A('ACT-SHIP-203', 'R4', 'Cancel', sc='shipment', who=[('Cancel', ['ADMIN'])], rs='CONFLICT', rc='LOW', rsrc=['BR-CANCEL', 'BR-READY', 'WB-APPR'], rr=DENYR + ' 取消條件雖已定調，但決策明寫不因此開放權限。', es='CONFLICT', er='條件：未 Confirm 且能證明外部作業未開始；已開始或未知就拒絕。執行角色未開放。', f='只改取消狀態並釋放未耗用預留', fs='PROPOSED', fsrc=['BR-CANCEL', 'CSV'], fr='舊紀錄保留，同一請求不得重複釋放。', ap='cancel_ship', q=['Q2'], s='草稿建錯且承運商尚未收件，船務要求取消；系統查不到外部狀態時必須拒絕。')
R('ACT-SHIP-204', 'R4', 'shipment', '船務重新查驗報價是否仍有效，只讀不改。', rr='開啟報價與重新查驗都是查詢；採用報價是另一個動作。')
A('ACT-SHIP-205', 'R4', 'Edit', sc='shipment', rs='CONFLICT', rc='MEDIUM', rsrc=['IMG-R7E', 'IMG-R11', 'WB-ROLE'], rr=Q7R, f='出貨單採用的報價卡與運輸服務', fs='PROPOSED', fsrc=['IMG-R11', 'CSV'], fr='新圖說明 Rate card 用於出貨草稿試算；不包含修改報價主檔。', ap='after_plan', q=['Q7'], comp='採用報價與儲存服務是兩個結果', s='船務改用另一張空運報價；報價主檔的單價不能在此修改。')
A('ACT-SHIP-206', 'R4', 'Edit Confirm', sc='shipment', rs='CONFLICT', rc='LOW', rsrc=['IMG-R7E', 'WB-ROLE'], rr=Q7R + ' 無報價放行更敏感，沒有來源指名可執行者。', es='CONFLICT', er='無報價放行沒有出現在新圖流程；不可由一般編輯權推定。', f='無報價原因、已知悉確認', fs='PROPOSED', fsrc=['CSV'], fr='工程要求原因與明確確認；運費保持未報價，不可寫 0。', ap='after_plan', q=['Q7'], comp='填原因與放行確認應分開', s='緊急空運沒有報價，船務填寫原因後放行，費用欄仍顯示未報價。')
A('ACT-SHIP-207', 'R4', 'Edit', sc='shipment', rs='CONFLICT', rc='MEDIUM', rsrc=['IMG-R7E', 'WB-ROLE'], rr=Q7R, f='承運商（只限原本空白）、補填原因', fs='PROPOSED', fsrc=['CSV'], fr='工程條件是承運商空白；不能用來更換既有承運商。', ap='after_plan', q=['Q7'], s='舊出貨單漏填承運商，船務補上並寫明原因。')
A('ACT-SHIP-208', 'R7', 'Edit', sc='shipment', rs='PROPOSED', rsrc=['IMG-R7B', 'OD-Q11'], rr='列7 明寫更新 Position；已確認路線只限管理員與營運長編輯的例外，窄義只適用改路線內容，不擴及回報進度。', f='物流位置與回報時間；不含路線節點', fs='PROPOSED', fsrc=['IMG-R7B', 'OD-Q11', 'CSV'], fr='流程點名 Position；工程會寫入路線進度表，須與改路線分開。', q=['Q5'], s='船務回報貨櫃已到長灘港，但不能把中轉港改成奧克蘭。')
A('ACT-SHIP-209', 'R4', '', x='ReleaseHold', sc='shipment', who=[], rs='UNKNOWN', rsrc=['BR-HOLD'], rr='只有「由有權人員具名處理」的原則，未指名角色；工程也未對到控制。', es='UNKNOWN', er='解除暫停不等於 Confirm，也不等於 Retry，沒有來源動詞。', f='待定：目前只清除瀏覽器端的暫停標記', fs='UNKNOWN', fsrc=['CSV'], fr='沒有正式欄位可定義。', s='逾時後畫面顯示暫停，員工須先查到伺服器結果，不能自己判斷沒成功就解除。')
R('ACT-SHIP-210', 'R7', 'shipment', '回報位置逾時後，船務重新查驗是否已寫入。', comp='控制清單混入解除暫停與儲存，讀取權不外推')
A('ACT-SHIP-301', 'R4', 'Read Edit Confirm', sc='shipment', who=[('Edit（回填，見 ACT-SHIP-202）', ['OPS', 'SHIP', 'MGR', 'ADMIN']), ('Confirm', ['SHIP', 'MGR', 'ADMIN'])], rs='CONFLICT', rc='MEDIUM', rsrc=['IMG-R4B', 'IMG-R7E', 'WB-ROLE'], rr=Q7R + ' 候選暫列最窄交集加主管。', es='CONFLICT', er='一個按鈕連做預讀、儲存、PO 分配與 Confirm；新圖沒有 Confirm 動詞。', f='Confirm 前的回填欄位見 ACT-SHIP-202；Confirm 本身不可另改數量', fs='PROPOSED', fsrc=['IMG-R4B', 'CSV'], fr='不得把 Confirm 權當成全欄位編輯權。', ap='confirm', q=['Q7'], comp='預讀、儲存、PO 分配、Confirm 四段須拆開授權', s='船務按 Confirm 後庫存扣減，無法靠重按復原；結果未知時先查詢。')
A('ACT-SHIP-302', 'R4', 'Confirm', x='AllocatePO', sc='shipment', who=[('Confirm', ['SHIP', 'MGR', 'ADMIN'])], rs='CONFLICT', rc='LOW', rsrc=['IMG-R5B', 'IMG-R7E'], rr='這是 Confirm 的內部步驟，應跟隨 Confirm 執行者，不單獨授權。' + Q7R, es='CONFLICT', er='跟隨 Confirm；不提供人工單獨執行。', f='不可人工修改；由系統依 PO 先進先出配對', fs='PROPOSED', fsrc=['IMG-R5B', 'CSV'], fr='列5 寫出貨時依 PO 先進先出自動配對。', ap='confirm', q=['Q7'], s='同一 SKU 有兩張 PO，系統先扣較早那張，船務不能挑選。')
A('ACT-SHIP-303', 'R4', 'Confirm', sc='shipment', who=[('Confirm', ['SHIP', 'MGR', 'ADMIN'])], rs='CONFLICT', rc='MEDIUM', rsrc=['IMG-R4B', 'IMG-R7E', 'WB-ROLE'], rr=Q7R, es='CONFLICT', er='新圖沒有 Confirm 動詞，只在流程文字出現。', f='無可改欄位；只執行 Confirm', fs='PROPOSED', fsrc=['CSV'], fr='工程寫入由已存草稿產生。', ap='confirm', q=['Q7'], s='船務確認出貨，系統扣庫存並記錄 PO 分配。')
A('ACT-SHIP-304', 'R4', 'Confirm', sc='shipment', who=[('Confirm', ['SHIP', 'MGR', 'ADMIN'])], rs='CONFLICT', rc='MEDIUM', rsrc=['IMG-R4B', 'IMG-R7E', 'WB-ROLE'], rr=Q7R, es='CONFLICT', er='背景提交與同步執行是同一個業務決定，須同一授權。', f='無可改欄位；只提交 Confirm 工作', fs='PROPOSED', fsrc=['CSV'], fr='受理不等於完成。', ap='confirm', q=['Q7'], s='畫面顯示已受理，船務仍須等到完成才通知承運商。')
R('ACT-SHIP-305', 'R7', 'shipment', '營運專員查詢昨天的 Confirm 是否完成。', comp='控制清單混入 Confirm 標籤，查詢權不外推')
A('ACT-SHIP-306', 'R4', '', x='AcknowledgeLocal', sc='shipment', who=[], rs='UNKNOWN', rr='只清除本機的結果提示，不是業務確認；跟隨原執行者較合理，但沒有來源。', es='UNKNOWN', er='按鈕名稱有「確認」，但不寫伺服器，不可視為 Confirm。', f='無業務欄位；只清本機提示', fs='PROPOSED', fsrc=['CSV'], fr='工程只清除本機恢復紀錄。', s='船務看完「出貨完成」後按知道了，出貨狀態不變。')
R('ACT-SHIP-307', 'R7', 'shipment', '主管查詢某張出貨單是否真的已扣庫存。')
A('ACT-SHIP-401', 'R4', '', x='GenerateDocument', sc='shipment', who=[('產生文件', ['OPS', 'SHIP', 'MGR', 'ADMIN'])], rs='PROPOSED', rsrc=['IMG-R4B', 'IMG-R7E'], rr='列4 流程在 Confirm 後產生 Shipment Detail 與 Carrier Document；列7 只寫重新下載。產生不是下載。', es='PROPOSED', er='新圖沒有「產生文件」動詞；由列4 Edit/Submit 推定，須確認。', f='不可改內容；文件由已確認出貨單產生', fs='PROPOSED', fsrc=['IMG-R4B', 'CSV'], fr='工程條件為出貨已確認。', q=['Q7'], s='船務在 Confirm 後產生承運商文件；其他人只能下載。')
A('ACT-SHIP-402', 'R4', 'Retry', x='GenerateDocument', sc='shipment', who=[('Retry', ['OPS', 'SHIP', 'MGR', 'ADMIN'])], rs='PROPOSED', rc='LOW', rsrc=['BR-HOLD', 'IMG-R4B'], rr='候選與產生文件相同；結果未知時須先查原請求，由有權人員具名處理。', es='PROPOSED', er='首次產生、失敗重試、重新產生風險不同，不宜共用一個權限。', f='不可改內容', fs='PROPOSED', fsrc=['CSV'], fr='重產不得覆蓋已寄出的版本而不留紀錄，細節待工程確認。', q=['Q7'], comp='產生、重試、重新產生三種操作', s='文件逾時，船務先查狀態；已產生就直接下載，不再產一份。')
R('ACT-SHIP-403', 'R7', 'shipment', '採購查詢文件是否已產生。')
R('ACT-SHIP-404', 'R7', 'shipment', '船務發現文件數值不對，先跑唯讀檢查再回報。', rs='PROPOSED', rc='LOW', rr='內容是出貨資料檢查，但偏工程診斷；是否讓全部 Read 角色看到沒有來源。', x='Diagnose')
A('ACT-SYS-001', None, '', nbr='系統自動讀取可用功能，沒有人員決策。')

# ---- Global Shipment Tracking ----------------------------------------------
A('ACT-INV-010', 'R7', 'Edit', x='Receive', sc='shipment', rsrc=['IMG-R7B'], rr='列7 明寫 Shipment Receive 數量，由船務與營運採購主管更新。', f='各明細收貨數量', fs='CONFIRMED', fsrc=['IMG-R7B', 'CSV'], fr='流程點名收貨數量；海外倉庫存由系統連動，不可另改。', comp='「全部收貨」會一次填滿數量，與逐筆收貨風險不同', s='海外倉回報 480 收 476，船務填 476；按「全部收貨」則會記成 480。')
R('ACT-INV-011', 'R7', 'shipment', '船務下載收貨診斷交給工程查差異。', rs='PROPOSED', rc='LOW', rr='頁面可讀不等於可匯出；匯出沒有來源動詞。', x='Export', es='PROPOSED', er='Read 有來源；下載檔案沒有來源，須另列。')
R('ACT-SHIP-501', 'R7', 'shipment', 'CEO 在地圖上看貨櫃位置與路線。')
A('ACT-SHIP-502', 'R7', 'Edit', sc='shipment', rs='PROPOSED', rsrc=['IMG-R7B', 'OD-Q11'], rr='列7 明寫更新 Position；已確認路線只限管理員與營運長編輯的例外窄義適用，不擴及回報進度。', f='物流位置；不含路線節點', fs='PROPOSED', fsrc=['IMG-R7B', 'OD-Q11', 'CSV'], fr='工程會寫入路線進度與事件，須與改路線分開。', q=['Q5'], s='主管把狀態更新為已離港；要改航線則另走管理員或營運長。')
A('ACT-SHIP-503', 'R7', 'Edit', sc='shipment', rsrc=['IMG-R7B'], rr='列7 明寫 Shipment Update ETA，工程也只寫出貨單 ETA。', f='ETA', fs='CONFIRMED', fsrc=['IMG-R7B', 'CSV'], fr='流程與工程都只點名 ETA。', s='船公司通知晚到五天，船務更新 ETA，庫存缺口隨之改變。')
A('ACT-SHIP-504', 'R7', '', x='Validate', sc='shipment', who=[('預覽', ['SHIP', 'MGR', 'COO', 'ADMIN'])], rs='CONFLICT', rc='LOW', rsrc=['OD-Q11', 'IMG-R7B'], rr='預覽本身不寫入，但只服務於建立路線；建立者未定，預覽者也未定。', es='PROPOSED', er='驗證不寫入資料，不代表可以確認建立。', f='無寫入欄位', fs='PROPOSED', fsrc=['CSV'], fr='工程標為讀取。', q=['Q5'], s='船務貼上航程資料預覽，看到錯誤列後修正，尚未建立。')
A('ACT-SHIP-505', 'R7', 'Add Import', sc='shipment', who=[('Add', ['SHIP', 'MGR', 'COO', 'ADMIN'])], rs='CONFLICT', rc='LOW', rsrc=['OD-Q11', 'IMG-R7B', 'IMG-R7E'], rr='已確認路線只限管理員與營運長「編輯」，未說首次建立；列7 給船務與主管 Edit 但沒有 Add。', es='CONFLICT', er='首次建立與編輯既有路線不同；且工程走匯入通道。', f='路線節點初始資料；建立後不可由此修改', fs='PROPOSED', fsrc=['CSV', 'OD-Q11'], fr='條件是出貨單尚無路線。', q=['Q5', 'Q2'], comp='建立路線借用匯入通道', s='一張空運單沒有路線，船務要首次建立；建立後再改須依已確認路線規則。')
R('ACT-SHIP-506', 'R7', 'shipment', '建立路線逾時，船務查詢是否已建立，避免重複。', rs='PROPOSED', rr='查詢結果屬讀取；工程標記含寫入路徑，待工程釐清。')
R('ACT-SHIP-507', 'R7', 'shipment', '船務下載位置診斷檔給工程。', rs='PROPOSED', rc='LOW', rr='頁面可讀不等於可匯出。', x='Export', es='PROPOSED', er='下載檔案沒有來源動詞，須另列。')

# ---- Site Inventory ---------------------------------------------------------
Q3R = '列9 給營運專員、船務、主管增改 SKU 與站點；已定調的 Regional 識別欄則是營運專員、採購、船務、管理員。兩者寫同一張表，主管與採購的資格不一致。'
A('ACT-MD-001', 'R9', 'Add Edit', sc='site', rs='CONFLICT', rc='MEDIUM', rsrc=['BR-SKU', 'OD-REG'], rr=Q3R, f='站點 SKU 的識別欄；合規欄、價格不含在內；完整欄名清單待定', fs='CONFLICT', fsrc=['BR-SKU', 'IMG-R9', 'CSV'], fr='工程顯示儲存會連動預測與價格表，不能因此一併開放。', q=['Q3'], comp='新增與編輯共用一個儲存', s='營運專員替德國站新增 SKU 並填 ASIN；合規資料由 PM 補。')
A('ACT-MD-002', 'R9', 'Edit', sc='site', rs='PROPOSED', rsrc=['BR-SKU'], rr='列9 涵蓋編輯 SKU；規劃模式不是識別欄或合規欄，已定調分組未提到。', f='SKU 規劃模式', fs='PROPOSED', fsrc=['CSV'], fr='工程只寫規劃模式；改動會影響補貨計算。', q=['Q3'], s='營運專員把新品由銷量驅動改成預測驅動。')
A('ACT-MD-003', 'R9', 'Delete', sc='site', who=[('Delete', ['ADMIN'])], rs='CONFLICT', rc='LOW', rsrc=['WB-APPR'], rr=DENYR, es='CONFLICT', er='列9 只有 Edit/Add，沒有 Delete；工程目前也未找到刪除寫入。', f='不適用欄位修改；刪除或停用待定', fs='UNKNOWN', fsrc=['CSV'], fr='沒有來源說明是實刪還是停用。', q=['Q2'], comp='控制清單混入新增、匯入、編輯與站點設定', s='某 SKU 在英國停售，員工想刪除；歷史銷售仍需保留。')
A('ACT-MD-004', 'R9', 'Import', sc='site', who=[('Import', ['ADMIN'])], rs='PROPOSED', rsrc=['WB-APPR'], rr=IMPR, f='匯入範本內的識別欄；合規欄與價格須另行授權', fs='PROPOSED', fsrc=['BR-SKU', 'CSV'], fr='匯入不能繞過欄位分工。', q=['Q2', 'Q3'], s='管理員匯入 200 筆日本站 SKU，檔案含價格欄時該欄應被拒絕。')
A('ACT-MD-005', 'R9', 'Add Edit', sc='site', rr='列9 明寫 Add or edit Marketplace。', f='站點資料；可改欄名清單待定', fs='PROPOSED', fsrc=['IMG-R9', 'CSV'], fr='來源點名站點，但沒有欄位清單；所屬公司屬高影響欄位，須另確認。', comp='新增與編輯共用一個儲存', s='營運專員新增 Walmart 站點；選錯所屬公司會影響帳務。')
A('ACT-MD-006', 'R9', '', x='Sync', sc='site', who=[], rs='UNKNOWN', rsrc=['OD-REG'], rr='已定調 Regional 併入 marketplace_skus；這個同步的目標表不再新建，事件可能退役。', es='UNKNOWN', er='同步沒有來源動詞，且未對到控制。', f='待定：同步目標依新方向不應存在', fs='UNKNOWN', fsrc=['OD-REG', 'CSV'], fr='需工程先確認去留。', s='員工按同步卻把站點資料寫到舊表，兩邊數字不一致。')
R('ACT-SHIP-001', 'R4', 'site', '財務查詢美國站庫存；讀取類重試也在此。', rr='列4 流程第一步是進入 Site Inventory，該列所有角色都有 Read。')
A('ACT-SHIP-002', 'R4', '', x='Calculate', sc='site', who=[('重算', ['OPS', 'SHIP', 'MGR', 'ADMIN'])], rs='PROPOSED', rc='LOW', rsrc=['OD-Q5'], rr=CALCR, es='PROPOSED', er='重算沒有來源動詞；單站與全站重算風險不同。', f='不可改輸入；只產生計算結果', fs='PROPOSED', fsrc=['CSV'], fr='工程為建立計算工作。', q=['Q9'], comp='單站重算、全站重算、AI Plan 共用選單', s='船務收到 PO 數量異動後重算目前站點。')
R('ACT-SHIP-003', 'R4', 'site', '營運專員查看重算進度與缺口結果。', rs='PROPOSED', rr='查詢結果屬讀取；工程標記含寫入路徑，待工程釐清。')
A('ACT-SHIP-004', 'R4', 'Cancel', sc='site', who=[('Cancel', ['ADMIN'])], rs='CONFLICT', rc='LOW', rsrc=['WB-APPR'], rr=DENYR + ' 取消計算工作不是取消單據，是否適用同一禁令也未說明。', es='CONFLICT', er='取消進行中的計算與人工重設卡住的工作不同。', f='只改工作狀態', fs='PROPOSED', fsrc=['CSV'], fr='不影響單據。', q=['Q2'], comp='取消與人工重設並列', s='員工選錯範圍重算，想中止；另一人正等同一份結果。')
A('ACT-SHIP-005', 'R4', '', x='Calculate', sc='site', who=[('AI Plan', ['OPS', 'SHIP', 'MGR', 'ADMIN'])], rs='PROPOSED', rc='LOW', rsrc=['OD-Q5', 'IMG-R4B'], rr=CALCR, es='PROPOSED', er='AI 建議只是草稿來源，不等於送出或核准。', f='不可改輸入；可能產生建議或草稿', fs='PROPOSED', fsrc=['IMG-R4B', 'CSV'], fr='流程寫 Shipping Route Generate 後再編輯審查。', q=['Q9'], s='營運專員產生建議路線後逐條檢查，再決定是否送出。')
A('ACT-SHIP-006', 'R4', 'Add', sc='site', who=[('Add', ['OPS', 'SHIP', 'MGR', 'ADMIN'])], rs='PROPOSED', rsrc=['IMG-R4B'], rr='列4 流程含 Draft Plan Create；角色欄沒有單獨的 Add，由 Edit 角色執行。', f='路線草稿：倉庫、運輸方式、SKU、數量', fs='PROPOSED', fsrc=['CSV'], fr='工程寫入路線草稿與明細；精確欄名待工程列出。', s='營運專員加一條工廠到 Amazon 的海運路線；這是草稿，不是已確認路線。')
A('ACT-SHIP-007', 'R4', 'Edit', sc='site', rsrc=['IMG-R4B', 'OD-Q11'], rr='列4 明寫 Edit and Review Shipping Route；此為送出前草稿，不適用已確認路線的例外。', f='單一路線草稿的表頭與明細', fs='PROPOSED', fsrc=['IMG-R4B', 'CSV'], fr='流程點名路線編輯；精確欄名待工程列出。', s='船務把草稿由空運改海運，不需要營運長。')
A('ACT-SHIP-008', 'R4', 'Edit', sc='site', rsrc=['IMG-R4B'], rr='列4 明寫 Edit and Review Shipping Route。', f='路線草稿數量', fs='PROPOSED', fsrc=['CSV'], fr='延後儲存期間畫面數字未必已存。', s='營運專員連改三個數量後離開頁面，須確認都已儲存。')
A('ACT-SHIP-009', 'R4', 'Cancel', sc='site', who=[('Cancel', ['OPS', 'SHIP', 'MGR', 'ADMIN'])], rs='CONFLICT', rc='LOW', rsrc=['IMG-R4B', 'WB-APPR'], rr='移除未送出草稿的一列，可視為編輯，也可視為較早規則未開放的取消。', es='CONFLICT', er='是否屬編輯由 Owner 決定；已送出者不適用。', f='只移除單筆草稿明細', fs='PROPOSED', fsrc=['CSV'], fr='工程以取消狀態保留紀錄。', q=['Q2'], s='營運專員移除重複加入的 SKU。')
A('ACT-SHIP-010', 'R4', 'Cancel', sc='site', who=[('Cancel', ['OPS', 'SHIP', 'MGR', 'ADMIN'])], rs='CONFLICT', rc='LOW', rsrc=['IMG-R4B', 'WB-APPR'], rr='移除整組未送出路線，性質同單筆移除但影響較大。', es='CONFLICT', er='是否屬編輯由 Owner 決定；已送出者不適用。', f='只移除整組草稿路線', fs='PROPOSED', fsrc=['CSV'], fr='工程以取消狀態保留紀錄。', q=['Q2'], s='船務決定不走空運，移除整條草稿路線。')
A('ACT-SHIP-011', 'R4', 'Submit', sc='site', rsrc=['IMG-R4B'], rr='列4 明寫 Submit Shipping Route，建立 Shipping Plan。', f='無新增可改欄位；送出已存草稿', fs='PROPOSED', fsrc=['CSV'], fr='工程一次只送一個站點；這是現況，不是授權範圍。', ap='later_plan', s='營運專員送出美國站路線，產生出貨計畫，但仍要再送出計畫才進核准。')
A('ACT-SHIP-012', 'R4', 'Edit Cancel', sc='site', who=[], rs='UNKNOWN', rr='舊版配給介面，與新版路線草稿重複；是否仍使用未知。', es='UNKNOWN', er='儲存與取消混在一列，且屬舊通道。', f='待定：舊版草稿欄位', fs='UNKNOWN', fsrc=['CSV'], fr='需工程確認是否退役。', comp='儲存、儲存明細、取消三種操作', s='同一草稿從舊入口存檔，可能蓋掉新版畫面剛存的數字。')
A('ACT-SHIP-013', 'R4', 'Edit', sc='site', who=[('Edit', ['ADMIN'])], rs='CONFLICT', rc='LOW', rsrc=['WB-APPR'], rr=DENYR + ' 本頁不屬 Administration，不能套列12。', es='CONFLICT', er='分配規則會影響所有站點建議，性質接近設定。', f='需求分配規則；精確欄名待定', fs='UNKNOWN', fsrc=['CSV'], fr='來源沒有欄位清單。', q=['Q2'], s='主管想提高日本站的分配比例，所有站點的建議都會變。')
R('ACT-SHIP-014', 'R4', 'site', '營運專員查看各站點對應的倉庫設定。', rs='PROPOSED', rr='屬 Site Inventory 查詢；工程未對到控制。')
A('ACT-SYS-003', None, '', nbr='系統自動檢查資料版本，沒有人員決策。')

# ---- Shipment Grouping / Carrier / Automation -------------------------------
R('ACT-SHIP-601', 'R12', 'admin', '管理員查看目前的出貨分組政策。', rr='本頁屬 Administration，列12 只列管理員。')
A('ACT-SHIP-602', 'R12', 'Edit', sc='admin', rs='PROPOSED', rsrc=['WB-APPR'], rr=ADMR, f='出貨分組政策（分開、同公司、跨公司）', fs='PROPOSED', fsrc=['CSV'], fr='跨公司選項影響帳務歸屬，須保留公司來源。', q=['Q2'], s='管理員把政策改為同公司併單。')
R('ACT-CARR-001', 'R11', 'carrier', '採購查看各承運商報價與運輸天數。')
A('ACT-CARR-002', 'R11', 'Add Edit', sc='carrier', rr='列11 明列船務與營運採購主管 Add/Edit。', f='物流服務、費率、價格；公司名稱等承運商主檔欄位待定', fs='PROPOSED', fsrc=['IMG-R11', 'OD-Q4', 'CSV'], fr='新圖點名各物流方式運費；精確欄名由承運商五表設計提供。', comp='改價、新增服務、新增費率共用一列', s='船務收到新季度報價，新增海運快船費率；舊出貨單的費用不應跟著變。')
A('ACT-CARR-003', 'R11', 'Import', sc='carrier', who=[('Import', ['ADMIN'])], rs='CONFLICT', rc='MEDIUM', rsrc=['OD-Q4', 'WB-APPR'], rr='新圖把匯入寫在管理員；Q4 又說使用者自行維護完整服務與範本，船務是否可匯入未定。', es='CONFLICT', er='逐筆新增已給船務與主管；整檔匯入是否同樣開放不明。', f='範本內的服務與費率欄', fs='PROPOSED', fsrc=['OD-Q4', 'CSV'], fr='匯入不得覆蓋已確認出貨單的報價。', q=['Q2'], s='船務拿到 300 列報價檔，只能逐筆輸入，還是可自行匯入？')
R('ACT-CARR-004', 'R11', 'carrier', '船務匯出報價檔離線更新。', x='Export', rs='PROPOSED', rr='可讀報價有來源；匯出整份報價沒有來源動詞。', es='PROPOSED', er='下載整份報價涉及商業機密，須與 Read 分開。')
A('ACT-CARR-005', 'R11', 'Edit', sc='carrier', rs='PROPOSED', rsrc=['OD-Q4'], rr='列11 給船務與主管編輯報價；Q4 說明使用者自行維護服務，運輸天數屬服務資料。', f='運輸天數', fs='PROPOSED', fsrc=['OD-Q4', 'CSV'], fr='起訖含當日已定；工作日或日曆日未定，欄位意義須先補齊。', s='船務把海運慢船由 35 天改 40 天，之後的 ETA 建議會改變。')
R('ACT-SYS-010', 'R12', 'admin', '管理員查看自動排程。', rsrc=['OD-Q12'], rr='本頁屬 Administration；不採用 Live 共用密碼登入規則。')
A('ACT-SYS-011', 'R12', 'Edit', sc='admin', rs='PROPOSED', rsrc=['OD-Q12', 'WB-APPR'], rr=ADMR + ' Live 共用密碼能進頁面，不代表階段二個人有此權限。', f='排程啟用與時間', fs='PROPOSED', fsrc=['CSV'], fr='儲存會安裝或移除觸發器；精確欄名待工程列出。', q=['Q2'], s='知道 Live 共用密碼的營運專員，在階段二仍不能改排程。')
R('ACT-SYS-012', 'R12', 'admin', '管理員查看確認出貨掃描是否正常。', rsrc=['OD-Q12'], rr='位於 Administration 頁面，列12 只列管理員。')

# ---- Campaign / Factory / Forecast / FX / Overseas ---------------------------
R('ACT-C20-CAMPAIGN-RISK-R01', 'R6', 'site', '營運專員重試載入促銷監控。')
R('ACT-INV-201', 'R8', 'stock', '採購查工廠庫存與異動紀錄。')
STK = '列8 給船務與主管對庫存做小更新；盤點修正已定調走核准制命令，且該決策未開放角色。'
A('ACT-INV-202', 'R8', 'Edit Confirm', x='AdjustStock', sc='stock', who=[('Edit', ['SHIP', 'MGR', 'ADMIN'])], rs='PROPOSED', rsrc=['BR-STOCK'], rr=STK, es='CONFLICT', er='「小更新」與「另行核准的調整命令」界線未定；按鈕的 Confirm 不是核准。', f='調整後數量或差額、原因、證據；不可改 SKU 與倉庫', fs='PROPOSED', fsrc=['BR-STOCK', 'CSV'], fr='已定調須保留原因、證據、原值。', ap='stock', q=['Q8'], comp='提出調整與入帳在同一按鈕', s='工廠盤點少 40 件，船務填差額與盤點單號後送核准。')
A('ACT-INV-203', 'R8', '', x='Validate', sc='stock', who=[('驗證', ['ADMIN'])], rs='PROPOSED', rc='LOW', rsrc=['WB-APPR'], rr='驗證不寫入，但只服務於匯入，候選跟隨匯入角色。', es='PROPOSED', er='驗證通過不代表可以寫入。', f='無寫入欄位', fs='PROPOSED', fsrc=['CSV'], fr='工程標為讀取。', q=['Q2'], s='管理員驗證工廠庫存檔，看到 3 列 SKU 不存在。')
A('ACT-INV-204', 'R8', 'Import', sc='stock', who=[('Import', ['ADMIN'])], rs='PROPOSED', rsrc=['WB-APPR', 'BR-STOCK'], rr=IMPR, f='匯入檔內的庫存數量；原值與來源須保留', fs='PROPOSED', fsrc=['BR-STOCK', 'CSV'], fr='晚到的舊檔不可還原已出貨數量。', ap='stock', q=['Q2', 'Q8'], s='管理員匯入昨日檔案，但今天已出貨 100 件，不能把庫存加回來。')
A('ACT-INV-206', 'R8', 'Read Edit', sc='stock', who=[('Read', ['OPS', 'SHIP', 'MGR', 'PUR', 'FIN', 'CEO', 'CFO', 'COO', 'PM', 'ADMIN']), ('Edit', ['ADMIN'])], rs='CONFLICT', rc='LOW', rsrc=['WB-APPR'], rr=DENYR + ' 本頁不屬 Administration，不能套列12。', es='CONFLICT', er='讀取與儲存設定混在一起。', f='台灣工廠設定；精確欄名待定', fs='UNKNOWN', fsrc=['CSV'], fr='來源沒有欄位清單。', q=['Q2'], comp='讀取設定、儲存設定、匯入與調整入口混列', s='主管想改台灣工廠設定；列8 可小更新庫存，但設定不是庫存。')
FCR = '列5 流程寫 Forecast Management 可 Add/Edit；該列給主管、採購 Edit，PM Add/Edit，營運專員與船務只有 Read，取代較早由營運專員寫入預測的草稿。'
FCW = [('Add', ['PM', 'ADMIN']), ('Edit', ['MGR', 'PUR', 'PM', 'ADMIN'])]
R('ACT-C20-FC-SUMMARY-R01', 'R5', 'site', '營運專員查看美國站預測。', rr='列5 流程點名 Forecast Management 可用於查詢。')
A('ACT-C20-FC-SUMMARY-W02', 'R5', 'Add Edit', sc='site', who=[('活動 Add', ['OPS', 'SHIP', 'MGR', 'ADMIN'])] + [('活動預測 ' + a, b) for a, b in FCW], rs='PROPOSED', rc='LOW', rsrc=['IMG-R6E', 'IMG-R5B', 'WB-ROLE'], rr='同一儲存寫活動與活動預測：活動依列6，預測依列5，兩組角色不同，必須拆開。', es='PROPOSED', er='列6 只有 Add 沒有 Edit；修改既有活動沒有來源。', f='活動資料；活動預測數量；精確欄名待工程確認', fs='PROPOSED', fsrc=['CSV', 'IMG-R5B', 'IMG-R6E'], fr='工程列出的庫存與採購單寫入疑為靜態追蹤雜訊，不列入可改欄位。', q=['Q6'], comp='活動、活動明細、活動預測三種寫入', s='營運專員建立黑五活動，但活動的預測數量由 PM 或採購輸入。')
A('ACT-C20-FC-SUMMARY-W03', 'R5', 'Delete', sc='site', who=[('Delete', ['ADMIN'])], rs='CONFLICT', rc='LOW', rsrc=['WB-APPR'], rr=DENYR, es='CONFLICT', er='工程顯示刪除的是目標比例規則，不是整份預測。', f='不適用欄位修改；只刪目標比例規則', fs='PROPOSED', fsrc=['CSV'], fr='工程呼叫只對應目標比例規則。', q=['Q2'], s='PM 設錯 12 月目標比例想刪除；可先改回 100%。')
A('ACT-C20-FC-SUMMARY-W04', 'R5', 'Add Edit', sc='site', who=FCW, rs='PROPOSED', rsrc=['IMG-R5B', 'WB-ROLE'], rr=FCR, f='一般預測各月份數量', fs='PROPOSED', fsrc=['IMG-R5B', 'CSV'], fr='流程點名 Regular FC；精確欄名待工程確認。', s='PM 調高明年 3 月預測；營運專員看得到但不能存。')
A('ACT-C20-FC-SUMMARY-W05', 'R5', 'Add Edit', sc='site', who=FCW, rs='PROPOSED', rsrc=['IMG-R5B', 'WB-ROLE'], rr=FCR, f='特殊活動預測數量與期間', fs='PROPOSED', fsrc=['IMG-R5B', 'CSV'], fr='流程點名 Special Event FC；精確欄名待工程確認。', s='PM 為 Prime Day 新增特殊活動預測 1,200 件。')
A('ACT-C20-FC-SUMMARY-W06', 'R5', 'Add Edit', sc='site', who=FCW, rs='PROPOSED', rsrc=['IMG-R5B', 'WB-ROLE'], rr=FCR + ' 目標比例未在角色欄點名，信心較低。', rc='LOW', f='目標比例與適用月份', fs='PROPOSED', fsrc=['CSV'], fr='流程只寫有設定時需套用；改動會影響出貨與下單缺口。', s='主管把 11 月目標設為 120%，缺口隨之增加。')
A('ACT-C20-FX-RATE-BOOK-W01', 'R12', 'Edit', sc='admin', rs='PROPOSED', rc='LOW', rsrc=['OD-Q10', 'WB-APPR'], rr=ADMR + ' 控制沒有可見名稱；匯率是否由財務維護沒有來源。', f='匯率；不得影響稅率', fs='PROPOSED', fsrc=['OD-Q10', 'CSV'], fr='匯率與稅率是不同資料。', q=['Q2'], s='管理員更新 USD/JPY；財務依列12 沒有此頁權限。')
R('ACT-INV-101', 'R8', 'stock', '主管查海外倉庫存。', comp='控制清單含 Import，讀取權不外推')
A('ACT-INV-102', 'R8', 'Import', sc='stock', who=[('Import', ['ADMIN'])], rs='PROPOSED', rc='LOW', rsrc=['WB-APPR', 'BR-STOCK'], rr=IMPR + ' 舊版匯入直接改快照且不留異動帳，與核准制調整方向不符。', es='CONFLICT', er='匯入同時觸發庫存調整，不能只用匯入權涵蓋。', f='海外倉庫存數量；原因、原值與證據必留', fs='PROPOSED', fsrc=['BR-STOCK', 'CSV'], fr='不留異動帳的寫法須由工程處理。', ap='stock', q=['Q2', 'Q8'], comp='匯入快照與調整庫存兩種寫入', s='管理員用舊匯入覆蓋數量，事後查不到是誰改了多少。')
A('ACT-INV-103', 'R8', 'Edit Confirm', x='AdjustStock', sc='stock', who=[('Edit', ['SHIP', 'MGR', 'ADMIN'])], rs='PROPOSED', rsrc=['BR-STOCK'], rr=STK, es='CONFLICT', er='「小更新」與「另行核准的調整命令」界線未定；按鈕的 Confirm 不是核准。', f='調整後數量或差額、原因、證據；不可改 SKU 與倉庫', fs='PROPOSED', fsrc=['BR-STOCK', 'CSV'], fr='已定調須保留原因、證據、原值。', ap='stock', q=['Q8'], comp='提出調整與入帳在同一按鈕', s='海外倉回報破損 12 件，船務提出調整並附倉庫通知。')

# ---- Procurement ------------------------------------------------------------
PMQ = '列5 給主管、採購 Edit/Submit；PM 有 Add/Edit，但是否涵蓋本動作待定，故候選先不列 PM。'
PO = ['MGR', 'PUR', 'ADMIN']
R('ACT-C20-PURCHASE-ORDER-LIST-R01', 'R5', 'po', '管理員開啟採購單匯入視窗。', who=[('Read', ['ADMIN'])], rs='PROPOSED', rc='LOW', rr='只取得匯入範本，但唯一用途是匯入，候選跟隨匯入角色。', q=['Q2'])
R('ACT-PO-301', 'R5', 'po', '財務查看所有採購單。')
A('ACT-INV-001', 'R5', 'Read', sc='po', who=[('Read', PO)], rs='PROPOSED', rsrc=['IMG-R5B'], rr='開視窗只讀收貨前置條件；只有能收貨的人需要，候選跟隨收貨角色。', f='本步無寫入', fs='PROPOSED', fsrc=['CSV'], fr='工程註明處理程式只讀；標記為寫入路徑待釐清。', q=['Q6'], s='採購打開收貨視窗看未收 300 件，關掉視窗不應改任何數字。')
A('ACT-INV-002', 'R5', 'Confirm', x='Receive', sc='po', who=[('Confirm', PO)], rs='PROPOSED', rsrc=['IMG-R5B'], rr='列5 明寫 Receive PO 數量後工廠庫存增加。' + PMQ, es='PROPOSED', er='收貨在流程點名，但角色欄沒有 Confirm 動詞，由 Edit 推定。', f='各採購明細本次收貨數量', fs='CONFIRMED', fsrc=['IMG-R5B', 'CSV'], fr='流程點名收貨數量；不可超收，庫存由系統連動。', q=['Q6'], s='工廠交 300 件，採購填 300 並確認，工廠庫存增加；重按不得再加一次。')
R('ACT-PO-201', 'R5', 'po', 'PM 展開採購單看交期。')
A('ACT-PO-202', 'R5', 'Edit', sc='po', who=[('Edit', PO)], rs='PROPOSED', rsrc=['IMG-R5B'], rr=PMQ, f='ETD、ETA、Factory PO id；備註為候選', fs='CONFIRMED', fsrc=['IMG-R5B', 'OD-Q6', 'CSV'], fr='前三欄由流程點名；備註只有工程證據。各種 PO 編號不可視為同一欄。', ap='after_req', q=['Q6'], comp='日期、工廠 PO、備註三種編輯共用儲存', s='採購把工廠回覆的 PO 號填入 Factory PO id，不能改系統 PO 編號。')
A('ACT-PO-203', 'R5', 'Submit', x='SendPO', sc='po', who=[('Submit', PO)], rs='PROPOSED', rsrc=['IMG-R5B'], rr='列5 明寫 Send PO；以 Submit 對應，角色欄未單列 Send。PM 無 Submit。', es='PROPOSED', er='Send PO 會產生文件並改為已發出；目前不寄信，寄信是流程另一步。', f='無可改欄位；只改為已發出', fs='PROPOSED', fsrc=['CSV'], fr='工程只改狀態並產生文件。', ap='after_req', s='採購按 Send PO 後以為工廠已收到，其實系統沒有寄信。')
A('ACT-PO-204', 'R5', 'Cancel', sc='po', who=[('Cancel', ['ADMIN'])], rs='CONFLICT', rc='LOW', rsrc=['WB-APPR', 'IMG-R5B'], rr=DENYR + ' 流程的取消指被退回的需求單，不是採購單。', es='CONFLICT', er='工程條件為 PO 仍是草稿；已發出者沒有來源。', f='只改取消狀態；原因欄待定', fs='UNKNOWN', fsrc=['CSV'], fr='來源沒有寫取消欄位。', q=['Q2'], s='價格談不攏，採購想取消尚未發出的 PO。')
A('ACT-PO-205', 'R5', 'Retry', x='GenerateDocument', sc='po', who=[('Retry', PO)], rs='PROPOSED', rc='LOW', rsrc=['BR-HOLD', 'IMG-R5B'], rr='候選跟隨 Send PO；已定調結果未知須先查原請求，由有權人員具名處理。', es='PROPOSED', er='工程找不到處理程式，權限不代表功能可用。', f='不可改內容', fs='PROPOSED', fsrc=['CSV'], fr='只重產失敗文件。', s='PO 文件失敗，採購先查原請求再重試，避免工廠收到兩個版本。')
R('ACT-PO-001', 'R5', 'request', '營運專員查看訂單規劃與缺口。')
A('ACT-PO-002', 'R5', '', x='Calculate', sc='request', who=[('重算', PO)], rs='PROPOSED', rc='LOW', rsrc=['OD-Q5'], rr=CALCR, es='PROPOSED', er='重算沒有來源動詞；全站重算影響所有站點。', f='不可改輸入；只產生計算結果', fs='PROPOSED', fsrc=['CSV'], fr='工程為建立計算工作。', q=['Q9'], comp='單站重算、全站重算、AI Plan 共用選單', s='PO 數量減少後，採購要求重算全部站點。')
R('ACT-PO-003', 'R5', 'request', '頁面自動更新計算進度，員工不需按鈕。', rs='PROPOSED', rr='系統輪詢，跟隨頁面讀取權，不另授權；工程標記含寫入路徑待釐清。')
A('ACT-PO-004', 'R5', 'Cancel', sc='request', who=[('Cancel', ['ADMIN'])], rs='CONFLICT', rc='LOW', rsrc=['WB-APPR'], rr=DENYR + ' 取消計算工作不是取消單據。', es='CONFLICT', er='是否適用單據取消的禁令未說明。', f='只改工作狀態', fs='PROPOSED', fsrc=['CSV'], fr='不影響單據。', q=['Q2'], s='採購誤按全站重算，想中止。')
A('ACT-PO-005', 'R5', '', x='Calculate', sc='request', who=[('AI Plan', PO)], rs='PROPOSED', rc='LOW', rsrc=['OD-Q5', 'IMG-R5B'], rr=CALCR, es='PROPOSED', er='產生草稿不等於送出需求。', f='不可改輸入；產生規劃草稿', fs='PROPOSED', fsrc=['IMG-R5B', 'CSV'], fr='流程寫 Order Draft Plan Generate 後再編輯審查。', q=['Q9'], s='採購替美國站產生下月建議，逐列檢查後才送出。')
A('ACT-PO-006', 'R5', '', x='Calculate', sc='request', who=[('系統接續', PO)], rs='PROPOSED', rc='LOW', rsrc=['OD-Q5'], rr='系統自動分段接續，應沿用原啟動者的授權，不另外授權。', es='PROPOSED', er='不是獨立的人員動作。', f='無人工欄位', fs='PROPOSED', fsrc=['CSV'], fr='由系統寫入草稿。', q=['Q9'], s='採購啟動後離開頁面，回來看到仍在處理。')
R('ACT-PO-007', 'R5', 'request', '採購查詢昨天的規劃工作是否完成。', rs='PROPOSED', rr='查詢屬讀取；工程標記含寫入路徑待釐清。')
A('ACT-PO-008', 'R5', 'Cancel', sc='request', who=[('Cancel', ['ADMIN'])], rs='CONFLICT', rc='LOW', rsrc=['WB-APPR'], rr=DENYR + ' 取消規劃工作不是取消單據。', es='CONFLICT', er='已產生的草稿是否保留未說明。', f='只改工作狀態', fs='PROPOSED', fsrc=['CSV'], fr='不應刪除已產生草稿。', q=['Q2'], s='AI 規劃跑到一半採購想停；已產生的三張草稿是否保留？')
A('ACT-PO-009', 'R5', 'Retry', sc='request', who=[('Retry', PO)], rs='PROPOSED', rc='LOW', rsrc=['OD-Q5', 'BR-HOLD'], rr='續跑既有工作，候選跟隨啟動者角色；不得另開新工作。', es='PROPOSED', er='Retry 沒有角色來源，由啟動權推定。', f='無人工欄位', fs='PROPOSED', fsrc=['CSV'], fr='沿用原工作編號。', q=['Q9'], s='網路中斷後，採購接續同一工作，不產生第二份草稿。')
R('ACT-PO-010', 'R5', 'request', '主管重新讀取規劃草稿。')
A('ACT-PO-011', 'R5', 'Edit', sc='request', who=[('Edit', PO)], rs='PROPOSED', rsrc=['IMG-R5B'], rr='列5 明寫 Edit and Review Plan。' + PMQ, f='訂購量（T1–T3 配給）、備註', fs='PROPOSED', fsrc=['IMG-R5B', 'CSV'], fr='工程限制只可改訂購量與備註；與流程編輯一致。', q=['Q6'], comp='訂購量、月份配給、備註並列', s='採購把 T2 由 600 改 480 並註明工廠產能。')
A('ACT-PO-012', 'R5', 'Add Edit', sc='request', who=[('Add', PO), ('Edit', PO)], rs='CONFLICT', rc='LOW', rsrc=['WB-ROLE', 'IMG-R5B'], rr='第一次編輯會先建立草稿，等於 Add；列5 只有 PM 有 Add，採購與主管沒有。', es='CONFLICT', er='編輯動作隱含新增，兩者來源不同。', f='訂購量、備註（同 ACT-PO-011）', fs='PROPOSED', fsrc=['CSV'], fr='草稿表頭由系統建立。', q=['Q6'], comp='自動建立草稿並編輯', s='採購直接改數量，系統先替他建立草稿。')
A('ACT-PO-013', 'R5', 'Confirm', sc='request', who=[('Confirm', PO)], rs='PROPOSED', rc='LOW', rr='新圖流程沒有「確認站點」；候選為下單 Edit 角色。', es='UNKNOWN', er='這個確認的業務意義與後果沒有來源，不等於核准。', f='站點確認紀錄', fs='PROPOSED', fsrc=['CSV'], fr='工程寫入站點確認表。', q=['Q6'], s='採購確認德國站也要納入本月下單。')
A('ACT-PO-014', 'R5', '', x='Validate', sc='request', who=[('預覽', PO)], rs='PROPOSED', rc='LOW', rsrc=['IMG-R5B'], rr='預覽是 Send Request 的前一步，候選跟隨送出角色。', es='PROPOSED', er='預覽成功不等於已送出；處理程式不公開，無法確認零寫入。', f='無人工欄位；先存未存的編輯', fs='PROPOSED', fsrc=['CSV'], fr='工程條件含先寫入未存編輯。', s='採購預覽後發現少一個 SKU，返回修改。')
A('ACT-PO-015', 'R5', 'Submit', sc='request', rsrc=['IMG-R5B'], rr='列5 明寫 Send Request；主管與採購有 Submit。', f='無新增可改欄位；依預覽內容送出', fs='PROPOSED', fsrc=['CSV'], fr='送出內容須與預覽一致。', ap='later_req', so='unk', s='採購確認預覽後送出，按系列產生需求草稿。')
R('ACT-PO-016', 'R5', 'request', '送出逾時，系統查原請求結果，員工不重送。', rs='PROPOSED', rsrc=['BR-HOLD'], rr='系統查詢，跟隨頁面讀取權；處理程式不公開，待工程確認。')
A('ACT-PO-017', 'R5', 'Edit', sc='site', who=[('Edit', ['MGR', 'PUR', 'PM', 'ADMIN'])], rs='PROPOSED', rc='LOW', rsrc=['WB-ROLE'], rr=FCR + ' 目標比例未在角色欄點名。', f='目標比例', fs='PROPOSED', fsrc=['CSV'], fr='與預測管理頁寫同一張規則表，兩處權限須一致。', s='採購在規劃頁改目標比例，預測管理頁也會跟著變。')
A('ACT-PO-018', 'R5', 'Edit', sc='site', who=[('Edit', ['MGR', 'PUR', 'PM', 'ADMIN'])], rs='PROPOSED', rsrc=['IMG-R5B', 'WB-ROLE'], rr=FCR, f='一般預測各月份數量', fs='PROPOSED', fsrc=['IMG-R5B', 'CSV'], fr='與預測管理頁寫同一張表，兩處權限須一致。', s='PM 在規劃頁直接更新基礎預測。')
R('ACT-PO-101', 'R5', 'request', '營運長查看待核准的需求草稿。')
A('ACT-PO-102', 'R5', 'Add', sc='request', who=[('Add', PO)], rs='CONFLICT', rc='MEDIUM', rsrc=['WB-ROLE'], rr='列5 只有 PM 有 Add，採購與主管沒有；較早規則由採購建立。候選沿用較早規則並加主管。', es='CONFLICT', er='新圖流程是由 Send Request 產生草稿，未提手動新增。', f='公司、工廠、SKU、數量；精確欄名待定', fs='PROPOSED', fsrc=['CSV'], fr='工程表單含公司與工廠；公司須由站點推導，不宜任意選。', q=['Q6'], comp='建立草稿與新增明細並列', s='臨時補包材，採購想手動開一張需求草稿。')
A('ACT-PO-103', 'R5', 'Edit', sc='request', who=[('Edit', PO)], rs='PROPOSED', rsrc=['IMG-R5B'], rr=PMQ, f='草稿明細數量', fs='PROPOSED', fsrc=['CSV'], fr='工程寫入明細數量；日期、工廠、備註另有事件。', q=['Q6'], comp='控制清單含 Cancel Request 與 Done，須分開', s='採購把需求草稿由 960 改 720 後儲存。')
A('ACT-PO-104', 'R5', 'Edit Submit', sc='request', who=[('Edit', PO), ('Submit', PO)], rs='PROPOSED', rsrc=['IMG-R5B'], q=['Q6'], rr='列5 明寫 Submit Request Order Draft；主管與採購有 Submit，PM 沒有。送出前的 Edit 是否含 PM 仍待定。', f='送出前的明細數量', fs='PROPOSED', fsrc=['CSV'], fr='工程先存數量再送出。', ap='submit_req', so='submit', comp='先儲存再送出，且控制清單含 Cancel Request', s='採購送出需求草稿，等待核准；PM 不能送出。')
A('ACT-PO-105', 'R5', 'Approve', sc='request', who=[('Approve', ['COO', 'ADMIN'])], rs='CONFLICT', rc='MEDIUM', rsrc=['IMG-R5B', 'WB-APPR', 'WB-ROLE'], rr='候選沿用較早規則；新圖沒有任何角色列 Approve，營運長只列 Read。', es='CONFLICT', er='流程有核准步驟，但新圖未授予任何角色 Approve。', f='只改核准狀態，不可改數量', fs='PROPOSED', fsrc=['CSV'], fr='沒有來源允許核准時順便改內容。', ap='approve_req', so='approve', q=['Q1'], comp='控制清單含 Save、Cancel Request、Done', s='主管自己送出的需求單，若主管也能核准，必須換人核。')
A('ACT-PO-106', 'R5', 'Approve', sc='request', who=[('Approve', ['COO', 'ADMIN'])], rs='CONFLICT', rc='MEDIUM', rsrc=['IMG-R5B', 'WB-APPR', 'WB-ROLE'], rr='拒絕與核准是同一個關卡。', es='CONFLICT', er='拒絕屬 Approve 決定的一部分；新圖未授予任何角色。', f='只改為拒絕狀態；是否必填原因待定', fs='PROPOSED', fsrc=['CSV'], fr='流程寫退回後通知使用者，但沒有寫原因欄。', ap='approve_req', so='approve', q=['Q1'], comp='控制清單含 Cancel Request 與 Done', s='核准人認為數量過高而退回，採購修改後重送。')
A('ACT-PO-107', 'R5', 'Cancel', x='Undo', sc='request', who=[('Cancel', PO)], rs='CONFLICT', rc='LOW', rsrc=['WB-APPR', 'IMG-R5B'], rr='草稿中取消一個配給層級，可視為編輯，也可視為較早規則未開放的取消。', es='CONFLICT', er='取消與復原是相反操作，但都只在草稿狀態。', f='只改該層級的取消狀態', fs='PROPOSED', fsrc=['CSV'], fr='工程為可復原的軟取消。', q=['Q2'], comp='取消與復原並列', s='採購先取消 T3，下午又按復原。')
A('ACT-PO-108', 'R5', 'Edit', sc='request', who=[('Edit', PO)], rs='PROPOSED', rr=PMQ, f='需求明細備註', fs='PROPOSED', fsrc=['CSV'], fr='工程與數量共用同一寫入口，須限制只改備註。', q=['Q6'], s='採購註明「等新版彩盒」，數量不應被改動。')
A('ACT-PO-109', 'R5', 'Edit', sc='request', who=[('Edit', PO)], rs='PROPOSED', rr=PMQ, f='需求單指定工廠', fs='PROPOSED', fsrc=['CSV'], fr='改工廠會影響後續 PO 供應對象。', q=['Q6'], comp='控制清單含 Cancel Request 與 Done', s='採購把需求單由 A 廠改 B 廠後再送出。')
A('ACT-PO-110', 'R5', 'Read', sc='request', who=[('Read', PO)], rs='PROPOSED', rc='LOW', rr='只試算價格且工程註明零寫入，但它是核准並建單的前一步；候選限下單 Edit 角色。', f='本步無寫入', fs='PROPOSED', fsrc=['CSV'], fr='工程註明零寫入，但標記為寫入路徑待釐清。', q=['Q1'], s='採購檢查價格，發現有 SKU 沒單價，不能當作 0 元。')
A('ACT-PO-111', 'R5', 'Approve Add', x='CreatePO', sc='request', who=[('Approve', ['COO', 'ADMIN']), ('Add PO', PO)], rs='CONFLICT', rc='LOW', rsrc=['IMG-R5B', 'WB-APPR'], rr='一個流程同時核准需求與建立採購單：核准人未定，建立 PO 又是採購作業，兩者應由不同人負責的規則也沒有來源。', es='CONFLICT', er='核准與建單必須拆開判斷；不能讓有建單權的人順帶取得核准權。', f='依預覽建立，不可改價格與數量', fs='PROPOSED', fsrc=['CSV'], fr='工程以價格檢查碼確保內容未變。', ap='approve_req', so='approve', q=['Q1'], comp='核准需求與建立採購單合併', s='採購送出需求後，自己又按「核准並建立採購單」，就會變成自批。')
A('ACT-PO-112', 'R5', 'Edit', sc='request', who=[('Edit', PO)], rs='PROPOSED', rr=PMQ, f='備妥日、出貨日', fs='PROPOSED', fsrc=['CSV'], fr='工程只在草稿狀態寫入明細日期。', q=['Q6'], s='工廠延後一週，採購修改備妥日。')
A('ACT-C20-SITE-PRIORITY-W01', 'R12', 'Edit', sc='admin', rs='PROPOSED', rc='LOW', rsrc=['WB-APPR'], rr=ADMR + ' 控制沒有可見名稱。', f='站點分配優先順序', fs='PROPOSED', fsrc=['CSV'], fr='供給不足時優先順序決定哪個站點先拿貨。', q=['Q2'], s='管理員把美國站排第一，缺貨時日本站可能分不到。')

# ---- SKU --------------------------------------------------------------------
A('ACT-C20-SKU-DETAILS-W01', 'R10', 'Add Edit', sc='global', rsrc=['BR-SKU'], rr='已定調 SKU Details 由 PM 維護，新圖列10 也給 PM Add/Edit；取代舊草稿只有管理員。', f='SKU 主檔欄位；允許清單待定，不預設全欄', fs='PROPOSED', fsrc=['BR-SKU', 'CSV'], fr='來源只定責任人，沒有逐欄清單；工程還會寫庫存與倉庫，不列入。', comp='新增與編輯共用一個儲存', s='PM 修改產品尺寸；營運專員看得到但不能存。')
A('ACT-C20-SKU-DETAILS-W02', 'R10', 'Add Edit', sc='tax', who=[('Edit', ['PM', 'ADMIN'])], rs='CONFLICT', rc='LOW', rsrc=['BR-SKU', 'OD-Q10'], rr='按頁面屬 PM；但已定調稅務資料獨立管理，未指名維護人，不能只因按鈕在 SKU 頁就給 PM。', es='CONFLICT', er='寫入的是稅率與佣金費率，不是 SKU 主檔。', f='費率；不可由匯率更新覆蓋', fs='PROPOSED', fsrc=['OD-Q10', 'CSV'], fr='匯率與稅率分開；重疊優先序未定。', q=['Q3'], s='德國增值稅率變更，由 PM 還是財務更新？')
A('ACT-C20-SKU-REGIONAL-DETAILS-W01', 'R10', 'Edit Confirm', sc='site', who=[('Edit', ['OPS', 'PUR', 'SHIP', 'PM', 'ADMIN'])], rs='CONFLICT', rc='LOW', rsrc=['BR-SKU', 'WB-PRICE', 'IMG-R9'], rr='較早規則由營運專員（採購、船務繼承）改價；新圖列10 只給 PM；已定調的識別欄與合規欄都沒提到價格。候選為聯集，待選定。', es='CONFLICT', er='預覽、確認寫入、匯入三種操作；價格歸屬未定。', f='只限價格', fs='PROPOSED', fsrc=['WB-PRICE', 'CSV'], fr='較早規則明列只允許 price；同一通道的其他欄位不得順帶放行。', q=['Q3'], comp='預覽、匯入、確認寫入並列', s='營運專員把美國站由 29.99 改 27.99，預覽後才確認寫入。')
A('ACT-C20-SKU-REGIONAL-DETAILS-W02', 'R10', 'Edit', sc='site', who=[('識別欄 Edit', ['OPS', 'PUR', 'SHIP', 'ADMIN']), ('合規欄 Edit', ['PM', 'ADMIN'])], rs='CONFLICT', rc='MEDIUM', rsrc=['BR-SKU', 'IMG-R9', 'OD-REG'], rr='已定調識別欄與合規欄分工；列10 只給 PM，列9 又給主管。按鈕名稱是動態文字，無法判定寫哪一組。', es='CONFLICT', er='同一按鈕可能寫價格或其他站點欄位，須依欄位組拆開。', f='識別欄與合規欄分開授權；價格另議；逐欄歸屬清單待定', fs='CONFLICT', fsrc=['BR-SKU', 'CSV'], fr='欄位組已定，但來源沒有列出每組包含哪些欄。', q=['Q3'], comp='價格更新與站點資料更新共用按鈕', s='採購補 ASIN 屬識別欄；認證到期日屬合規欄，應由 PM 填。')

# ---- Shared components ------------------------------------------------------
A('ACT-C20-SH-CAMPAIGN-BUILDER-W01', 'R6', 'Add', sc='site', rs='PROPOSED', rr='列6 明寫添加 Campaign；控制沒有可見名稱，且可能同時修改既有活動。', f='新活動資料；修改既有活動沒有來源', fs='PROPOSED', fsrc=['IMG-R6E', 'CSV'], fr='列6 只有 Add；工程列出的庫存與採購單寫入疑為追蹤雜訊。', s='船務新增一檔促銷；改別人建立的活動沒有依據。')
R('ACT-INV-207', 'R8', 'stock', '送出超量被拒後，畫面自動顯示工廠可用量。', rs='PROPOSED', rr='系統提示，跟隨原動作與庫存讀取權，不另授權。')
R('ACT-IMP-001', None, 'none', '管理員下載空白匯入範本。', who=[('Read', ['ADMIN'])], x='Export', rs='PROPOSED', rc='LOW', rsrc=['IMG-R4E'], rr='空白範本與匯出現有資料風險不同；候選跟隨匯入角色。', es='PROPOSED', er='匯出現有資料沒有來源動詞，須與下載空白範本分開。', q=['Q2'], comp='空白範本與現有資料匯出並列')
A('ACT-IMP-002', None, '', x='Validate', sc='none', who=[('驗證', ['ADMIN'])], rs='PROPOSED', rc='LOW', rsrc=['IMG-R4E'], rr='驗證不寫入，但只服務於匯入，候選跟隨匯入角色。', es='PROPOSED', er='驗證通過不代表可以寫入。', f='無寫入欄位', fs='PROPOSED', fsrc=['CSV'], fr='工程標為讀取。', q=['Q2'], s='管理員驗證檔案，看到新增 20 列、更新 5 列。')
A('ACT-IMP-003', None, 'Import', sc='none', who=[('Import', ['ADMIN'])], rs='PROPOSED', rsrc=['IMG-R4E', 'IMG-R5E', 'IMG-R8', 'WB-APPR'], rr=IMPR, f='待定：依資料類型決定，不可用本列一次放行全部', fs='UNKNOWN', fsrc=['CSV'], fr='這是通用入口，實際欄位由各資料類型事件定義。', q=['Q2'], comp='採購單、海外倉、工廠、出貨路線共用入口', s='能匯入庫存的人，不應因此能匯入採購單。')
R('ACT-IMP-004', None, 'none', '匯入逾時，管理員查本批結果，不重傳。', who=[('Read', ['ADMIN'])], rs='PROPOSED', rc='LOW', rsrc=['IMG-R4E'], rr='候選跟隨匯入角色；是否讓其他人查詢沒有來源。', q=['Q2'])
R('ACT-IMP-005', None, 'none', '管理員查看上週是誰匯入。', who=[('Read', ['ADMIN'])], rs='PROPOSED', rc='LOW', rsrc=['IMG-R4E'], rr='候選跟隨匯入角色；是否讓其他人查詢沒有來源。', q=['Q2'])
A('ACT-INV-104', 'R8', 'Import', sc='stock', who=[('Import', ['ADMIN'])], rs='PROPOSED', rsrc=['WB-APPR', 'BR-STOCK'], rr=IMPR, es='PROPOSED', er='覆蓋、累加、只記帳三種模式後果不同，須分開授權。', f='海外倉庫存數量；原因與來源必留', fs='PROPOSED', fsrc=['BR-STOCK', 'CSV'], fr='工程每筆變更都有異動紀錄。', ap='stock', q=['Q2', 'Q8'], comp='SET、ADD、POST_ONLY 三種模式', s='管理員選錯「累加」，庫存變成兩倍。')
A('ACT-INV-205', 'R8', 'Import', sc='stock', who=[('Import', ['ADMIN'])], rs='PROPOSED', rsrc=['WB-APPR', 'BR-STOCK'], rr=IMPR, f='工廠庫存數量；原因與來源必留', fs='PROPOSED', fsrc=['BR-STOCK', 'CSV'], fr='工程寫入庫存與異動紀錄。', ap='stock', q=['Q2', 'Q8'], s='管理員匯入月底盤點檔，須先經核准。')
A('ACT-PO-302', 'R5', 'Import', sc='po', who=[('Import', ['ADMIN'])], rs='PROPOSED', rsrc=['WB-APPR'], rr=IMPR, f='採購單範本欄位；不可覆蓋已收貨數量', fs='PROPOSED', fsrc=['CSV'], fr='工程依範本寫採購表；精確欄名待定。', q=['Q2'], s='管理員匯入歷史 PO；是否需要先有核准的需求單，來源沒有說。')
A('ACT-SYS-002', None, '', nbr='系統自動檢查健康狀態，沒有人員決策。')
A('ACT-C20-SH-SITE-SKU-EDITOR-R01', 'R9', 'Read', sc='site', who=[('Read', ['OPS', 'SHIP', 'MGR', 'ADMIN'])], rs='PROPOSED', rc='LOW', rr='控制掛在儲存按鈕但工程只找到讀取；列9 沒寫 Read，由 Add/Edit 必須先讀推定。', es='PROPOSED', er='名稱與效果不一致，待工程確認後再定。', f='本列只證明讀取；儲存欄位見 ACT-MD-001', fs='PROPOSED', fsrc=['CSV'], fr='不可由儲存按鈕名稱推定可寫。', q=['Q3'], s='營運專員按儲存前，系統先重讀目前站點資料。')
A('ACT-PO-303', 'R8', 'Import', sc='stock', who=[('Import', ['ADMIN'])], rs='PROPOSED', rc='LOW', rsrc=['IMG-R5E', 'WB-APPR', 'BR-STOCK'], rr=IMPR + ' 頁面歸屬未定，同時影響採購單與工廠庫存。', es='PROPOSED', er='新收貨、開帳、更新未收量是三種業務決定，不可共用一個權限。', f='收貨量、開帳量、未收量依模式分開；精確欄名待定', fs='PROPOSED', fsrc=['CSV'], fr='開帳會改變起始庫存，須另案核准。', ap='stock', q=['Q2', 'Q8'], comp='新收貨、既有庫存開帳、更新未收量三種模式', s='誤把新收貨當成開帳，庫存會被重複計入。')
