# 每頁互動事件與角色權限回填

[完整逐頁清冊](evidence/round-l/LG/EVENTS-BY-PAGE.md)／[可回填CSV](evidence/round-l/LG/EVENTS-BY-PAGE.csv)／[工程追查清單](evidence/round-l/LG/UNKNOWN-295-ENGINEERING.csv)。

50個分組＝33頁入口＋17共用元件；372列＝150動作＋222個控制分組，1551控制ID保留。295個接線UNKNOWN由工程追查，不要求Owner替技術行為簽認；正式控制實點只有隔離副本的一個Retry。

CSV可依page_nav_label篩頁；只填以下六欄，不改event_row_id、control_ids或原技術證據。

| 欄名 | 要填的內容 |
|---|---|
| owner_role | 角色 |
| owner_allowed_action | 可做動作 |
| owner_company_site_warehouse_scope | 公司／站點／倉庫範圍 |
| owner_editable_fields | 可修改欄位 |
| owner_approval | 需要誰核准／核准條件 |
| owner_sod | 職責分離與例外 |

目前六欄均空白。填表不會更動Live、角色或Server gate；未定依舊拒絕。請保留原始CSV，另存回填版再交工程核對，不覆蓋凍結證據。
