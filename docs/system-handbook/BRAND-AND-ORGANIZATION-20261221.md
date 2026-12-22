# 品牌文化與公司組織架構

## 閱讀入口

手冊版本R23。開啟[分類探索](web/explore.html?node=organization&mode=directory)，第一層只保留「品牌理念」與「公司組織架構」。3D、分類頁與畫布引用同一份內容，不另做一份不同步的簡報。

品牌理念：Brand Statement（宣言、價值主張、Mission、Vision）、Brand Story、Kitchen Mama Brand Playbook（核心價值、產品設計、內容原則、Voice & Tone、Copy Bank、對齊快問）。中英文可切換，原英文Story不自行翻譯成已核准中文。

公司組織架構：Kitchen Mama、Responsible US、Responsible TW、美商駿旺有限公司。點公司可展開部門及來源代碼；原角色與動作ID移至「系統、資料與統一視覺準則／管理與制度維護」，不刪歷史規則、不因部門名稱開權限。

<a id="brand-source"></a>
## 品牌來源與文字差異

品牌宣言與Story由Owner本輪貼文提供；[Playbook附件原文](BRAND-PLAYBOOK-SOURCE-20261221.txt)完整保留。閱讀資料在[brand.js](web/data/brand.js)。Playbook第0節連至Brand Statement完整價值主張、Mission與Vision，避免重複維護兩份內容。

Owner提供的[Monday參考連結](https://kitchenmama.monday.com/boards/2532856933/pulses/2674768640)僅保留引用，本輪未另外讀取Monday內容。附件的外部研究歸因與Audit保留為收合附錄，不宣稱已獨立核驗其背書。

- 貼文Standard寫「more painful」，附件寫「less painful」。主閱讀明示採附件版本；貼文版本另存於Brand Statement的差異區。需Owner確認對外正式版本，不默改原文。
- Mission與Vision英文沿用來源；排版空白、段落及清單結構可正規化，不代表英文潤稿已核准。
- Brand Story提及arthritis為Owner品牌故事原文，不另外推廣成已驗證醫療功效宣稱。

<a id="organization-source"></a>
## 組織來源

來源：[Kitchen Mama公司組織架構及部門編號](https://docs.google.com/spreadsheets/d/1iMPmerywb6bgHuSImlTLTFqY6lMkxMOiiqGe-SIgcCA/edit?gid=837621863)，檔案modifiedTime為2026-12-17T02:07:16.260Z。先核對metadata，再唯讀指定四份分頁，不讀員工名冊、薪酬、角色權限或交易資料。

| 展示公司 | 分頁／gid | 唯讀範圍 | 來源公司碼 | 第一層部門數 |
|---|---|---|---|---|
| Kitchen Mama | KM組織架構／837621863 | A1:R8、B5:I55、D56:I75 | KM | 9 |
| Responsible US | RESPONSIBLE-US組織架構／902016897 | B5:I55 | RU | 5 |
| Responsible TW | RESPONSIBLE-TW組織架構／479160231 | B5:I55 | RT | 5 |
| 美商駿旺有限公司 | 美商駿旺台灣辦事處組織架構／302096481 | B5:I55、D56:I75 | KT（公司值KM TW） | 9 |

資料在[organization.js](web/data/organization.js)。合併儲存格造成的空白只在同一公司層級內作閱讀繼承，保留每項來源列號；不補造負責人或CEO／COO上下級報告線。市場列只是組織編碼，不作現行站點名單或新市場啟用的依據。

Owner指定的「美商駿旺有限公司」與來源的「台灣辦事處」法律名稱／形式不同；展示保留兩者及KM TW／KT值，不據此覆蓋歷史D-U06的子公司定調或推定法律登記。此差異留在Owner核對任務中。RU／RT為本表部門編碼，不變更系統ResUS／ResTW識別。

## 為何直接開HTML仍可能看舊版

磁碟HTML、瀏覽器目前載入的程式，以及任務／筆記localStorage是三個不同層次。原有分頁可保留舊DOM或透過返回快取恢復；任務也會優先保護個人儲存狀態。Codex內建預覽與Chrome的個人工作區不保證共用。本輪未取得使用者目前Chrome內容，因此不把某個具體快取命中當成已觀察到的唯一原因。

本輪實作：五個HTML入口都有可見R23版號；回到分頁或從返回快取恢復時，唯讀重新載入本機release-info.js，若磁碟版本更新則提示「載入新版」，不自動打斷未存草稿、不清除storage、不連網。第一次載入此功能前的舊分頁仍須重新載入一次。任務頁另顯示目前／最新任務版本v23及61項總數，個人差異仍保護而不強制覆蓋。

直接開檔的正式入口仍為web/explore.html（架構）、tasks.html（任務）、network.html（地圖）；index.html是畫布與筆記，不是另一份新版內容。無須啟動Server或輸入Console。

## 操作邊界

本輪只更新本機手冊與來源索引；沒有雲端寫入、Live／Sandbox部署、資料夾搬刪、stage／commit／push。DB／GS遷移、RBAC、資料匯出及三環境Gate不因此通過。
