# 逐頁互動事件（第 l 輪 LG，L-EVENT-HANDOFF）— 候選，未核准不外傳

**用途：** 給 Owner 逐頁填權限。每列保留原 ID（頁面 `PG-*`、控制 `CTL-*`、動作 `ACT-*`），由 `tools/build_events.cjs` 從既有清冊機械產生；完整欄位在 `EVENTS-BY-PAGE.csv`。

**Owner 只填六欄（表內右側六欄，目前全部空白）：** 角色、可做動作、公司／站點／倉庫範圍、可改欄位、核准、職責分離（SoD）。權限未定一律拒絕；actor 由 Server 可信身分推導，不接受前端自填。不代定新角色、不放行任何動作。

**證據等級：** 正式按鈕實點（隔離副本）只有 `CTL-851cf630d2` 一個（本機隔離 opt-in 副本，不是正式頁、不是 Live）；合成 harness 是合成頁面或 Node client，不代表正式頁已接線；靜態是 pin `dc5d7afd` 上的 git 靜態閉包；未知是 295 個接線 UNKNOWN（另見 `UNKNOWN-295-ENGINEERING.csv`，由工程處理，不請 Owner 判斷）。「沒有 inline handler」不當作純 UI。

**類型：** Load 讀取／Refresh 重新整理／Save 儲存／Submit 送出／Create 建立／Approve 核准或退回／Ready 備妥／Confirm 確認／Cancel 取消／Retry 重試／Import 匯入／Export 匯出／pure UI 純 UI（靜態候選）／UNKNOWN 未知。「未對到業務動作的控制項」列是同頁同類控制的分組（鍵＝頁面:類型:接線:證據），成員仍是原 `CTL-*`。

| 計數（腳本斷言） | 數量 |
|---|---:|
| 頁面入口 | 33 |
| 共用元件 | 17 |
| 控制 ID | 1551 |
| 動作 | 150 |
| 接線 UNKNOWN | 295 |
| 出貨優先工作表（k） | 159（150 動作＋9 Campaign 差異） |

## 1. Shipping Plan Review — shipping-plan（`PG-shipping-plan`）

控制 44；動作 15；UNKNOWN 1；已接寫入／讀取 12／0；路徑 showSection('shippingplan')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-SHIP-101`<br>CTL-6fdaf1801d CTL-04e55d6800 CTL-3a3fa382ea …(7) | Weekly Shipping Plan > page load / Reload / Refresh / on-way Retry — 按鈕：All Countries / C… | Refresh; Approve; Cancel; Retry; pure UI | getOperationDb;getTable | pre: session -> out: plans, lines, shipments, master tables；副作用：none | 合成 harness |  |  |  |  |  |  |
| `ACT-SHIP-102`<br>CTL-b1792f43f4 | Weekly Shipping Plan > Save (line qty) — 按鈕：Save | Save | updateShippingPlanLineQty | pre: plan editable -> out: shipping_plan_lines qty；寫：direct: shipping_plan_lines / possible via callees: carriers;import_batches;sku_detail… | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-103`<br>CTL-bf8d1c3bfb | Weekly Shipping Plan > Edit SKUs (mixed cartons editor) > Save — 按鈕：Edit SKUs | Save; pure UI | shippingPlan.mixedCartons.save;updateShippingPlanLineQty | pre: plan editable -> out: plan lines (mixed cartons)；寫：direct: shipping_plan_lines / possible via callees: carriers;import_batches;sku_det… | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-104`<br>CTL-a704d516f5 | Weekly Shipping Plan > Submit (with Confirm Overage dialog when factory stock exceeded) —… | Submit | updateShippingPlanLineQty;updateShippingPlanStatus | control transition: submit / pre: plan draft; overage needs a reason -> out: status pending approval；寫：direct: shipping_plan_lines;shipping… | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-105`<br>CTL-4b6794de12 | Weekly Shipping Plan > Approve — 按鈕：Approve | Approve | updateShippingPlanStatus ⇒ SHIP.PLAN.APPROVE.V1 / SHIP.DRAFT.FROM_APPROVED_PLAN.V1 | control transition: approve / pre: pending approval; COO one-level approval policy (auth UNKNOWN) -> out: plan approved -> Shipment Draft c… | 合成 harness |  |  |  |  |  |  |
| `ACT-SHIP-106`<br>CTL-bc16356a48 | Weekly Shipping Plan > Reject / Send Back — 按鈕：Reject | Approve | updateShippingPlanStatus | control transition: reject / pre: pending approval -> out: plan returned；寫：direct: shipping_plans / possible via callees: factory_stock;imp… | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-107`<br>CTL-6d37091ebf CTL-bd424e45b0 CTL-9da1dc14e0 | Weekly Shipping Plan > Cancel — 按鈕：Cancel | Save; Cancel | updateShippingPlanStatus | control transition: cancel / pre: plan not shipped -> out: plan cancelled；寫：direct: shipping_plans / possible via callees: factory_stock;im… | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-108`<br>CTL-1ea9ec39d2 | Weekly Shipping Plan > Done — 按鈕：Done | Save | completeShippingPlan | pre: plan shipped -> out: plan completed；寫：direct: shipping_plans / possible via callees: shipment_lines;shipments;shipping_plan_lines；副作用：… | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-109`<br>CTL-851cf630d2 | Weekly Shipping Plan > Retry shipment creation — 按鈕：Retry Shipment Draft | Retry | createShipmentFromPlan ⇒ SHIP.DRAFT.FROM_APPROVED_PLAN.V1 | pre: plan approved, shipment missing -> out: Shipment Draft (CREATED or REUSED), reservation；寫：direct: shipping_plans / possible via callee… | 正式按鈕實點（隔離副本） |  |  |  |  |  |  |
| `ACT-SHIP-110`<br>CTL-609b04e5b3 | Weekly Shipping Plan > + Add Note > check mark — 按鈕：✓ | Save | appendShippingPlanNote | pre: plan exists -> out: plan note appended；寫：direct: shipping_plans；副作用：ScriptProperties(router source-revision fence) | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-111`<br> | Weekly Shipping Plan > rate card / service options (read) | UNKNOWN | shippingPlan.rateCardOptions | pre: plan exists -> out: carrier/method/price options；寫：possible via callees: carrier_lead_times;carriers;shipping_plan_lines;sku_details;w… | 未知 |  |  |  |  |  |  |
| `ACT-SHIP-112`<br>CTL-7e71a7bca6 | Weekly Shipping Plan > rate card > Save — 按鈕：Save | Save | shippingPlan.selectRateCard | pre: option chosen -> out: plan carrier/rate card (+customs) in one call；寫：possible via callees: carrier_lead_times;carriers;shipping_plan_… | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-113`<br>CTL-3508d88c5c | Weekly Shipping Plan > Save Transport (service only, no card) — 按鈕：Save Transport | Save | shippingPlan.selectRateCard | pre: service chosen -> out: plan service fields；寫：possible via callees: carrier_lead_times;carriers;shipping_plan_lines;sku_details;warehou… | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-114`<br> | Weekly Shipping Plan > customs type change (save) | UNKNOWN | shippingPlan.selectRateCard | pre: plan exists -> out: plan customs re-validated/re-priced or saved UNPRICED；寫：possible via callees: carrier_lead_times;carriers;shipping… | 未知 |  |  |  |  |  |  |
| `ACT-SHIP-190`<br>CTL-9564f8297e | Weekly Shipping Plan > legacy plan cards Submit / Cancel / Approve / Send Back / Done / A… | Submit | none (client-only) | pre: legacy (non-DB) render path -> out: browser sessionStorage only；寫：none (no server call; server writes none; sessionStorage 'allShippin… | 未知 |  |  |  |  |  |  |
| 分組 3 控制<br>CTL-e7d471f21e CTL-676d0dbf33 … | 未對到業務動作的控制項：取消／移除（CLIENT_UI_STATIC_CANDIDATE）；標籤例：✕ / [no visible text; listener on box.q… | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-e82fd88496 CTL-d2563bbf2b | 未對到業務動作的控制項：建立（CLIENT_UI_STATIC_CANDIDATE）；標籤例：+ Add Note | Create | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-56cd6285f9 | 未對到業務動作的控制項：重試（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Retry | Retry | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-74192985cf | 未對到業務動作的控制項：儲存（CLIENT_STORAGE_WRITE）；標籤例：✓ | Save | - | 副作用：browser storage write x1 | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-f8acaf0bab | 未對到業務動作的控制項：儲存（CLIENT_UI_STATIC_CANDIDATE）；標籤例：DHL FedEx UPS Maersk | Save | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-4a11a9bb80 | 未對到業務動作的控制項：未知（HANDLER_NOT_FOUND_AT_PIN）；標籤例：Refresh | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 12 控制<br>CTL-9f96d02eac CTL-e041d72ef1 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[#spStatusFilter] / Expand / {expr} … | pure UI | - | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-79d7e5c627 CTL-57c729186e | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_WITH_RERENDER_READ）；標籤例：Expand / {expr} | pure UI | shippingPlan.rateCardOptions | - | 靜態 |  |  |  |  |  |  |

## 2. Shipment Overview — shipping-history（`PG-shipping-history`）

控制 91；動作 22；UNKNOWN 2；已接寫入／讀取 17／18；路徑 showShipmentOverview()。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-SHIP-201`<br>CTL-5499dd3d1a CTL-278311588d CTL-64a8b15043 …(7) | Shipment (Shipping History / Shipment Overview) > page load / Reload / Retry / View Docum… | Load; Save; Confirm; Retry | shipment.workspace.get;getOperationDb | pre: session -> out: shipment workspace；副作用：none | 合成 harness |  |  |  |  |  |  |
| `ACT-SHIP-202`<br>CTL-7a753048f7 CTL-656aed8ffb CTL-5d5e1758cc …(5) | Shipment > edit fields (box no, IDs, ETD/ETA, destination) > Save; Use suggested ETA fill… | Save; Ready; Cancel | updateShipment ⇒ SHIP.SHIPMENT.MARK_READY.V1 | pre: shipment draft -> out: shipments / shipment_lines; reservation moves on source change；寫：direct: shipment_lines;shipments / possible vi… | 合成 harness |  |  |  |  |  |  |
| `ACT-SHIP-203`<br>CTL-083cd0e618 | Shipment > Cancel shipment draft — 按鈕：'Cancel Shipment Draft | Save; Cancel | cancelShipmentDraft ⇒ SHIP.DRAFT.CANCEL.V1 / SHIP.SHIPMENT.READY_CANCEL.V1 / SHIP.SHIPMENT.EXTERNAL_OPS_FACT.… | pre: shipment draft -> out: shipment cancelled; reservations released; allocations released; plans -> pending_approval (WB)；寫：direct: shipm… | 合成 harness |  |  |  |  |  |  |
| `ACT-SHIP-204`<br>CTL-8808c1fed1 CTL-33ee00d2f6 CTL-9bffdac4fa …(4) | Shipment > rate card Edit / Re-check (read only) / Read executing carrier (read only) — 按… | Load | shipment.rateCardOptions | pre: shipment exists -> out: rate card options；寫：possible via callees: carrier_lead_times;carrier_rate_cards;carriers;shipment_lines;shipme… | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-205`<br>CTL-b4e4aa8d1c | Shipment > Use this rate card / Save service — 按鈕：Use this rate card | Confirm | shipment.selectRateCard | pre: option chosen -> out: shipment rate card fields；寫：possible via callees: carrier_rate_cards;carriers;shipment_lines;shipments;sku_detai… | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-206`<br>CTL-9fd59f2079 CTL-b1c9962666 CTL-6fa88f663c …(4) | Shipment > Continue without quote > Continue (unpriced release, reason + acknowledgement)… | Load; Save; Confirm; pure UI | shipment.selectRateCard | pre: no applicable card; explicit acknowledgement -> out: shipment released unpriced；寫：possible via callees: carrier_rate_cards;carriers;sh… | 合成 harness |  |  |  |  |  |  |
| `ACT-SHIP-207`<br>CTL-40961cf02f | Shipment > assign carrier (fill blank carrier, reason) — 按鈕：{expr} | Save | shipment.assignCarrier | pre: carrier blank -> out: shipment carrier；寫：possible via callees: shipments；副作用：ScriptProperties(router source-revision fence) | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-208`<br>CTL-9404cafb33 | Shipment > Report position (manual) — 按鈕：Report position | Save | shipment.route.advance | pre: shipment dispatched -> out: route position；寫：direct: shipment_routes;shipments；副作用：ScriptProperties(router source-revision fence) | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-209`<br> | Shipment > Release this hold (only on server evidence) | UNKNOWN | none (client-only) | pre: local hold present -> out: browser hold cleared；寫：none (no server call; browser state only)；副作用：none | 未知 |  |  |  |  |  |  |
| `ACT-SHIP-210`<br>CTL-8365bf867b CTL-a6f1a827de CTL-278311588d …(8) | Shipment > manual position Re-check (read only) — 按鈕：Re-check (read only) / Release this … | Load; Save; Confirm | shipment.workspace.get | pre: manual report held -> out: shipment + routes readback；副作用：none | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-301`<br>CTL-278311588d CTL-9bffdac4fa CTL-40fb2c75c6 …(10) | Shipment > Confirm & Dispatch (composite: pre-read, Save, PO allocation, Confirm) — 按鈕：Re… | Load; Save; Confirm | shipment.workspace.get;updateShipment;generateShipmentLineAllocations;confirmShipmentAndDispatch;shipment.con… | pre: server status ready_to_ship (pre-read); rate card re-checked; TBA acknowledgement; no local dispatch hold -> out: shipment dispatched;… | 合成 harness |  |  |  |  |  |  |
| `ACT-SHIP-302`<br>CTL-467bb12e9d CTL-b1c9962666 CTL-6fa88f663c …(5) | Shipment > Confirm & Dispatch step 2 (Preparing PO allocation) — 按鈕：Confirm Shipment 🚢 | Load; Save; Confirm | generateShipmentLineAllocations ⇒ SHIP.SHIPMENT.CONFIRM.V1 | pre: step 1 saved -> out: shipment_line_allocations rebuilt；寫：direct: shipment_line_allocations / possible via callees: shipment_lines;ship… | 合成 harness |  |  |  |  |  |  |
| `ACT-SHIP-303`<br>CTL-467bb12e9d CTL-9ef70af157 CTL-c96986ba73 | Shipment > Confirm & Dispatch step 3 (sync path, when async capability unavailable) — 按鈕：… | Save; Confirm | confirmShipmentAndDispatch ⇒ SHIP.SHIPMENT.CONFIRM.V1 | pre: allocation ok or legal overseas transfer -> out: shipment executed; reservation consumed / factory delta + movement；寫：direct: purchase… | 合成 harness |  |  |  |  |  |  |
| `ACT-SHIP-304`<br>CTL-467bb12e9d CTL-9ef70af157 | Shipment > Confirm & Dispatch step 3 (async accept, SHIP-CONFIRM-ASYNC-V1) | Save; Confirm | shipment.confirm.accept ⇒ SHIP.SHIPMENT.CONFIRM.V1 | pre: capability shipmentConfirmAsync available; guard allows action; recovery storage writable -> out: confirm job queued; worker (trigger)… | 合成 harness |  |  |  |  |  |  |
| `ACT-SHIP-305`<br>CTL-ee9ebb8f5e CTL-a1e5c761ae CTL-6b6e8cdd18 …(9) | Shipment > Confirm progress Check Status — 按鈕：{expr} / Check Status | Load; Save; Confirm; pure UI | shipment.confirm.job.status | pre: async job accepted / unknown -> out: job state；副作用：none | 合成 harness |  |  |  |  |  |  |
| `ACT-SHIP-306`<br>CTL-198d10f91b | Shipment > Acknowledge Result — 按鈕：Acknowledge Result | Confirm | none (client-only) | pre: job terminal -> out: local recovery record cleared；寫：none (no server call; localStorage only)；副作用：none | 未知 |  |  |  |  |  |  |
| `ACT-SHIP-307`<br>CTL-75776225ca | Shipment > dispatch proof / Check status (confirm dialog) | Confirm | shipment.dispatch.status | pre: shipment exists -> out: dispatch status；寫：possible via callees: shipment_lines；副作用：none | 未知 |  |  |  |  |  |  |
| `ACT-SHIP-401`<br>CTL-7d72a2e112 | Shipment > generate shipment documents (Ship action) — 按鈕：Generate | Save | shipmentDocument.generate | pre: shipment confirmed -> out: generated_documents rows + Drive files；副作用：Drive(write); UrlFetch; ScriptProperties(router source-revision … | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-402`<br>CTL-ea9ce82403 CTL-5ea3f90da6 CTL-29448187fb | Shipment > Generate Documents / Retry / Regenerate (document status panel) — 按鈕：Retry / G… | Retry | document.retry | pre: document failed or missing; Production gate: related_entity_type shipment only -> out: document regenerated；寫：possible via callees: sh… | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-403`<br>CTL-8145ac413e | Shipment > Check Status (documents) — 按鈕：Check Status | Load; Save | document.list | pre: shipment exists -> out: document list；副作用：ScriptProperties(router source-revision fence) | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-404`<br>CTL-34999be28e CTL-e1bb2e1ea7 CTL-f71c6a5c45 | Shipment > document values check / diagnose (read only) — 按鈕：Diagnose (read only) / Diagn… | Load | shipment.documentValues.check;document.diagnostic.shipment | pre: shipment exists -> out: diagnostic report；寫：possible via callees: carrier_rate_cards;carriers;shipment_lines;sku_details;warehouses；副作… | 靜態 |  |  |  |  |  |  |
| `ACT-SYS-001`<br>CTL-467bb12e9d CTL-9ef70af157 CTL-ea81e8a4b3 …(4) | (automatic) client capabilities read before Confirm / page boot — 按鈕：Confirm Shipment 🚢 | Save; Confirm; Export | getClientCapabilities | pre: session -> out: capability flags；副作用：none | 合成 harness |  |  |  |  |  |  |
| 分組 4 控制<br>CTL-cca80f18c4 CTL-12d27f15f3 … | 未對到業務動作的控制項：取消／移除（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Cancel / [no visible text; listener on … | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-a4438afd7e | 未對到業務動作的控制項：取消／移除（CLIENT_UI_WITH_RERENDER_READ）；標籤例：[no visible text; listener on cancel] | Cancel | shipment.workspace.get;system.sourceRevision | - | 靜態 |  |  |  |  |  |  |
| 分組 3 控制<br>CTL-21aa118dbc CTL-131aae22dd … | 未對到業務動作的控制項：確認（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on overlay] / [… | Confirm | - | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-5ab3afca13 CTL-5473dc4791 | 未對到業務動作的控制項：確認（CLIENT_UI_WITH_RERENDER_READ）；標籤例：[no visible text; listener on document.g… | Confirm | shipment.workspace.get;system.sourceRevision;shipment.rateCardOptions | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-0532f859e0 | 未對到業務動作的控制項：匯出（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Download / Open | Export | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-3b4a1cd080 | 未對到業務動作的控制項：匯入（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Import Shipment | Import | - | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-faf4e91e6a CTL-ce2fceaafe | 未對到業務動作的控制項：未知（NO_BINDING_FOUND）；標籤例：Search SKU... / Search | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 30 控制<br>CTL-f8d632722a CTL-8d70509ac5 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：⋯ More Options / ' : b.start; var en… | pure UI | - | - | 靜態 |  |  |  |  |  |  |
| 分組 5 控制<br>CTL-ca9346ded4 CTL-2e31472608 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_WITH_RERENDER_READ）；標籤例：{expr} {expr} / Expand / {expr} / … | pure UI | shipment.rateCardOptions;shipment.workspace.get;system.sourceRevision | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-07d7f68093 | 未對到業務動作的控制項：純 UI（候選）（STATIC_BOUND_VIA_JS_LISTENER）；標籤例：Last 30 days ▼ | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 3. Shipment Workspace — shipment-draft（`PG-shipment-draft`）

控制 0；動作 0；UNKNOWN 0；已接寫入／讀取 0／0；路徑 showShipmentDraft()。

（本頁在 pin 上沒有抽到控制項，也沒有動作；no controls extracted | no page JS of its own; the workspace is rendered by shipping-history.js (SH_DRAFT_STATUSES, #shipment-draft-section)）

## 4. Global Shipment Tracking — global-logistics-map（`PG-global-logistics-map`）

控制 41；動作 9；UNKNOWN 2；已接寫入／讀取 6／5；路徑 showSection('global-logistics-map')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-INV-010`<br>CTL-1e0a426d76 CTL-98acabc031 CTL-3f0ca12645 | Global Logistics Map > Receive All / Save Receipt | Save; pure UI | shipment.receipt.update | pre: shipment arrived; one write per shipment -> out: shipment_lines received, shipments status, overseas stock posted (auto-creates row)；寫… | 未知 |  |  |  |  |  |  |
| `ACT-INV-011`<br>CTL-cc3bdced12 | Global Logistics Map > 收貨診斷（唯讀下載） | Export | shipment.receipt.diagnose | pre: shipment exists -> out: receipt diagnostic；寫：possible via callees: shipment_line_allocations;shipment_lines;shipments；副作用：none | 未知 |  |  |  |  |  |  |
| `ACT-SHIP-501`<br> | Global Logistics Map > load / Retry / filters / Details / View planned route | UNKNOWN | getOperationDb;getTable | pre: session -> out: shipments, routes, templates, events；副作用：none | 未知 |  |  |  |  |  |  |
| `ACT-SHIP-502`<br>CTL-1e0a426d76 CTL-798d9b44fe CTL-7421798c1b …(5) | Global Logistics Map > Update Position / Report Position | Save; pure UI | shipment.route.advance | pre: shipment in transit; one write per shipment at a time -> out: shipment_routes progress / events；寫：direct: shipment_routes;shipments；副作… | 未知 |  |  |  |  |  |  |
| `ACT-SHIP-503`<br>CTL-1e0a426d76 CTL-438b842fd5 CTL-98acabc031 …(4) | Global Logistics Map > Update ETA | Save; pure UI | shipment.eta.update | pre: shipment in transit -> out: shipment ETA；寫：direct: shipments；副作用：ScriptProperties(router source-revision fence) | 未知 |  |  |  |  |  |  |
| `ACT-SHIP-504`<br>CTL-2b95e474c6 CTL-0643df2deb CTL-3ac22ad57c | Global Logistics Map > 建立追蹤路線 > 預覽 / 使用人工物流 預覽 (validate) | Load | import.validate | pre: shipment without route -> out: validation preview；副作用：none | 未知 |  |  |  |  |  |  |
| `ACT-SHIP-505`<br>CTL-be2b688331 CTL-98acabc031 CTL-3f0ca12645 | Global Logistics Map > 建立追蹤路線 > 確認建立 | Load; Save; pure UI | import.commit | pre: preview valid; Production gate: shipment ROUTE_INIT scope -> out: shipment route rows；副作用：ScriptProperties(router source-revision fenc… | 未知 |  |  |  |  |  |  |
| `ACT-SHIP-506`<br>CTL-e1e2715c91 CTL-b2359ce9c4 CTL-be2b688331 | Global Logistics Map > 建立追蹤路線 > 查詢結果 | Load; Save | import.receipt.get | pre: commit outcome unknown -> out: receipt；副作用：none | 未知 |  |  |  |  |  |  |
| `ACT-SHIP-507`<br> | Global Logistics Map > Download Position Diagnostics | UNKNOWN | none (client-only) | pre: map loaded -> out: downloaded file；寫：none (no server call)；副作用：none | 未知 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-a90236ac0c | 未對到業務動作的控制項：未知（HANDLER_EXPR_UNRESOLVED）；標籤例：[no visible text; listener on b] | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-0836ae1df2 | 未對到業務動作的控制項：未知（NO_BINDING_FOUND）；標籤例：↻ Refresh | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 24 控制<br>CTL-3adb8bbed5 CTL-f09df7ccfd … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on b] / [… | pure UI | - | 副作用：browser storage write x2 | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-4a5d3ff892 CTL-2786dfe826 | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_WITH_RERENDER_READ）；標籤例：[no visible text; listener on rb] … | pure UI | getTable;shipment.workspace.get | - | 靜態 |  |  |  |  |  |  |

## 5. Site Inventory — inventory-replenishment（`PG-inventory-replenishment`）

控制 127；動作 21；UNKNOWN 29；已接寫入／讀取 11／13；路徑 showSection('ops')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-MD-001`<br>CTL-cdf806f950 | Site Inventory > Add/Edit SKU > Save — 按鈕：Add SKU | Submit | importMarketplaceSkusBatch;upsertMarketplaceSku | pre: SKU form -> out: marketplace_skus；寫：direct: fc_regular_forecast;marketplace_skus;pricing_list；副作用：ScriptProperties(write); ScriptPrope… | 靜態 |  |  |  |  |  |  |
| `ACT-MD-002`<br>CTL-91eb9841c1 | Site Inventory > Edit SKU model > Save — 按鈕：Save | Save | updateMarketplaceSkuModel | pre: SKU row -> out: marketplace_skus model；寫：direct: marketplace_skus；副作用：ScriptProperties(router source-revision fence) | 靜態 |  |  |  |  |  |  |
| `ACT-MD-003`<br>CTL-7dcd227395 CTL-ce498fb940 CTL-7191f86e36 …(6) | Site Inventory > Delete SKU — 按鈕：Add SKU / Import SKU / Edit SKU / ⚠ Delete SKU / Add Mar… | Create; Cancel; Import; pure UI | importMarketplaceSkusBatch | pre: SKU row -> out: marketplace_skus；寫：direct: fc_regular_forecast;marketplace_skus;pricing_list；副作用：ScriptProperties(write); ScriptProper… | 靜態 |  |  |  |  |  |  |
| `ACT-MD-004`<br>CTL-b6edae4f0c | Site Inventory > Import SKUs — 按鈕：Import | Import | importMarketplaceSkusBatch | pre: file parsed -> out: marketplace_skus；寫：direct: fc_regular_forecast;marketplace_skus;pricing_list；副作用：ScriptProperties(write); ScriptPr… | 靜態 |  |  |  |  |  |  |
| `ACT-MD-005`<br>CTL-9bfefe8e4b | Site Inventory > Marketplace > Save — 按鈕：Add Marketplace | Create | upsertMarketplace | pre: marketplace form -> out: marketplaces；寫：direct: marketplaces；副作用：ScriptProperties(router source-revision fence) | 靜態 |  |  |  |  |  |  |
| `ACT-MD-006`<br> | Site Inventory > Sync regional details | UNKNOWN | syncMarketplaceSkusToSkuRegionalDetails | pre: none -> out: sku_regional_details；副作用：ScriptProperties(router source-revision fence) | 未知 |  |  |  |  |  |  |
| `ACT-SHIP-001`<br>CTL-07ab79feec CTL-7d2279cc91 CTL-2de0dccfa0 …(12) | Site Inventory > Search (apply scope) / reload — 按鈕：Retry / Check status / Check what the… | Load; Cancel; Retry | inventoryScope.registry.get;inventoryReplenishment.workspace.get;getShippingAllocationDraftWorkspace;recommen… | pre: scope chosen -> out: workspace, registry, allocation draft workspace, recommendation workspace；寫：possible via callees: fc_regular_fore… | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-002`<br>CTL-b432c22c0b CTL-572f628996 CTL-c0e4a09acf | Site Inventory > Calculate (recalculate inventory gap) — 按鈕：AI Plan / Recalculate Current… | Save | inventoryReplenishmentGap.job.start | pre: scope applied; no job running -> out: gap job runId；寫：possible via callees: fc_regular_forecast;marketplace_skus；副作用：Trigger(create/de… | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-003`<br>CTL-b432c22c0b CTL-572f628996 CTL-c0e4a09acf …(4) | Site Inventory > Calculate progress / gap read — 按鈕：AI Plan / Recalculate Current Scope /… | Load; Save | gapJob.status.get;inventoryReplenishmentGap.get | pre: job started -> out: job state, gap rows；寫：possible via callees: fc_regular_forecast;marketplace_skus；副作用：Trigger(create/delete); Scrip… | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-004`<br>CTL-7ab59cdee3 CTL-d866bc430c | Site Inventory > Cancel Calculate / manual reset — 按鈕：Cancel | Save; Cancel | inventoryReplenishmentGap.job.cancel | pre: job running or stuck -> out: job cancelled；寫：possible via callees: fc_regular_forecast;marketplace_skus；副作用：Trigger(create/delete); Sc… | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-005`<br>CTL-b432c22c0b CTL-572f628996 CTL-c0e4a09acf | Site Inventory > AI Plan (weekly route advice) — 按鈕：AI Plan / Recalculate Current Scope /… | Save | weeklyAiPlan.generate ⇒ fc readPlanningDemand + sealFcBatch / buildFcReport / verifyFcReportProvenance | pre: gap ready; AI-plan DB generation flags (config, restricted) -> out: advice / draft (success:false ALL_BLOCKED is normal)；寫：possible vi… | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-006`<br>CTL-ef6a31f5ce | Site Inventory > + Add Route — 按鈕：+ Add Route | Save; UNKNOWN | upsertShippingAllocationDraftAtomic | pre: Execution Plan loaded -> out: shipping_allocation_drafts + lines；副作用：ScriptProperties(router source-revision fence) | 未知（含 UNKNOWN 1） |  |  |  |  |  |  |
| `ACT-SHIP-007`<br> | Site Inventory > route edit / Finish route (save one route group) | UNKNOWN | upsertShippingAllocationDraftAtomic | pre: route open -> out: draft header + lines；副作用：ScriptProperties(router source-revision fence) | 未知 |  |  |  |  |  |  |
| `ACT-SHIP-008`<br>CTL-a623c7096b CTL-7ae49d39db | Site Inventory > draft quantity edits (deferred flush save) — 按鈕：{expr} / × | Save; Cancel; UNKNOWN | upsertShippingAllocationDraftAtomic;upsertShippingAllocationDraftLines | pre: dirty draft -> out: draft rows；寫：direct: shipping_allocation_drafts；副作用：ScriptProperties(router source-revision fence) | 靜態（含 UNKNOWN 1） |  |  |  |  |  |  |
| `ACT-SHIP-009`<br>CTL-7ae49d39db | Site Inventory > remove route line — 按鈕：× | Save; Cancel | upsertShippingAllocationDraftAtomic | pre: saved route line -> out: line cancelled；副作用：ScriptProperties(router source-revision fence) | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-010`<br> | Site Inventory > remove whole route (header cancel) | UNKNOWN | upsertShippingAllocationDraftAtomic | pre: saved route -> out: route cancelled；副作用：ScriptProperties(router source-revision fence) | 未知 |  |  |  |  |  |  |
| `ACT-SHIP-011`<br>CTL-1ec751914a | Site Inventory > Submit Plan — 按鈕：Submit Plan | Submit | submitAllocationDraftsToShippingPlans | pre: ONE station (country+marketplace) applied; every route finished; no duplicate rows; carrier lanes; submit gate -> out: shipping_plans … | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-012`<br>CTL-1ec751914a CTL-2f39f48914 CTL-9246a96f9a | Site Inventory > legacy allocation workspace adapter (save / save lines / cancel) — 按鈕：Su… | Submit; Cancel; Retry | upsertShippingAllocationDraft;upsertShippingAllocationDraftLines;cancelShippingAllocationDraft | pre: legacy adapter path -> out: draft rows；寫：direct: shipping_allocation_drafts；副作用：ScriptProperties(router source-revision fence) | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-013`<br>CTL-648e58aa5d | Site Inventory > demand allocation rules > Save — 按鈕：Save | Save | replenishmentDemandAllocation.save | pre: config open -> out: replenishment_demand_allocation rows；副作用：ScriptProperties(write); ScriptProperties(router source-revision fence) | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-014`<br> | Site Inventory > warehouse allocation config (read) | UNKNOWN | warehouseAllocation.get | pre: session -> out: config；副作用：ScriptProperties(write) | 未知 |  |  |  |  |  |  |
| `ACT-SYS-003`<br> | (automatic) source revision probe (Site Inventory, Shipment) | Load | system.sourceRevision | pre: session -> out: source_revision, inventory_display_revision；副作用：none | 未知 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-1de3fbc5f2 CTL-5408a0009c | 未對到業務動作的控制項：取消／移除（CLIENT_STORAGE_WRITE）；標籤例：Discard my local change and load the server v… | Cancel | - | 副作用：browser storage write x2 | 靜態 |  |  |  |  |  |  |
| 分組 6 控制<br>CTL-3a0aca04f5 CTL-509b87ee3d … | 未對到業務動作的控制項：取消／移除（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Cancel / × | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-33e1fe7010 | 未對到業務動作的控制項：取消／移除（CLIENT_UI_WITH_RERENDER_READ）；標籤例：[no visible text; listener on clear] | Cancel | gapJob.status.get | 副作用：browser storage write x1 | 靜態 |  |  |  |  |  |  |
| 分組 5 控制<br>CTL-51c1375eb1 CTL-575b507df8 … | 未對到業務動作的控制項：建立（CLIENT_UI_STATIC_CANDIDATE）；標籤例：New Like New / Enter SKU... / Select marke… | Create | - | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-822dd8e5c4 CTL-5de0e84ce8 | 未對到業務動作的控制項：匯出（CLIENT_FILE_EXPORT）；標籤例：Download CSV Template / 對帳明細 | Export | - | 副作用：file download x2 | 靜態 |  |  |  |  |  |  |
| 分組 3 控制<br>CTL-b44146755b CTL-0d2a10e980 … | 未對到業務動作的控制項：匯入（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Select Country / Select Marketplace / Close | Import | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-e7276d04b5 | 未對到業務動作的控制項：讀取（CLIENT_UI_WITH_RERENDER_READ）；標籤例：{expr} | Load | inventoryReplenishment.workspace.get;inventoryScope.registry.get | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-d28f686a2b | 未對到業務動作的控制項：重新整理（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Refresh | Refresh | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-f51e4d7938 | 未對到業務動作的控制項：重試（CLIENT_UI_WITH_RERENDER_READ）；標籤例：Retry search | Retry | getTable;inventoryReplenishment.workspace.get;inventoryReplenishmentGap.get;inventoryScope.registry.get;recom… | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-34b0c585a9 | 未對到業務動作的控制項：未知（DYNAMIC_DISPATCH）；標籤例：{expr} | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-61932c8960 | 未對到業務動作的控制項：未知（HANDLER_NOT_FOUND_AT_PIN）；標籤例：[no visible text; listener on window] | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 25 控制<br>CTL-9cced75976 CTL-82d162c438 … | 未對到業務動作的控制項：未知（STATIC_VALUE_OR_DOM_REF_ONLY）；標籤例：US UK DE / [#replen-add-marketplace-id t… | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 3 控制<br>CTL-2cfd3cee65 CTL-85dac7e842 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_STORAGE_WRITE）；標籤例：[no visible text; listener on statusItem] … | pure UI | gapJob.status.get;inventoryReplenishmentGap.get;system.sourceRevision | 副作用：browser storage write x3 | 靜態 |  |  |  |  |  |  |
| 分組 33 控制<br>CTL-f25b172be0 CTL-91107a32b4 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：All SKU Over 90+ Over 180+ / ✦ AI Su… | pure UI | - | - | 靜態 |  |  |  |  |  |  |
| 分組 4 控制<br>CTL-78a43631cb CTL-84527b1da1 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_WITH_RERENDER_READ）；標籤例：Search / {expr} | pure UI | getTable;inventoryReplenishment.workspace.get;inventoryReplenishmentGap.get;inventoryScope.registry.get;recom… | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-8847d30714 | 未對到業務動作的控制項：純 UI（候選）（NAVIGATION）；標籤例：Administration → Site Priority | pure UI | - | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-461661d3d9 CTL-ed2c96c872 | 未對到業務動作的控制項：純 UI（候選）（STATIC_BOUND_VIA_JS_LISTENER）；標籤例：[#replenCountry] / [#replenMarketp… | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 6. Shipment Grouping — shipment-grouping（`PG-shipment-grouping`）

控制 10；動作 2；UNKNOWN 8；已接寫入／讀取 1／1；路徑 showSection('shipment-grouping')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-SHIP-601`<br>CTL-d837db7898 | Shipment Grouping > policy (read) | Refresh | shipment.consolidationPolicy.get | pre: session -> out: consolidation policy + version；副作用：ScriptProperties(write) | 靜態 |  |  |  |  |  |  |
| `ACT-SHIP-602`<br>CTL-19de26f061 | Shipment Grouping > Save | Save | shipment.consolidationPolicy.save | pre: policy loaded -> out: policy saved；副作用：ScriptProperties(write); ScriptProperties(router source-revision fence) | 靜態 |  |  |  |  |  |  |
| 分組 8 控制<br>CTL-b41c633dca CTL-fba0aae0d9 … | 未對到業務動作的控制項：未知（NO_BINDING_FOUND）；標籤例：[no visible text <form>] / Separate / Same Company /… | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |

## 7. Carrier Rate Card — carrier-rate-card（`PG-carrier-rate-card`）

控制 72；動作 5；UNKNOWN 12；已接寫入／讀取 2／0；路徑 showSection('carrier-rate-card')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-CARR-001`<br> | Carrier Rate Card > load / Refresh / Retry / Show lead times | UNKNOWN | getTable;getOperationDb | pre: session -> out: carriers, rate cards, lead times；副作用：none | 未知 |  |  |  |  |  |  |
| `ACT-CARR-002`<br>CTL-300114c4e8 | Carrier Rate Card > Save Prices / New Service / Add Rate | Save | importCarrierRateCards | pre: edits made -> out: carrier_rate_cards rows；寫：direct: carrier_rate_cards / possible via callees: carriers；副作用：ScriptProperties(router s… | 靜態 |  |  |  |  |  |  |
| `ACT-CARR-003`<br> | Carrier Rate Card > Import template | UNKNOWN | importCarrierRateCards | pre: file parsed -> out: carrier_rate_cards rows；寫：direct: carrier_rate_cards / possible via callees: carriers；副作用：ScriptProperties(router … | 未知 |  |  |  |  |  |  |
| `ACT-CARR-004`<br>CTL-88ac0081da | Carrier Rate Card > Export update / master template — 按鈕：Export Update (CSV) | Export | none (client-only) | pre: data loaded -> out: downloaded file；寫：none (no server call)；副作用：none | 未知 |  |  |  |  |  |  |
| `ACT-CARR-005`<br>CTL-6149f2d9ba | Carrier Rate Card > lead time Edit > Save — 按鈕：Save | Save | carrierLeadTime.upsert | pre: lead time row -> out: carrier_lead_times row；副作用：ScriptProperties(router source-revision fence) | 靜態 |  |  |  |  |  |  |
| 分組 10 控制<br>CTL-0c4e7dae3f CTL-9f4e4c1c3b … | 未對到業務動作的控制項：取消／移除（CLIENT_UI_STATIC_CANDIDATE）；標籤例：× / Clear / Cancel | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 3 控制<br>CTL-439cd47efb CTL-a16bf90dc9 … | 未對到業務動作的控制項：建立（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Add Lead Time / [no visible text; listener… | Create | - | - | 靜態 |  |  |  |  |  |  |
| 分組 4 控制<br>CTL-530c1816f2 CTL-0aa2299abb … | 未對到業務動作的控制項：匯出（CLIENT_FILE_EXPORT）；標籤例：Export Update (XLSX) / Export Master (CSV) / Downl… | Export | - | 副作用：file download x4 | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-81812b11da | 未對到業務動作的控制項：匯出（CLIENT_FILE_READ）；標籤例：[#crcImportFile type=file] | Export | - | 副作用：local file read x1 | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-f43a9e0c37 CTL-409e45e5c0 | 未對到業務動作的控制項：匯出（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Master Template / Import Template | Export | - | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-037961d3f5 CTL-3027805228 | 未對到業務動作的控制項：匯入（CLIENT_FILE_READ）；標籤例：Import | Import | - | 副作用：local file read x2 | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-edb2d6e31d | 未對到業務動作的控制項：重新整理（CLIENT_UI_WITH_RERENDER_READ）；標籤例：[no visible text; listener on d.queryS… | Refresh | getTable | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-5ccc545617 CTL-d59524f039 | 未對到業務動作的控制項：重試（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Retry | Retry | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-baa229b18f | 未對到業務動作的控制項：重試（CLIENT_UI_WITH_RERENDER_READ）；標籤例：Retry | Retry | getTable | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-3c258be675 CTL-b012406fb9 | 未對到業務動作的控制項：儲存（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Update Rate Card / Close | Save | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-2211e52571 | 未對到業務動作的控制項：儲存（CLIENT_UI_WITH_RERENDER_READ）；標籤例：Update Price/Service | Save | getTable | - | 靜態 |  |  |  |  |  |  |
| 分組 8 控制<br>CTL-2d03e54977 CTL-a625733d64 … | 未對到業務動作的控制項：未知（NO_BINDING_FOUND）；標籤例：[#crcLtId type=hidden] / CN / JP / Air / Parcel / [#… | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 4 控制<br>CTL-06e1c645ae CTL-493c9aca85 … | 未對到業務動作的控制項：未知（STATIC_VALUE_OR_DOM_REF_ONLY）；標籤例：Select carrier… / [#crcUpdFile type=file… | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 28 控制<br>CTL-fa05f3eda8 CTL-6840913916 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：All dates / All ▼ / Search… / Select… | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 8. sidebar / header / menus — SHELL（`PG-SHELL`）

控制 54；動作 0；UNKNOWN 6；已接寫入／讀取 0／0；路徑 index.html + app.js。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 1 控制<br>CTL-47d5d456e9 | 未對到業務動作的控制項：取消／移除（STATIC_BOUND_VIA_JS_LISTENER）；標籤例：Cancel | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 4 控制<br>CTL-ca4d078d03 CTL-f595f61a44 … | 未對到業務動作的控制項：未知（NO_BINDING_FOUND）；標籤例：‹ / › | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-f180b04d00 CTL-26e8d9b00f | 未對到業務動作的控制項：未知（STATIC_VALUE_OR_DOM_REF_ONLY）；標籤例：[#frStartDisplay type=text] / [#frEndDis… | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 7 控制<br>CTL-7395332665 CTL-0054b94aa4 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on parent… | pure UI | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-e0ad6d7b3d | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_WITH_RERENDER_READ）；標籤例：[no visible text; listener on wind… | pure UI | getClientCapabilities | - | 靜態 |  |  |  |  |  |  |
| 分組 38 控制<br>CTL-a4ccda3df0 CTL-7e8c872ba0 … | 未對到業務動作的控制項：純 UI（候選）（NAVIGATION）；標籤例：&#9776; / Kitchen Mama — go to Home / Menu &#9664; /… | pure UI | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-e1cff10534 | 未對到業務動作的控制項：純 UI（候選）（STATIC_BOUND_VIA_JS_LISTENER）；標籤例：Apply | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 9. Automation Schedule — automation-schedule（`PG-automation-schedule`）

控制 5；動作 3；UNKNOWN 0；已接寫入／讀取 1／3；路徑 showSection('automation')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-SYS-010`<br>CTL-98ed32a6e6 CTL-64b0d4972e | Automation Schedule > load / Retry — 按鈕：Retry | Retry | automationSchedule.get | pre: session -> out: schedule view；副作用：Trigger(create/delete); ScriptProperties(write) | 靜態 |  |  |  |  |  |  |
| `ACT-SYS-011`<br>CTL-e38fe7afe1 | Automation Schedule > Save & Apply — 按鈕：Save & Apply | Save | automationSchedule.update | pre: Production gate: lcmJob_(key) must be a known live job -> out: schedule config + time trigger install/remove；副作用：Trigger(create/delete… | 靜態 |  |  |  |  |  |  |
| `ACT-SYS-012`<br>CTL-ff335cbe00 | Automation Schedule > Check Status (confirm scan) — 按鈕：Check Status | Load | shipment.confirm.scan.status | pre: session -> out: scan status；副作用：none | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-eadd523b8e | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on freq] | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 10. Campaign Overview — campaign-overview（`PG-campaign-overview`）

控制 26；動作 0；UNKNOWN 13；已接寫入／讀取 0／0；路徑 showSection('campaign-overview')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 2 控制<br>CTL-7620ab118d CTL-e24b3caaf8 | 未對到業務動作的控制項：取消／移除（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Cancel / [no visible text; listener on … | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-9d42b993a2 | 未對到業務動作的控制項：重新整理（CLIENT_UI_WITH_RERENDER_READ）；標籤例：[no visible text; listener on el('refr… | Refresh | getTable | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-a1cbccc337 | 未對到業務動作的控制項：未知（HANDLER_EXPR_UNRESOLVED）；標籤例：[no visible text; listener on button] | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 12 控制<br>CTL-16c2d7b8b4 CTL-d71bcfcb61 … | 未對到業務動作的控制項：未知（NO_BINDING_FOUND）；標籤例：Refresh / All / Search SKU / Clear / &lt; / &gt; | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 10 控制<br>CTL-c2d5d7897a CTL-bbe7713f1c … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on b] / [… | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 11. Promo Monitor — campaign-risk（`PG-campaign-risk`）

控制 32；動作 1；UNKNOWN 0；已接寫入／讀取 0／1；路徑 showSection('campaign-risk')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-C20-CAMPAIGN-RISK-R01`<br>CTL-9ac70d75dc | Promo Monitor > Retry — 按鈕：Retry | Retry | inventoryReplenishment.workspace.get | pre: UNKNOWN -> out: -；寫：UNKNOWN；副作用：UNKNOWN | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-e51db768fb | 未對到業務動作的控制項：取消／移除（CLIENT_STORAGE_WRITE）；標籤例：Delete Selected | Cancel | - | 副作用：browser storage write x1 | 靜態 |  |  |  |  |  |  |
| 分組 7 控制<br>CTL-7051d69a21 CTL-eac4dcd696 … | 未對到業務動作的控制項：取消／移除（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Delete Promotions / Cancel / &times; / … | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-cb6515e65b | 未對到業務動作的控制項：確認（CLIENT_STORAGE_WRITE）；標籤例：Confirm & Add | Confirm | - | 副作用：browser storage write x1 | 靜態 |  |  |  |  |  |  |
| 分組 5 控制<br>CTL-f19ed955ad CTL-7e1c987e5b … | 未對到業務動作的控制項：建立（CLIENT_UI_STATIC_CANDIDATE）；標籤例：+ Add Promotion / Select SKU... {expr} — {… | Create | - | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-48987db5f3 CTL-a8ffb03a98 | 未對到業務動作的控制項：重試（CLIENT_UI_WITH_RERENDER_READ）；標籤例：Retry | Retry | inventoryReplenishment.workspace.get;getTable | - | 靜態 |  |  |  |  |  |  |
| 分組 13 控制<br>CTL-f6d83199de CTL-b85986de72 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：{expr} / &lsaquo; Prev / = totalPage… | pure UI | - | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-9d5bb437ac CTL-a2104a54f2 | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_WITH_RERENDER_READ）；標籤例：Select Country / Select Marketplace | pure UI | inventoryReplenishment.workspace.get | - | 靜態 |  |  |  |  |  |  |

## 12. Factory Inventory — factory-stock（`PG-factory-stock`）

控制 98；動作 5；UNKNOWN 40；已接寫入／讀取 3／4；路徑 showSection('factory-stock')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-INV-201`<br> | Factory Stock > page load / Retry / tabs | UNKNOWN | factoryInventory.workspace.get;getTable | pre: session -> out: factory stock workspace, movements；副作用：none | 未知 |  |  |  |  |  |  |
| `ACT-INV-202`<br>CTL-0c8cb28e50 | Factory Stock > adjustment > Confirm Adjustment — 按鈕：Confirm Adjustment | Confirm | adjustFactoryInventory ⇒ Server stock adjustment command (D-U23 = A) - lane E2 round i candidate, name per E2 | pre: row selected -> out: factory_stock + movement；寫：direct: factory_stock；副作用：ScriptProperties(router source-revision fence) | 靜態 |  |  |  |  |  |  |
| `ACT-INV-203`<br>CTL-158799227c | Factory Stock > Import (factory import) validate | Import | factoryInventory.import.validate | pre: file parsed -> out: validation result；副作用：none | 靜態 |  |  |  |  |  |  |
| `ACT-INV-204`<br>CTL-43ddcfed55 | Factory Stock > Import > confirm (commit) — 按鈕：Import | Import | factoryInventory.import.commit ⇒ pool.writerRegistry / handover (0024, 0027, 0028) | pre: validated -> out: factory_stock + movements；寫：note: apply function defined outside public files (UNKNOWN_RESTRICTED symbol)；副作用：Script… | 靜態 |  |  |  |  |  |  |
| `ACT-INV-206`<br>CTL-db50d4730a CTL-39f2f2f7b2 CTL-a446f2a9a2 …(4) | Factory Stock > TW factory settings > Save — 按鈕：Import Inventory / Inventory Adjustment /… | Load; Save; Import | factoryOperationConfig.get;factoryOperationConfig.save | pre: settings loaded -> out: config saved；副作用：ScriptProperties(write); ScriptProperties(router source-revision fence) | 靜態 |  |  |  |  |  |  |
| 分組 4 控制<br>CTL-ef19454e28 CTL-615cbaa272 … | 未對到業務動作的控制項：取消／移除（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Cancel / Clear | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-9a9ee621d1 CTL-b8956bd89c | 未對到業務動作的控制項：取消／移除（STATIC_BOUND_VIA_JS_LISTENER）；標籤例：Cancel / Clear | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-472cedf91c | 未對到業務動作的控制項：建立（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[#factory-adjust-new type=number] | Create | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-4d6c755982 | 未對到業務動作的控制項：匯出（CLIENT_FILE_EXPORT）；標籤例：Download Template (.xlsx) | Export | - | 副作用：file download x1 | 靜態 |  |  |  |  |  |  |
| 分組 3 控制<br>CTL-3a0d2d6560 CTL-f86029169a … | 未對到業務動作的控制項：匯入（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[#factory-import-overlay] / Select factory… | Import | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-f11512bbce | 未對到業務動作的控制項：重試（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Retry | Retry | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-2909dd17e9 | 未對到業務動作的控制項：重試（CLIENT_UI_WITH_RERENDER_READ）；標籤例：Retry | Retry | factoryInventory.workspace.get;getTable | - | 靜態 |  |  |  |  |  |  |
| 分組 34 控制<br>CTL-23f639fdc7 CTL-b428abd283 … | 未對到業務動作的控制項：未知（NO_BINDING_FOUND）；標籤例：All ▼ / [no visible text type=checkbox <input>] / CN… | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 6 控制<br>CTL-12c7cd543d CTL-83a8c32f5a … | 未對到業務動作的控制項：未知（STATIC_VALUE_OR_DOM_REF_ONLY）；標籤例：Search SKU... / [#fmvStartDisplay type=t… | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 36 控制<br>CTL-8d628d2f42 CTL-a74283abc9 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Stock Snapshot / Movement Log / ⋯ Mo… | pure UI | - | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-b0eeada152 CTL-e4c6758a0f | 未對到業務動作的控制項：純 UI（候選）（STATIC_BOUND_VIA_JS_LISTENER）；標籤例：Search SKU... / Apply | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 13. Forecast Management — fc-summary（`PG-fc-summary`）

控制 170；動作 6；UNKNOWN 49；已接寫入／讀取 6／2；路徑 showSection('fc-summary')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-C20-FC-SUMMARY-R01`<br>CTL-58df362bb9 CTL-09b1970408 | Forecast Management > [#event-marketplace] / Retry Load — 按鈕：Retry Load | Load; Retry | campaign.builder.get | pre: UNKNOWN -> out: -；寫：UNKNOWN；副作用：UNKNOWN | 靜態 |  |  |  |  |  |  |
| `ACT-C20-FC-SUMMARY-W02`<br>CTL-5b10aaa594 | Forecast Management > Save — 按鈕：Save | Save | campaign.builder.save;importFcSpecialEventsBatch;upsertCampaign;upsertCampaignSkuLines | pre: UNKNOWN -> out: -；寫：factory_stock;factory_stock_movements;import_batches;purchase_order_lines;purchase_orders / fc_special_events / ca… | 靜態 |  |  |  |  |  |  |
| `ACT-C20-FC-SUMMARY-W03`<br>CTL-e9e9dc734e | Forecast Management > Delete — 按鈕：Delete | Save; Cancel | deleteFcTargetRule | pre: UNKNOWN -> out: -；寫：UNKNOWN；副作用：UNKNOWN | 靜態 |  |  |  |  |  |  |
| `ACT-C20-FC-SUMMARY-W04`<br>CTL-6447793d8b CTL-97910d0ccc | Forecast Management > Save Changes / Save — 按鈕：Save Changes / Save | Save | importFcRegularForecastBatch ⇒ fc readPlanningDemand + sealFcBatch / buildFcReport / verifyFcReportProvenance | pre: UNKNOWN -> out: -；寫：fc_regular_forecast;sku_details；副作用：UNKNOWN | 靜態 |  |  |  |  |  |  |
| `ACT-C20-FC-SUMMARY-W05`<br>CTL-eccdbea8cc | Forecast Management > Save Changes — 按鈕：Save Changes | Save | importFcSpecialEventsBatch | pre: UNKNOWN -> out: -；寫：fc_special_events；副作用：UNKNOWN | 靜態 |  |  |  |  |  |  |
| `ACT-C20-FC-SUMMARY-W06`<br>CTL-937b23480c | Forecast Management > Save — 按鈕：Save | Save | upsertFcTargetRule | pre: UNKNOWN -> out: -；寫：fc_target_rules；副作用：UNKNOWN | 靜態 |  |  |  |  |  |  |
| 分組 11 控制<br>CTL-53f39f19de CTL-b7384378f3 … | 未對到業務動作的控制項：取消／移除（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Cancel / × / {expr} | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-1bc73a316f CTL-04c8be36b9 | 未對到業務動作的控制項：確認（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Confirm / [#event-window-confirm type=chec… | Confirm | - | - | 靜態 |  |  |  |  |  |  |
| 分組 6 控制<br>CTL-02dbbdb3ae CTL-c9eadcac38 … | 未對到業務動作的控制項：建立（CLIENT_UI_STATIC_CANDIDATE）；標籤例：+ New FC Update / + Add Target Rule / Ente… | Create | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-1831e96557 | 未對到業務動作的控制項：匯出（CLIENT_FILE_EXPORT）；標籤例：Download CSV Template | Export | - | 副作用：file download x1 | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-59cea77795 | 未對到業務動作的控制項：匯入（CLIENT_FILE_READ）；標籤例：Import | Import | - | 副作用：local file read x1 | 靜態 |  |  |  |  |  |  |
| 分組 4 控制<br>CTL-d69dc81621 CTL-f43b5ba606 … | 未對到業務動作的控制項：匯入（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Import Forecast / Select Country / Select … | Import | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-b41ebbc0d0 | 未對到業務動作的控制項：讀取（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Load latest data | Load | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-175721062c | 未對到業務動作的控制項：重新整理（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Build / Refresh Group Cards | Refresh | - | - | 靜態 |  |  |  |  |  |  |
| 分組 5 控制<br>CTL-2380a7b9b4 CTL-4516a9db15 … | 未對到業務動作的控制項：儲存（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Save / [#regular-update-method] / Category… | Save | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-fe44c118cf | 未對到業務動作的控制項：未知（HANDLER_NOT_FOUND_AT_PIN）；標籤例：[no visible text; listener on b] | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 27 控制<br>CTL-b7cdc1f1a8 CTL-a0ce60cee3 … | 未對到業務動作的控制項：未知（NO_BINDING_FOUND）；標籤例：Regular Forecast / Special Event / Target % Rules / … | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 21 控制<br>CTL-8c7476f24c CTL-3eb29d49bc … | 未對到業務動作的控制項：未知（STATIC_VALUE_OR_DOM_REF_ONLY）；標籤例：YYYY / [#fc-import-file type=file] / Sea… | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-dbf878f56c CTL-252f0bbefe | 未對到業務動作的控制項：純 UI（候選）（CLIENT_STORAGE_WRITE）；標籤例：[no visible text; listener on b] / [no vis… | pure UI | - | 副作用：browser storage write x2 | 靜態 |  |  |  |  |  |  |
| 分組 71 控制<br>CTL-997fcf1630 CTL-bede6bdb0f … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Columns / Forecast / Actual / Achiev… | pure UI | - | 副作用：browser storage write x1 | 靜態 |  |  |  |  |  |  |
| 分組 3 控制<br>CTL-6ac116f8e2 CTL-61a7745566 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_WITH_RERENDER_READ）；標籤例：Next / [#event-country] / [no visi… | pure UI | campaign.builder.get;inventoryReplenishment.workspace.get | - | 靜態 |  |  |  |  |  |  |
| 分組 5 控制<br>CTL-c8ea949aad CTL-7cd68cf73d … | 未對到業務動作的控制項：純 UI（候選）（STATIC_BOUND_VIA_JS_LISTENER）；標籤例：---- 2025 2026 / Search SKU... / 2… | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 14. (none enabled) — forecast（`PG-forecast`）

控制 27；動作 0；UNKNOWN 7；已接寫入／讀取 0／0；路徑 showSection('forecast') (no enabled menu item; forecast-review disabled)。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 1 控制<br>CTL-83431c5b90 | 未對到業務動作的控制項：取消／移除（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on _fcOwned(… | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-3230816743 | 未對到業務動作的控制項：儲存（CLIENT_UI_STATIC_CANDIDATE）；標籤例：FC Update | Save | - | - | 靜態 |  |  |  |  |  |  |
| 分組 4 控制<br>CTL-4ab0ca0192 CTL-05c22a08e8 … | 未對到業務動作的控制項：未知（NO_BINDING_FOUND）；標籤例：Enter SKU... / Daily / Weekly / Monthly | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 3 控制<br>CTL-592ca76666 CTL-40f7d72447 … | 未對到業務動作的控制項：未知（STATIC_VALUE_OR_DOM_REF_ONLY）；標籤例：Last 30 days ▼ / By Sales / Comparison | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 18 控制<br>CTL-4341ef5b3d CTL-51b6e835f5 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Jan 2026 95% / Dec 2025 92% / Nov 20… | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 15. FX Rate Book — fx-rate-book（`PG-fx-rate-book`）

控制 9；動作 1；UNKNOWN 3；已接寫入／讀取 1／0；路徑 showSection('fx-rate-book')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-C20-FX-RATE-BOOK-W01`<br>CTL-8f6be52d8f | FX Rate Book > [no visible text; listener on s] | Save | fxRateBook.save | pre: UNKNOWN -> out: -；寫：UNKNOWN；副作用：UNKNOWN | 靜態 |  |  |  |  |  |  |
| 分組 3 控制<br>CTL-13676ed8f1 CTL-6308a49152 … | 未對到業務動作的控制項：未知（NO_BINDING_FOUND）；標籤例：Add a pair / Load prepared draft / Save changes | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 5 控制<br>CTL-6edcb1267d CTL-db3c6b8607 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on host] … | pure UI | - | 副作用：browser storage write x1 | 靜態 |  |  |  |  |  |  |

## 16. Home (logo) — home（`PG-home`）

控制 2；動作 0；UNKNOWN 1；已接寫入／讀取 0／0；路徑 showHome()。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 1 控制<br>CTL-36d4448ff3 | 未對到業務動作的控制項：建立（CLIENT_STORAGE_WRITE）；標籤例：Add | Create | - | 副作用：browser storage write x1 | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-79ee657e68 | 未對到業務動作的控制項：未知（STATIC_VALUE_OR_DOM_REF_ONLY）；標籤例：輸入提醒事項... | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |

## 17. Overseas Inbound (disabled) — overseas-inbound（`PG-overseas-inbound`）

控制 0；動作 0；UNKNOWN 0；已接寫入／讀取 0／0；路徑 showSection('overseas-inbound') (menu DISABLED at the pin)。

（本頁在 pin 上沒有抽到控制項，也沒有動作；no controls extracted | not reachable from an enabled menu at the pin）

## 18. (none) — overseas-ops-preview（`PG-overseas-ops-preview`）

控制 10；動作 0；UNKNOWN 2；已接寫入／讀取 0／0；路徑 (no partial; preview module for inbound/outbound)。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 2 控制<br>CTL-239892c542 CTL-25b3ee271f | 未對到業務動作的控制項：未知（DYNAMIC_DISPATCH）；標籤例：[no visible text; listener on nb] / [no visible text… | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 7 控制<br>CTL-feb72bf4c4 CTL-8efba6e5ab … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on b] / [… | pure UI | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-560f865370 | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_WITH_RERENDER_READ）；標籤例：[no visible text; listener on rf] | pure UI | getTable | - | 靜態 |  |  |  |  |  |  |

## 19. Overseas Outbound (disabled) — overseas-outbound（`PG-overseas-outbound`）

控制 0；動作 0；UNKNOWN 0；已接寫入／讀取 0／0；路徑 (menu DISABLED at the pin)。

（本頁在 pin 上沒有抽到控制項，也沒有動作；no controls extracted | not reachable from an enabled menu at the pin）

## 20. Overseas Inventory — overseas-stock（`PG-overseas-stock`）

控制 74；動作 3；UNKNOWN 27；已接寫入／讀取 2／0；路徑 showSection('overseas-stock')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-INV-101`<br>CTL-e0db322c3b CTL-cda0bcc432 | Overseas Stock > page load / More Info / filters — 按鈕：Import / Retry | Retry; Import | overseasStock.workspace.get;getTable | pre: session -> out: overseas stock workspace；副作用：none | 靜態 |  |  |  |  |  |  |
| `ACT-INV-102`<br>CTL-e0db322c3b | Overseas Stock > Import (legacy cell import) > Done — 按鈕：Import | Import | importOverseasInventorySnapshotBatch;adjustOverseasInventory ⇒ pool.writerRegistry / handover (0024, 0027, 00… | pre: file parsed in browser -> out: overseas_inventory_snapshot (off-ledger) + adjustments；寫：direct: overseas_inventory_snapshot；副作用：Script… | 靜態 |  |  |  |  |  |  |
| `ACT-INV-103`<br>CTL-e38f5deff2 | Overseas Stock > adjustment > Confirm Adjustment — 按鈕：Confirm Adjustment | Confirm | adjustOverseasInventory ⇒ Server stock adjustment command (D-U23 = A) - lane E2 round i candidate, name per E2 | pre: row selected -> out: overseas_inventory_snapshot + movement；寫：direct: overseas_inventory_snapshot；副作用：ScriptProperties(router source-r… | 靜態 |  |  |  |  |  |  |
| 分組 3 控制<br>CTL-6daf580eea CTL-b920025233 … | 未對到業務動作的控制項：取消／移除（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Cancel / Clear | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-80a238f743 CTL-3ccd33f003 | 未對到業務動作的控制項：取消／移除（STATIC_BOUND_VIA_JS_LISTENER）；標籤例：Cancel / Clear | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-794575e4b6 | 未對到業務動作的控制項：建立（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[#overseas-adjust-new type=number] | Create | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-07469b7147 | 未對到業務動作的控制項：匯出（CLIENT_FILE_EXPORT）；標籤例：Download Template | Export | - | 副作用：file download x1 | 靜態 |  |  |  |  |  |  |
| 分組 5 控制<br>CTL-325ed85ddd CTL-c79408bd27 … | 未對到業務動作的控制項：匯入（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Import Inventory / [#overseas-import-compa… | Import | - | - | 靜態 |  |  |  |  |  |  |
| 分組 24 控制<br>CTL-a398ada74e CTL-a330c46617 … | 未對到業務動作的控制項：未知（NO_BINDING_FOUND）；標籤例：All ▼ / [no visible text type=checkbox <input>] / ‹ … | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 3 控制<br>CTL-18ceccbbb4 CTL-8e2f63e26b … | 未對到業務動作的控制項：未知（STATIC_VALUE_OR_DOM_REF_ONLY）；標籤例：e.g. cycle-count batch id / [#ovsStartDi… | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 29 控制<br>CTL-944a08b81d CTL-9536157e21 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Stock Snapshot / Movement Log / ⋯ Mo… | pure UI | - | - | 靜態 |  |  |  |  |  |  |
| 分組 3 控制<br>CTL-1d907771e5 CTL-c5dad626d6 … | 未對到業務動作的控制項：純 UI（候選）（STATIC_BOUND_VIA_JS_LISTENER）；標籤例：Search SKU... / Apply | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 21. Password Management — password-management（`PG-password-management`）

控制 1；動作 0；UNKNOWN 0；已接寫入／讀取 0／0；路徑 showSection('password-management')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 1 控制<br>CTL-3224015359 | 未對到業務動作的控制項：純 UI（候選）（EXTERNAL_LINK）；標籤例：Open Apps Script | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 22. Product Strategy (staged) — product-strategy-board（`PG-product-strategy-board`）

控制 93；動作 0；UNKNOWN 4；已接寫入／讀取 0／0；路徑 staged menu via psb-views.js (KM.nav.stagedChildren)。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 2 控制<br>CTL-f3ec1d3f3d CTL-4519f642e8 | 未對到業務動作的控制項：取消／移除（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on cancel] /… | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-d30663e9e4 | 未對到業務動作的控制項：建立（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on add] | Create | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-79ae5ac213 | 未對到業務動作的控制項：儲存（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on save] | Save | - | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-b7a6c32311 CTL-baad9dd780 | 未對到業務動作的控制項：未知（HANDLER_NOT_FOUND_AT_PIN）；標籤例：[no visible text; listener on window] / [no … | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-e78e00b9a6 CTL-8bbbc3128f | 未對到業務動作的控制項：未知（NO_BINDING_FOUND）；標籤例：Presentation / Print / PDF | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 84 控制<br>CTL-134f2d24d6 CTL-53c90db54a … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on sel] /… | pure UI | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-9910807429 | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_WITH_RERENDER_READ）；標籤例：[no visible text; listener on btn] | pure UI | getClientCapabilities | - | 靜態 |  |  |  |  |  |  |

## 23. Purchase Order Overview — purchase-order-list（`PG-purchase-order-list`）

控制 37；動作 2；UNKNOWN 1；已接寫入／讀取 0／1；路徑 showSection('purchase-order-list')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-C20-PURCHASE-ORDER-LIST-R01`<br>CTL-9d83e906fa | Purchase Order Overview > Import Purchase Order — 按鈕：Import Purchase Order | Import | import.template.get | pre: UNKNOWN -> out: -；寫：UNKNOWN；副作用：UNKNOWN | 靜態 |  |  |  |  |  |  |
| `ACT-PO-301`<br>CTL-cf5911b93b | Purchase Order List > page load / Retry / Open in Overview — 按鈕：Retry | Retry | purchaseOrder.workspace.get;getOperationDb | pre: session -> out: PO list；副作用：none | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-4b7f8870de CTL-8868a2892d | 未對到業務動作的控制項：取消／移除（CLIENT_UI_STATIC_CANDIDATE）；標籤例：× / Cancel | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-8a0f353187 | 未對到業務動作的控制項：備妥（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Ready / Completed | Ready | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-2c54a1b74d | 未對到業務動作的控制項：未知（STATIC_VALUE_OR_DOM_REF_ONLY）；標籤例：All | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 31 控制<br>CTL-e9b56a3ca3 CTL-ebf8619aba … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：⋯ More Options / All ▼ / Search / Re… | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 24. Purchase Order Workspace — purchase-order-overview（`PG-purchase-order-overview`）

控制 19；動作 7；UNKNOWN 0；已接寫入／讀取 5／0；路徑 showSection('purchase-order-overview')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-INV-001`<br>CTL-1b9a01fab4 | Purchase Order Overview > Receive (opens modal after precondition read) — 按鈕：Receive | Save | receivePurchaseOrderLines | pre: PO in production -> out: per-line state + tokens (handler read only)；寫：direct: factory_stock;purchase_order_lines;purchase_orders / no… | 靜態 |  |  |  |  |  |  |
| `ACT-INV-002`<br>CTL-9b3c252540 | Purchase Order Overview > Receive > Confirm Receive — 按鈕：Confirm Receive | Confirm | receivePurchaseOrderLines | pre: precondition tokens from ACT-INV-001; no over-receipt -> out: purchase_order_lines completed qty, purchase_orders status, factory_stoc… | 靜態 |  |  |  |  |  |  |
| `ACT-PO-201`<br>CTL-716e530462 | Purchase Order Overview > page load / Retry / Expand — 按鈕：Retry | Retry | purchaseOrder.workspace.get;getOperationDb | pre: session -> out: PO workspace model；副作用：none | 靜態 |  |  |  |  |  |  |
| `ACT-PO-202`<br>CTL-73d48c6124 | Purchase Order Overview > Save / Update / Edit Dates / Edit Factory PO / Notes > modal Sa… | Confirm | updatePurchaseOrderHeader | pre: PO draft or in production -> out: purchase_orders header fields；寫：direct: purchase_orders；副作用：ScriptProperties(router source-revision … | 靜態 |  |  |  |  |  |  |
| `ACT-PO-203`<br>CTL-e196848869 | Purchase Order Overview > Send PO — 按鈕：Send PO | Submit | updatePurchaseOrderStatus | control transition: send / pre: PO status draft; confirm dialog -> out: PO document generated (Drive) then order_status issued; no email；寫：… | 靜態 |  |  |  |  |  |  |
| `ACT-PO-204`<br>CTL-6c0342ecf6 | Purchase Order Overview > Cancel PO — 按鈕：Cancel PO | Save; Cancel | updatePurchaseOrderStatus | control transition: cancel / pre: PO draft -> out: PO cancelled；寫：direct: purchase_orders / possible via callees: request_orders；副作用：Drive(… | 靜態 |  |  |  |  |  |  |
| `ACT-PO-205`<br> | Purchase Order Overview > PO document retry (shown when canRetryDocuments) | UNKNOWN | UNKNOWN | pre: PO document failed -> out: document regenerated；寫：UNKNOWN (no handler found)；副作用：UNKNOWN | 未知 |  |  |  |  |  |  |
| 分組 3 控制<br>CTL-6e4673b4cc CTL-48b7b83bf2 … | 未對到業務動作的控制項：取消／移除（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Cancel / × | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 4 控制<br>CTL-84a9529a47 CTL-22d17e0424 … | 未對到業務動作的控制項：儲存（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Update / Save / Edit Dates / Edit Factory … | Save | - | - | 靜態 |  |  |  |  |  |  |
| 分組 6 控制<br>CTL-077167e24d CTL-56cec82a7b … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：All / ‹ Previous / Next › / Expand /… | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 25. Order Planning — request-order（`PG-request-order`）

控制 83；動作 18；UNKNOWN 44；已接寫入／讀取 13／2；路徑 showSection('request-order')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-PO-001`<br>CTL-5daba28d9f CTL-0354b11897 CTL-6958b75c20 | Order Planning > page load / Retry / Apply (date range) — 按鈕：Search / Retry | Retry; UNKNOWN | aiPlanFirstLayer.get;orderPlanningGap.get;requestOrderDraft.getActive ⇒ fc readPlanningDemand + sealFcBatch /… | pre: session valid; scope chosen -> out: first-layer workspace, gap rows, persisted drafts；寫：possible via callees: fc_regular_forecast;mark… | 靜態（含 UNKNOWN 1） |  |  |  |  |  |  |
| `ACT-PO-002`<br>CTL-0b0e43c903 CTL-ebe10fb345 CTL-4bbb77ce80 | Order Planning > Calculate (recalculate all) — 按鈕：AI Plan / Recalculate Current Scope / R… | Save | orderPlanningGap.job.start | pre: scope applied; no gap job running -> out: gap job runId; gap rows written by job；寫：possible via callees: fc_regular_forecast;marketpla… | 靜態 |  |  |  |  |  |  |
| `ACT-PO-003`<br>CTL-0b0e43c903 CTL-ebe10fb345 CTL-4bbb77ce80 | Order Planning > Calculate progress (automatic poll) — 按鈕：AI Plan / Recalculate Current S… | Save | gapJob.status.get | pre: gap job started -> out: job state；寫：possible via callees: fc_regular_forecast;marketplace_skus；副作用：Trigger(create/delete); ScriptPrope… | 靜態 |  |  |  |  |  |  |
| `ACT-PO-004`<br>CTL-fc53815f46 | Order Planning > Cancel Calculate — 按鈕：Cancel | Save; Cancel | orderPlanningGap.job.cancel | pre: gap job running -> out: job cancelled flag；寫：possible via callees: fc_regular_forecast;marketplace_skus；副作用：Trigger(create/delete); Sc… | 靜態 |  |  |  |  |  |  |
| `ACT-PO-005`<br>CTL-0b0e43c903 CTL-ebe10fb345 CTL-4bbb77ce80 …(4) | Order Planning > AI Plan (start single-site job) — 按鈕：AI Plan / Recalculate Current Scope… | Save | requestOrderDraft.job.start ⇒ fc readPlanningDemand + sealFcBatch / buildFcReport / verifyFcReportProvenance | pre: gap READY, lineage matches; Production gate: order_planning_ai_plan_enabled and exact 3-key scope -> out: runId (ROD-...), draft rows … | 靜態 |  |  |  |  |  |  |
| `ACT-PO-006`<br>CTL-0b0e43c903 CTL-ebe10fb345 CTL-4bbb77ce80 …(4) | Order Planning > AI Plan (automatic CONTINUE chunks) — 按鈕：AI Plan / Recalculate Current S… | Save | requestOrderDraft.job.continue | pre: job started, not terminal -> out: cursor advance, drafts created/NO_ACTION/failed counts；寫：possible via callees: fc_regular_forecast;m… | 靜態 |  |  |  |  |  |  |
| `ACT-PO-007`<br>CTL-8f07cceb91 | Order Planning > 讀取工作狀態 (read job status) — 按鈕：讀取工作狀態 | Save | requestOrderDraft.job.status | pre: a runId known -> out: job status；寫：possible via callees: fc_regular_forecast;marketplace_skus；副作用：Trigger(create/delete); ScriptProper… | 靜態 |  |  |  |  |  |  |
| `ACT-PO-008`<br>CTL-0b0e43c903 CTL-ebe10fb345 CTL-4bbb77ce80 …(5) | Order Planning > AI Plan cancel — 按鈕：AI Plan / Recalculate Current Scope / Recalculate Al… | Save; Cancel | requestOrderDraft.job.cancel | pre: job running -> out: job cancelled；寫：possible via callees: fc_regular_forecast;marketplace_skus；副作用：Trigger(create/delete); ScriptPrope… | 靜態 |  |  |  |  |  |  |
| `ACT-PO-009`<br>CTL-0b0e43c903 CTL-ebe10fb345 CTL-4bbb77ce80 …(4) | Order Planning > 續跑既有 AI Plan (resume) — 按鈕：AI Plan / Recalculate Current Scope / Recalcu… | Save | requestOrderDraft.job.status;requestOrderDraft.job.continue | pre: interrupted job with runId -> out: job continues to terminal；寫：possible via callees: fc_regular_forecast;marketplace_skus；副作用：Trigger(… | 靜態 |  |  |  |  |  |  |
| `ACT-PO-010`<br>CTL-34cc3f718b | Order Planning > Read drafts again — 按鈕：Read drafts again | UNKNOWN | requestOrderDraft.getActive | pre: job terminal -> out: persisted drafts readback；寫：possible via callees: fc_regular_forecast;marketplace_skus；副作用：Trigger(create/delete)… | 未知（含 UNKNOWN 1） |  |  |  |  |  |  |
| `ACT-PO-011`<br>CTL-433d414a79 CTL-213f227807 | Order Planning > edit Order Qty / note (monthly allocation tier edit) — 按鈕：{expr} | Save; UNKNOWN | getRecommendationDraftToken;updateRecommendationDecisionLocked | pre: draft exists; token read; Production gate: MONTHLY_ORDER draftId, <=3 edits, T1-T3, order_qty/note only -> out: updated draft lines + … | 未知（含 UNKNOWN 2） |  |  |  |  |  |  |
| `ACT-PO-012`<br> | Order Planning > first edit when no draft exists (ensure-and-edit) | UNKNOWN | requestOrder.allocationDraft.ensureAndEdit | pre: no active draft for scope -> out: new canonical draft + edit；副作用：ScriptProperties(write); ScriptProperties(router source-revision fenc… | 未知 |  |  |  |  |  |  |
| `ACT-PO-013`<br>CTL-8c32e2166f | Order Planning > Confirm Site > Save — 按鈕：Save | Confirm | upsertRequestOrderSiteConfirmations | pre: site confirmation required for scope -> out: request_order_site_confirmations rows；副作用：ScriptProperties(router source-revision fence) | 靜態 |  |  |  |  |  |  |
| `ACT-PO-014`<br> | Order Planning > Send Request (preview step, automatic before confirm) | UNKNOWN | requestOrder.send.orchestrate | pre: latest gap; drafts readable; no unknown write/conflict; dirty edits flushed -> out: send plan, orchestration_key, checksum；寫：UNKNOWN_R… | 未知 |  |  |  |  |  |  |
| `ACT-PO-015`<br>CTL-68b25e9678 | Order Planning > Send Request (confirm) — 按鈕：Send Request | Submit | requestOrder.send.orchestrate | pre: preview accepted by operator; Owner reviewed quantities (02 wf-request) -> out: Request Order Drafts per Series (journaled)；寫：UNKNOWN_… | 靜態 |  |  |  |  |  |  |
| `ACT-PO-016`<br> | Order Planning > Send recovery status check (automatic after timeout / saved Send) | Load | requestOrder.send.status | pre: a Send with orchestration_key exists -> out: send status；寫：UNKNOWN_RESTRICTED [UNKNOWN_RESTRICTED (handler in restricted module)]；副作用：… | 未知 |  |  |  |  |  |  |
| `ACT-PO-017`<br>CTL-a588e7fd59 CTL-81decc1ef6 | Order Planning > Edit Target % > Save Target % — 按鈕：Edit Target % | Save | upsertFcTargetRule | pre: SKU row loaded -> out: fc_target_rules rows；副作用：ScriptProperties(router source-revision fence) | 靜態 |  |  |  |  |  |  |
| `ACT-PO-018`<br>CTL-b117eacc25 CTL-1ecd0d2f67 | Order Planning > FC Update > Save Base FC — 按鈕：FC Update | Save | importFcRegularForecastBatch ⇒ fc readPlanningDemand + sealFcBatch / buildFcReport / verifyFcReportProvenance | pre: SKU row loaded -> out: fc_regular_forecast rows；寫：direct: fc_regular_forecast；副作用：ScriptProperties(router source-revision fence) | 靜態 |  |  |  |  |  |  |
| 分組 5 控制<br>CTL-11de05f116 CTL-46d681a0da … | 未對到業務動作的控制項：取消／移除（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Cancel / × / [no visible text; listener… | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 3 控制<br>CTL-8477970d96 CTL-1d2f90be47 … | 未對到業務動作的控制項：未知（NO_BINDING_FOUND）；標籤例：All ▼ | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-a0a0a9ac97 | 未對到業務動作的控制項：未知（STATIC_VALUE_OR_DOM_REF_ONLY）；標籤例：All Request T1 Request T2 Request T3 Req… | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 36 控制<br>CTL-8314f987f4 CTL-921a54489b … | 未對到業務動作的控制項：未知（WRITE_ONLY_DEEP_VERIFY）；標籤例：[no visible text type=checkbox <input>] / US /… | UNKNOWN | getRecommendationDraftToken;requestOrderDraft.getActive;getTable;orderPlanningGap.get;recommendation.workspac… | - | 未知 |  |  |  |  |  |  |
| 分組 19 控制<br>CTL-1f7d901433 CTL-6429210c2f … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：✦ AI Support / Last Month / Last 2 M… | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 26. Request Order Draft — request-order-draft（`PG-request-order-draft`）

控制 65；動作 12；UNKNOWN 3；已接寫入／讀取 12／0；路徑 showSection('request-order-draft')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-PO-101`<br>CTL-1634fe2f9d | Request Order Draft > page load / Retry — 按鈕：Retry | Retry | requestOrder.workspace.get;getOperationDb | pre: session -> out: request orders + lines；副作用：none | 靜態 |  |  |  |  |  |  |
| `ACT-PO-102`<br>CTL-01b6fa7d8e | Request Order Draft > Create Draft (manual modal, + Add SKU Line) — 按鈕：Create Draft | Submit | createRequestOrderDraft | pre: manual create permitted -> out: request_orders + request_order_lines；副作用：ScriptProperties(router source-revision fence) | 靜態 |  |  |  |  |  |  |
| `ACT-PO-103`<br>CTL-dc4a0dd1d0 CTL-7d609a3c03 CTL-3ad1abccac | Request Order Draft > Save (draft card) — 按鈕：Save / Cancel Request / Done | Save; Cancel | updateRequestOrderLineQty;updateRequestOrderStatus | control transition: save / pre: status draft; card not held -> out: updated lines；寫：direct: request_order_line_sources;request_order_lines;… | 靜態 |  |  |  |  |  |  |
| `ACT-PO-104`<br>CTL-3103c60391 CTL-7d609a3c03 CTL-3ad1abccac | Request Order Draft > Submit — 按鈕：Submit / Cancel Request / Done | Save; Submit; Cancel | updateRequestOrderLineQty;updateRequestOrderStatus | control transition: submit;save / pre: status draft -> out: status submitted；寫：direct: request_order_line_sources;request_order_lines;reque… | 靜態 |  |  |  |  |  |  |
| `ACT-PO-105`<br>CTL-7d609a3c03 CTL-5c7f7d6cf2 CTL-3ad1abccac | Request Order Draft > Approve — 按鈕：Cancel Request / Approve / Done | Save; Approve; Cancel | updateRequestOrderStatus | control transition: save;approve / pre: status submitted; approver role (policy P-1, not enforced server-side: auth UNKNOWN) -> out: status… | 靜態 |  |  |  |  |  |  |
| `ACT-PO-106`<br>CTL-7d609a3c03 CTL-3ee0ad91ee CTL-3ad1abccac | Request Order Draft > Reject — 按鈕：Cancel Request / Reject / Done | Save; Approve; Cancel | updateRequestOrderStatus | control transition: save;reject / pre: status submitted -> out: status rejected/draft；寫：direct: request_order_lines;request_orders；副作用：Scri… | 靜態 |  |  |  |  |  |  |
| `ACT-PO-107`<br>CTL-dc4a0dd1d0 | Request Order Draft > cancel SKU tier (x) / undo (arrow) — 按鈕：Save | Save | cancelRequestOrderTier | control transition: save / pre: status draft -> out: tier soft-cancelled / restored；寫：direct: request_order_lines;request_orders；副作用：Script… | 靜態 |  |  |  |  |  |  |
| `ACT-PO-108`<br>CTL-3a9524d188 | Request Order Draft > + Add Note > Save Note — 按鈕：Save Note | Save | updateRequestOrderLineQty | pre: status draft -> out: line note；寫：direct: request_order_line_sources;request_order_lines;request_orders；副作用：ScriptProperties(router sou… | 靜態 |  |  |  |  |  |  |
| `ACT-PO-109`<br>CTL-2320cf7f5f CTL-7d609a3c03 CTL-3ad1abccac | Request Order Draft > factory select > Save — 按鈕：Save / Cancel Request / Done | Save; Cancel | updateRequestOrderStatus | control transition: save / pre: status draft -> out: request factory；寫：direct: request_order_lines;request_orders；副作用：ScriptProperties(rout… | 靜態 |  |  |  |  |  |  |
| `ACT-PO-110`<br>CTL-1b74951d4f | Request Order Draft > Approve & Create PO > Check Prices — 按鈕：Check Prices | Refresh; Save | createPurchaseOrderFromRequest | pre: request approved; setup modal open -> out: purchase_setup_preview + quote_checksum (zero_write in handler)；寫：direct: request_orders / … | 靜態 |  |  |  |  |  |  |
| `ACT-PO-111`<br>CTL-17eba5b6fc CTL-5c7f7d6cf2 CTL-77e4bb0b12 | Request Order Draft > Approve & Create PO > Create PO — 按鈕：Create PO / Approve | Approve; Confirm; UNKNOWN | createPurchaseOrderFromRequest | control transition: approve / pre: request approved; quote_checksum from preview unchanged -> out: purchase_orders + purchase_order_lines p… | 靜態（含 UNKNOWN 1） |  |  |  |  |  |  |
| `ACT-PO-112`<br>CTL-5e7f67d5c7 | Request Order Draft > edit ready/ship dates (pending dates save) — 按鈕：Save Dates | Save | updateRequestOrderLineQty | pre: status draft -> out: line dates；寫：direct: request_order_line_sources;request_order_lines;request_orders；副作用：ScriptProperties(router so… | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-d9e7cab1c1 CTL-75882860fb | 未對到業務動作的控制項：核准／退回（CLIENT_UI_STATIC_CANDIDATE）；標籤例：' : rowApproved.toLocaleString(); var b… | Approve | - | - | 靜態 |  |  |  |  |  |  |
| 分組 7 控制<br>CTL-6aebe85550 CTL-0ed7be05bb … | 未對到業務動作的控制項：取消／移除（CLIENT_UI_STATIC_CANDIDATE）；標籤例：&#8630; / × / Cancel / [no visible text… | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-a70718bd8e CTL-6813617401 | 未對到業務動作的控制項：取消／移除（CLIENT_UI_WITH_RERENDER_READ）；標籤例：✕ / {expr} &times; | Cancel | orderPlanningGap.get | - | 靜態 |  |  |  |  |  |  |
| 分組 8 控制<br>CTL-2d76e9ec4e CTL-04968b4d71 … | 未對到業務動作的控制項：建立（CLIENT_UI_STATIC_CANDIDATE）；標籤例：+ New Manual Draft / + Add Note / [#ro-c-c… | Create | - | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-7adcba1fa7 CTL-2ca48a2648 | 未對到業務動作的控制項：建立（CLIENT_UI_WITH_RERENDER_READ）；標籤例：+ Add SKU | Create | getOperationDb;requestOrder.workspace.get | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-4f31737f1c | 未對到業務動作的控制項：讀取（CLIENT_UI_WITH_RERENDER_READ）；標籤例：&#8635; | Load | orderPlanningGap.get | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-a3dd8d802f | 未對到業務動作的控制項：未知（HANDLER_EXPR_UNRESOLVED）；標籤例：[no visible text; listener on modal.querySele… | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-b1e3d8943d | 未對到業務動作的控制項：未知（HANDLER_NOT_FOUND_AT_PIN）；標籤例：(d.invalid ? ' | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 22 控制<br>CTL-6fe08234fc CTL-48294c1f80 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：&times; / {expr} / 缺口明細 / Select fac… | pure UI | - | - | 靜態 |  |  |  |  |  |  |
| 分組 5 控制<br>CTL-55f69750af CTL-38eca5f488 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_WITH_RERENDER_READ）；標籤例：Expand / T1 + T2/T3 合併一張 PO / {exp… | pure UI | orderPlanningGap.get;getOperationDb;requestOrder.workspace.get | - | 靜態 |  |  |  |  |  |  |

## 27. Sales Outlook — sales-outlook（`PG-sales-outlook`）

控制 17；動作 0；UNKNOWN 16；已接寫入／讀取 0／0；路徑 showSection('sales-outlook')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 16 控制<br>CTL-2e5277d892 CTL-eadbc8b765 … | 未對到業務動作的控制項：未知（NO_BINDING_FOUND）；標籤例：— ▼ / Refresh / Original FC / With Target % / Search… | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-bc3740e191 | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on t] | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 28. Site Priority — site-priority（`PG-site-priority`）

控制 10；動作 1；UNKNOWN 3；已接寫入／讀取 1／0；路徑 showSection('site-priority')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-C20-SITE-PRIORITY-W01`<br>CTL-fc8651b28a | Site Priority > [no visible text; listener on sec] | Save | marketplace.allocationPriority.set | pre: UNKNOWN -> out: -；寫：marketplaces；副作用：UNKNOWN | 未知 |  |  |  |  |  |  |
| 分組 3 控制<br>CTL-c5cfa1b08e CTL-16abab244e … | 未對到業務動作的控制項：未知（NO_BINDING_FOUND）；標籤例：All companies / All countries / Refresh | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 6 控制<br>CTL-214b94f6b0 CTL-c0d2a2cbf7 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on sec] /… | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 29. SKU Details — sku-details（`PG-sku-details`）

控制 93；動作 2；UNKNOWN 0；已接寫入／讀取 2／0；路徑 showSection('skuDetails')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-C20-SKU-DETAILS-W01`<br>CTL-93a0218c80 | SKU Details > Save — 按鈕：Save | Save | upsertSkuDetail | pre: UNKNOWN -> out: -；寫：factory_stock;sku_details;warehouses；副作用：UNKNOWN | 靜態 |  |  |  |  |  |  |
| `ACT-C20-SKU-DETAILS-W02`<br>CTL-e10e099a1d | SKU Details > Save Rate — 按鈕：Save Rate | Save | upsertTaxReferralRate | pre: UNKNOWN -> out: -；寫：tax_referral_rates；副作用：UNKNOWN | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-9fc1c4a24d | 未對到業務動作的控制項：取消／移除（CLIENT_STORAGE_WRITE）；標籤例：Clear Draft | Cancel | - | 副作用：browser storage write x1 | 靜態 |  |  |  |  |  |  |
| 分組 6 控制<br>CTL-637f77acb8 CTL-b490662bc8 … | 未對到業務動作的控制項：取消／移除（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Clear / Cancel / × | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-2f6027f762 | 未對到業務動作的控制項：確認（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Add | Confirm | - | - | 靜態 |  |  |  |  |  |  |
| 分組 5 控制<br>CTL-59f4a8eb3b CTL-6e8011d755 … | 未對到業務動作的控制項：建立（CLIENT_UI_STATIC_CANDIDATE）；標籤例：+ Add SKU / ＋ Add new {expr}… / ＋ Add new … | Create | - | 副作用：browser storage write x1 | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-3b2ff05cdc | 未對到業務動作的控制項：匯出（CLIENT_FILE_EXPORT）；標籤例：⬇ Export Template | Export | - | 副作用：file download x1 | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-b8e32d684a | 未對到業務動作的控制項：匯出（CLIENT_UI_STATIC_CANDIDATE）；標籤例：⬆ Import Template | Export | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-c1150c917c | 未對到業務動作的控制項：匯入（CLIENT_FILE_READ）；標籤例：[no visible text; listener on input] | Import | - | 副作用：local file read x1 | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-6f3bef777d | 未對到業務動作的控制項：重新整理（CLIENT_UI_WITH_RERENDER_READ）；標籤例：⟳ Refresh DB | Refresh | getOperationDb | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-024b910311 | 未對到業務動作的控制項：重試（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Retry | Retry | - | - | 靜態 |  |  |  |  |  |  |
| 分組 27 控制<br>CTL-977d5090d5 CTL-a978bed754 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_STORAGE_WRITE）；標籤例：[#checkAll type=checkbox] / Image / Status… | pure UI | - | 副作用：browser storage write x27 | 靜態 |  |  |  |  |  |  |
| 分組 46 控制<br>CTL-d139baa1a2 CTL-e4c1d26a4e … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：All Categories ▼ / Search category o… | pure UI | - | 副作用：browser storage write x1 | 靜態 |  |  |  |  |  |  |

## 30. SKU Handbook — sku-handbook（`PG-sku-handbook`）

控制 12；動作 0；UNKNOWN 0；已接寫入／讀取 0／0；路徑 showSection('sku-handbook')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 1 控制<br>CTL-0fe899db8c | 未對到業務動作的控制項：取消／移除（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Clear Filters | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-20e73d43d3 | 未對到業務動作的控制項：重試（CLIENT_UI_WITH_RERENDER_READ）；標籤例：Retry | Retry | getTable | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-cf9903dcf0 CTL-43859ed8e0 | 未對到業務動作的控制項：純 UI（候選）（CLIENT_STORAGE_WRITE）；標籤例：EN / 中文 | pure UI | - | 副作用：browser storage write x2 | 靜態 |  |  |  |  |  |  |
| 分組 7 控制<br>CTL-6ab943d286 CTL-3ac82d2573 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：&times; / {expr} / ▼ {expr} ({expr})… | pure UI | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-b29859fa87 | 未對到業務動作的控制項：純 UI（候選）（STATIC_BOUND_VIA_JS_LISTENER）；標籤例：Search product name or SKU... | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 31. SKU Regional Details — sku-regional-details（`PG-sku-regional-details`）

控制 56；動作 2；UNKNOWN 2；已接寫入／讀取 4／0；路徑 showSection('sku-regional-details')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-C20-SKU-REGIONAL-DETAILS-W01`<br>CTL-0a93d40c0c CTL-ffcb8fa8c6 CTL-f0324fa47b | SKU Regional Details > Confirm & Write / Write {expr} Price Change{expr} / Preview — 按鈕：C… | Confirm; Import | pricing.update | pre: UNKNOWN -> out: -；寫：pricing_change_log;pricing_list；副作用：UNKNOWN | 靜態 |  |  |  |  |  |  |
| `ACT-C20-SKU-REGIONAL-DETAILS-W02`<br>CTL-3ed9b1fd5c | SKU Regional Details > {expr} — 按鈕：{expr} | Save | pricing.update;upsertSkuRegionalDetail | pre: UNKNOWN -> out: -；寫：pricing_change_log;pricing_list / marketplace_skus;sku_regional_details；副作用：UNKNOWN | 靜態 |  |  |  |  |  |  |
| 分組 8 控制<br>CTL-c4e7ba82d4 CTL-51cf1cab0d … | 未對到業務動作的控制項：取消／移除（CLIENT_UI_STATIC_CANDIDATE）；標籤例：× / Cancel | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-843cd28930 | 未對到業務動作的控制項：確認（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Confirm Update | Confirm | - | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-a01f9d5476 CTL-1b8bfad3dd | 未對到業務動作的控制項：建立（CLIENT_UI_STATIC_CANDIDATE）；標籤例：+ Add Regional Details / Add {expr} Region… | Create | - | - | 靜態 |  |  |  |  |  |  |
| 分組 5 控制<br>CTL-fbe0a56852 CTL-1f22ed1a62 … | 未對到業務動作的控制項：匯出（CLIENT_FILE_EXPORT）；標籤例：Download Price Update Template / Download Current … | Export | - | 副作用：file download x5 | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-b71762fda5 | 未對到業務動作的控制項：匯入（CLIENT_FILE_READ）；標籤例：Preview | Import | - | 副作用：local file read x1 | 靜態 |  |  |  |  |  |  |
| 分組 3 控制<br>CTL-48a442fea2 CTL-bdcd8ebe6c … | 未對到業務動作的控制項：匯入（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Import / Update / × / Cancel | Import | - | - | 靜態 |  |  |  |  |  |  |
| 分組 3 控制<br>CTL-d1a7bd9c3a CTL-18b7498b1f … | 未對到業務動作的控制項：重試（CLIENT_UI_WITH_RERENDER_READ）；標籤例：Retry | Retry | getOperationDb | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-fa14ec05a4 CTL-efb3c528d6 | 未對到業務動作的控制項：儲存（CLIENT_UI_STATIC_CANDIDATE）；標籤例：Update / Close | Save | - | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-da6ce400c1 CTL-57376d39f9 | 未對到業務動作的控制項：未知（NO_BINDING_FOUND）；標籤例：s. --> / Search SKU, Marketplace ID or ASIN | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 25 控制<br>CTL-7e7a98d27f CTL-23b8af6598 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[#srd-drawer-overlay] / [#srd-edit-o… | pure UI | - | 副作用：browser storage write x1 | 靜態 |  |  |  |  |  |  |

## 32. (none) — sku-regional-pricing（`PG-sku-regional-pricing`）

控制 1；動作 0；UNKNOWN 0；已接寫入／讀取 0／0；路徑 (no partial; script loaded at boot, renders inside SKU Regional Details)。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 1 控制<br>CTL-4e72fd4903 | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：{expr} | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 33. Supply Chain Canvas — supplychain（`PG-supplychain`）

控制 68；動作 0；UNKNOWN 18；已接寫入／讀取 0／0；路徑 showSection('supplychain')。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 3 控制<br>CTL-7970cac662 CTL-8cde7ecdcc … | 未對到業務動作的控制項：未知（HANDLER_EXPR_UNRESOLVED）；標籤例：[no visible text; listener on canvas #scCanva… | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-326d6ab285 CTL-db3f247841 | 未對到業務動作的控制項：未知（HANDLER_NOT_FOUND_AT_PIN）；標籤例：[no visible text; listener on document] | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 13 控制<br>CTL-fbeea5de8e CTL-fdba0944ef … | 未對到業務動作的控制項：未知（NO_BINDING_FOUND）；標籤例：Select Item / Add Text / Add Note / Add Shape / High… | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 26 控制<br>CTL-656c5f8458 CTL-4918064bfd … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_STORAGE_WRITE）；標籤例：[no visible text <div>] / {expr} / 字體大小 / … | pure UI | - | 副作用：browser storage write x26 | 靜態 |  |  |  |  |  |  |
| 分組 23 控制<br>CTL-f1d69556ea CTL-bb1d899e5d … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[#scShapeOverlay] / 🎨 / 🖍️ / → / T… | pure UI | - | 副作用：browser storage write x1 | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-60b8b3c7e8 | 未對到業務動作的控制項：純 UI（候選）（STATIC_BOUND_VIA_JS_LISTENER）；標籤例：Arrow Style | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 34. 共用元件 campaign-builder（`PG-SHARED-campaign-builder`）

控制 5；動作 1；UNKNOWN 0；已接寫入／讀取 1／0；路徑 (used by pages; see CONTROLS.page)。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-C20-SH-CAMPAIGN-BUILDER-W01`<br>CTL-bae0d0c407 | SHARED:campaign-builder > [no visible text; listener on d] | Save | campaign.builder.save | pre: UNKNOWN -> out: -；寫：factory_stock;factory_stock_movements;import_batches;purchase_order_lines;purchase_orders；副作用：UNKNOWN | 未知 |  |  |  |  |  |  |
| 分組 3 控制<br>CTL-d423a5464f CTL-301698d9be … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on d] | pure UI | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-b9f3857b14 | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_WITH_RERENDER_READ）；標籤例：[no visible text; listener on d] | pure UI | campaign.builder.get | - | 靜態 |  |  |  |  |  |  |

## 35. 共用元件 factory-availability-feedback（`PG-SHARED-factory-availability-feedback`）

控制 6；動作 1；UNKNOWN 0；已接寫入／讀取 0／5；路徑 (used by pages; see CONTROLS.page)。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-INV-207`<br>CTL-734fe66388 CTL-5414d559b9 CTL-1b3a5196b8 …(5) | (automatic) factory availability feedback on plan/shipment write refusals — 按鈕：Refresh | Load; Refresh; Retry | factoryStockGuard.get | pre: factory stock refusal returned -> out: factory stock guard view；副作用：none | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-08a34f05fa | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_WITH_RERENDER_READ）；標籤例：[no visible text; listener on docu… | pure UI | factoryStockGuard.get | - | 靜態 |  |  |  |  |  |  |

## 36. 共用元件 import-batch（`PG-SHARED-import-batch`）

控制 19；動作 8；UNKNOWN 0；已接寫入／讀取 1／5；路徑 (used by pages; see CONTROLS.page)。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-IMP-001`<br> | Batch import (PO list / Overseas / Factory / Shipment) > Download blank template / Export… | UNKNOWN | import.template.get | pre: import dialog open -> out: template columns/lists (+data); file built in browser；副作用：none | 未知 |  |  |  |  |  |  |
| `ACT-IMP-002`<br>CTL-c44fe1b65c CTL-dbe4d41f16 | Batch import > Validate / 套用位置並重新驗證 | Load | import.validate | pre: file chosen -> out: preview rows (CREATE/UPDATE/...), import_batch_id；副作用：none | 靜態 |  |  |  |  |  |  |
| `ACT-IMP-003`<br>CTL-44b9c02dfc | Batch import > Apply (generic; per-domain rows ACT-PO-302, ACT-PO-303, ACT-INV-104, ACT-I… | Save | import.commit | pre: validated batch -> out: domain tables；副作用：ScriptProperties(router source-revision fence) | 靜態 |  |  |  |  |  |  |
| `ACT-IMP-004`<br>CTL-dbe4d41f16 CTL-a4135bcdae CTL-fe8122741c …(4) | Batch import > Check this batch / Check result | Load | import.receipt.get | pre: batch id known -> out: receipt；副作用：none | 靜態 |  |  |  |  |  |  |
| `ACT-IMP-005`<br> | Batch import > History | UNKNOWN | import.history.list | pre: dialog open -> out: recent batches；副作用：none | 未知 |  |  |  |  |  |  |
| `ACT-INV-104`<br>CTL-44b9c02dfc | Overseas Stock > Import Inventory (batch, domain overseas_inventory SET/ADD/POST_ONLY) > … | Save | import.commit ⇒ pool.writerRegistry / handover (0024, 0027, 0028) | pre: validated batch; Production gate: import scope -> out: overseas snapshot SET/ADD + movement per change (WB)；寫：note: apply function def… | 靜態 |  |  |  |  |  |  |
| `ACT-INV-205`<br>CTL-44b9c02dfc | Factory Stock > Import Inventory (batch, domain factory_inventory) > Apply | Save | import.commit ⇒ pool.writerRegistry / handover (0024, 0027, 0028) | pre: validated batch; Production gate: import scope -> out: factory_stock + movements (WB 82a)；副作用：ScriptProperties(router source-revision … | 靜態 |  |  |  |  |  |  |
| `ACT-PO-302`<br>CTL-44b9c02dfc | Purchase Order List > More Options > Import (batch, domain purchase_order) > Apply | Save | import.commit | pre: validated batch (ACT-IMP-002); Production gate: import scope -> out: PO tables per template；副作用：ScriptProperties(router source-revisio… | 靜態 |  |  |  |  |  |  |
| 分組 3 控制<br>CTL-c098f84767 CTL-5b6fba3967 … | 未對到業務動作的控制項：匯出（CLIENT_FILE_EXPORT）；標籤例：[no visible text; listener on el('km-imb-dl-blank'… | Export | import.template.get | 副作用：file download x3 | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-88266c0c50 | 未對到業務動作的控制項：匯入（CLIENT_UI_WITH_RERENDER_READ）；標籤例：[no visible text; listener on el('km-imb… | Import | import.history.list | - | 靜態 |  |  |  |  |  |  |
| 分組 4 控制<br>CTL-9ffb0de3d4 CTL-d4eb7f7e88 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on t] / [… | pure UI | - | - | 靜態 |  |  |  |  |  |  |
| 分組 5 控制<br>CTL-f4c1312e1a CTL-4a3d236477 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_WITH_RERENDER_READ）；標籤例：[no visible text; listener on el('… | pure UI | import.history.list;import.template.get | - | 靜態 |  |  |  |  |  |  |

## 37. 共用元件 km-globe（`PG-SHARED-km-globe`）

控制 9；動作 0；UNKNOWN 1；已接寫入／讀取 0／0；路徑 (used by pages; see CONTROLS.page)。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 1 控制<br>CTL-3a5077749d | 未對到業務動作的控制項：未知（HANDLER_NOT_FOUND_AT_PIN）；標籤例：[no visible text; listener on window] | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 8 控制<br>CTL-2574789191 CTL-51e6ec2529 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on canvas] | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 38. 共用元件 km-transport（`PG-SHARED-km-transport`）

控制 1；動作 1；UNKNOWN 0；已接寫入／讀取 0／0；路徑 (used by pages; see CONTROLS.page)。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-SYS-002`<br> | (automatic) system health probe | UNKNOWN | system.health | pre: session -> out: health；副作用：none | 未知 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-b45686b085 | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on extern… | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 39. 共用元件 lifecycle（`PG-SHARED-lifecycle`）

控制 2；動作 0；UNKNOWN 0；已接寫入／讀取 0／0；路徑 (used by pages; see CONTROLS.page)。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 2 控制<br>CTL-82d8349219 CTL-1b3e658809 | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on target… | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 40. 共用元件 multi-select-filter（`PG-SHARED-multi-select-filter`）

控制 8；動作 0；UNKNOWN 0；已接寫入／讀取 0／0；路徑 (used by pages; see CONTROLS.page)。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 8 控制<br>CTL-983c10ea46 CTL-81d5825ec7 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on docume… | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 41. 共用元件 password-access（`PG-SHARED-password-access`）

控制 4；動作 0；UNKNOWN 0；已接寫入／讀取 0／0；路徑 (used by pages; see CONTROLS.page)。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 3 控制<br>CTL-2b21207dbb CTL-c289d52c42 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_STORAGE_WRITE）；標籤例：[no visible text; listener on form] / [no … | pure UI | - | 副作用：browser storage write x3 | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-8e0215f0c4 | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on signal] | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 42. 共用元件 perf-observer（`PG-SHARED-perf-observer`）

控制 1；動作 0；UNKNOWN 0；已接寫入／讀取 0／0；路徑 (used by pages; see CONTROLS.page)。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 1 控制<br>CTL-d8ef6c2681 | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on docume… | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 43. 共用元件 resizable-columns（`PG-SHARED-resizable-columns`）

控制 7；動作 0；UNKNOWN 0；已接寫入／讀取 0／0；路徑 (used by pages; see CONTROLS.page)。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 4 控制<br>CTL-38912638df CTL-beac1f5954 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_STORAGE_WRITE）；標籤例：[no visible text; listener on handle] | pure UI | - | 副作用：browser storage write x4 | 靜態 |  |  |  |  |  |  |
| 分組 3 控制<br>CTL-ea66befcc7 CTL-1f0041feb5 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on handle] | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 44. 共用元件 scope-select-modal（`PG-SHARED-scope-select-modal`）

控制 7；動作 0；UNKNOWN 0；已接寫入／讀取 0／0；路徑 (used by pages; see CONTROLS.page)。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 1 控制<br>CTL-13feb82273 | 未對到業務動作的控制項：取消／移除（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on _dom.canc… | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-33ab5e4939 | 未對到業務動作的控制項：確認（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on _dom.confirm] | Confirm | - | - | 靜態 |  |  |  |  |  |  |
| 分組 4 控制<br>CTL-ab20039a13 CTL-b8c638195d … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on overla… | pure UI | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-4ffbac8a4a | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_WITH_RERENDER_READ）；標籤例：[no visible text; listener on btn] | pure UI | inventoryReplenishment.workspace.get;inventoryScope.registry.get | - | 靜態 |  |  |  |  |  |  |

## 45. 共用元件 scroll-sync（`PG-SHARED-scroll-sync`）

控制 6；動作 0；UNKNOWN 0；已接寫入／讀取 0／0；路徑 (used by pages; see CONTROLS.page)。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 6 控制<br>CTL-00efbefea0 CTL-f11b414b8e … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on scroll… | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 46. 共用元件 site-sku-editor（`PG-SHARED-site-sku-editor`）

控制 7；動作 1；UNKNOWN 1；已接寫入／讀取 0／1；路徑 (used by pages; see CONTROLS.page)。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-C20-SH-SITE-SKU-EDITOR-R01`<br>CTL-ef14c5c70e | SHARED:site-sku-editor > [no visible text; listener on save] | Save | inventoryReplenishment.workspace.get | pre: UNKNOWN -> out: -；寫：UNKNOWN；副作用：UNKNOWN | 未知 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-58fc92df6c | 未對到業務動作的控制項：取消／移除（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on d.querySe… | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-8dece74ece | 未對到業務動作的控制項：未知（HANDLER_NOT_FOUND_AT_PIN）；標籤例：[no visible text; listener on model] | UNKNOWN | - | - | 未知 |  |  |  |  |  |  |
| 分組 4 控制<br>CTL-4dd9644390 CTL-b79b92e81e … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on status… | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 47. 共用元件 sticky-header（`PG-SHARED-sticky-header`）

控制 1；動作 0；UNKNOWN 0；已接寫入／讀取 0／0；路徑 (used by pages; see CONTROLS.page)。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 1 控制<br>CTL-32f5057eb2 | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on window] | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 48. 共用元件 tab-rail（`PG-SHARED-tab-rail`）

控制 2；動作 0；UNKNOWN 0；已接寫入／讀取 0／0；路徑 (used by pages; see CONTROLS.page)。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 2 控制<br>CTL-282479727e CTL-bf010e7b42 | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on rail] | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 49. 共用元件 template-export（`PG-SHARED-template-export`）

控制 3；動作 0；UNKNOWN 0；已接寫入／讀取 0／0；路徑 (used by pages; see CONTROLS.page)。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 3 控制<br>CTL-21e0bc977d CTL-c61e981dff … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on docume… | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 50. 共用元件 weekly-draft-editor（`PG-SHARED-weekly-draft-editor`）

控制 16；動作 0；UNKNOWN 0；已接寫入／讀取 0／0；路徑 (used by pages; see CONTROLS.page)。

| ID | 動作名稱 | 類型 | API／Server 命令 | 狀態／資料副作用 | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 分組 1 控制<br>CTL-5fc67cced7 | 未對到業務動作的控制項：取消／移除（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on f.querySe… | Cancel | - | - | 靜態 |  |  |  |  |  |  |
| 分組 2 控制<br>CTL-1ca1171d99 CTL-9b34547ffb | 未對到業務動作的控制項：建立（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on d.querySelec… | Create | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-1d559dfb0e | 未對到業務動作的控制項：讀取（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on d.querySelec… | Load | - | - | 靜態 |  |  |  |  |  |  |
| 分組 1 控制<br>CTL-51e68c22cf | 未對到業務動作的控制項：儲存（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on save] | Save | - | - | 靜態 |  |  |  |  |  |  |
| 分組 11 控制<br>CTL-5bf8f0d296 CTL-fa0017a432 … | 未對到業務動作的控制項：純 UI（候選）（CLIENT_UI_STATIC_CANDIDATE）；標籤例：[no visible text; listener on extra]… | pure UI | - | - | 靜態 |  |  |  |  |  |  |

## 附錄：頁面不在 50 列 PAGES.csv 的動作

這些動作在 pin 上沒有控制項，ACT01 記錄的頁面名稱不是 50 列之一；保留原 ID，不另造頁面。

| ID | 動作名稱 | 類型 | API | 證據 | 角色 | 可做動作 | 範圍 | 可改欄位 | 核准 | SoD |
|---|---|---|---|---|---|---|---|---|---|---|
| `ACT-PO-303`（SHARED:po-factory-import） | PO factory stock import (po_factory_stock: NEW_RECEIPT / OPENING_PO_FOR_EXISTING_STOCK / … | UNKNOWN | import.template.get;import.commit | 未知 |  |  |  |  |  |  |

