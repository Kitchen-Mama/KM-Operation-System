# 簡報分類與營運地圖

<a id="hierarchy-20261221"></a>
## Owner本輪指定的閱讀層級

本輪以簡化閱讀為目標，只調整展示分類、導覽與視覺層級，不刪除既有規則／節點ID，不代表業務功能或權限已變更。

### 全球站點、海外倉與市場營運

1. Global Marketplace & Warehouse：離線2.5D世界地圖；國家／公司 → 州省／行政區 → 站點與倉庫主檔說明。
2. Operation User Guide：基本基礎認知、站點健康度檢查、通用Skill技能包、常見問題。

平台／自配送、EU範圍、公司綁倉、New／Like New、現有／預留／可用、退貨整新及工廠現貨等，集中到基礎認知，不再作主分類平鋪小卡。健康、技能與FAQ引用原有流程與規則，未知不補造健康分數或執行權限。

### 產品與供應管理

1. Factory：CN侑鑫、TW勝一。
2. Outsourcing Supplier：Dragon佛山道格、Starllen星輪、台州大葉。這三個名稱由Owner提供，未查供應商資料表或推定服務／產能。
3. Product Management：KM產品線、KM藍圖。

KM產品線唯讀取自指定SKU主檔category欄，193筆出現13種分類：Electric Can Opener、Silicone Spatulas、Manual Opener、Small Kitchen Gadgets、Silicone Products、Milk Frother、Grinders、Selling Material、Cutting Board、Tongs、Kitchen Scale、Scarf、Slow Juicer。保留原值，不因名稱看來不典型就刪去，也不宣稱每類仍在銷售。

KM藍圖承接產品方向與SKU／版本資料；Owner尚未提供的路線圖、責任、開發與汰換期程保持待補，不自行產生產品承諾。

## 主檔讀取與地理精度

讀取Owner指定Live DB的marketplaces履約設定、sku_details.category，以及warehouses的名稱、分類、公司、國家、州省與行政區代碼。沿用16站點、12個海外倉與2工廠，FBA只排除海外倉名單，不移除平台履約供給。

站點顯示 `marketplace_display_name`；工廠／海外倉顯示 `warehouse_name`。站點履約採主檔實值，包括platform_fulfilled、self_fulfilled及hybrid；不由名稱推論。倉庫能服務哪些站點／模式仍需服務映射，不能把所有3PL都假定只服務Self Fulfilled。

國家／州省是瀏覽範圍，不是實際設施座標。市場站點只有國家層級資料，選州省後仍以「全國市場」列出，不假造州省歸屬；海外倉只按其主檔行政區過濾。EU保留原規劃範圍，不推定分國Listing。

本輪讀取warehouses相鄰N:Q欄時亦返回郵遞區號；已從保存與展示資料排除，未讀街道、聯絡人、Email、電話、庫存數量或憑證。這不擴張X1–X6資料匯出授權，沒有修改Google Sheet。

地圖使用固定版本world-atlas 2.0.2及Natural Earth 5.1.2，全部離線打包。50m州省資料只覆蓋部分國家，UK／DE／JP／TW補用10m；UK依來源geonunit組為四個構成地區。來源及授權見[地理資料說明](web/vendor/geography-NOTICE.md)。國界是底圖資料，不是領土主張、履約資格或即時物流證據。

## 閱讀與任務更新

3D右側閱讀區預設加寬，可拖曳分隔線、鍵盤左右鍵或切換寬幅閱讀；手機改為上下排列。任務詳情及地圖清單也共用可調寬機制；只有版面寬度存於獨立key，不改業務資料。

3D使用逐層揭露：全貌只顯示主根與七大項，選取分支後顯示祖先與該分支下一層；完整鍵盤選單與原ID仍保留。分類頁的站點與供應兩區只列當層項目，搜尋時才跨子層找內容，避免把96個內容節點平鋪成96張卡。

任務更新修正：舊版格式過窄、固定一次性備份可能擋住後續更新。現在按目標版本保存備份；支援無-v尾碼的日期版與早期one-tasks-vN，亦可明確按「同步最新進度」。只更新未自行修改的任務；個人操作、決策、已讀、備註、自訂卡與原始備份保留，保護的差異仍待核對。畫面直接顯示目前／最新任務數與版本，公開載入檔加版本標記，不再讓使用者只靠分析pin猜是否更新。

三環境同步、GS／DB移植、資料匯出與正式RBAC gate沒有因本輪簡報調整而通過。這是本地可操作的導覽與讀取視圖，不接Live API執行寫入。
