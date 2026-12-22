# Kitchen Mama ONE：Ace 工程師交接入口

**v29目前入口：[Roadmap與依階段統計任務](docs/system-handbook/web/tasks.html)／[q輪覆核及Claude下一輪指令](docs/system-handbook/CLAUDE-Q-REVIEW-AND-NEXT.md)／[Owner最新PM分工與雙尺寸決定](docs/system-handbook/SKU-OWNER-DECISIONS-20261222.md)。舊全面同步已轉參考；新工作核對共用前端與Dev接線差異，並修訂SKU候選。**

**任務 v28：[完整 Roadmap 與 SKU MVP 分工](docs/system-handbook/SKU-MVP-ROADMAP.md)／[直接開任務介面（下載後）](docs/system-handbook/web/tasks.html)／[Claude 第 p 輪覆核與新指令](docs/system-handbook/CLAUDE-P-REVIEW-AND-NEXT.md)。新規劃任務為 SKU-PLAN-ACE；舊 ONE-J-01／r3 保留作前置證據，不以其 digest 驗收新模組。**

**會後先看 [現況 Summary 與 SKU 模組 MVP 下一步](ENGINEER-DELIVERY-VALIDATION.md#meeting-summary)。保留前置成果，先討論 SKU Details／SKU Regional Details，不先做全系統移植。**

本輪 Ace 只需回覆摘要中的五題技術問題，使用摘要的 `SKU-MVP-PLAN` Issue 草稿；不是先驗收全部 P1／全部 r3。原 [Ace 逐步交接與回報](docs/system-handbook/ACE-HANDOFF.md#one-j-01)與 `ONE-J-01` 保留作候選證據入口。`ONE-C-20` 仍由 Owner 確認權限草稿，不代簽完成。

GitHub 網頁先閱讀 MD，本輪使用 Summary 中的 SKU-MVP-PLAN Issue 草稿；原逐步交接頁中的 DB／GS 草稿保留供對應舊範圍審查。GitHub 不會直接執行 HTML。下載或 clone codex/local-server 後，才開下面的互動任務頁。

- [直接開指定任務 ONE-J-01（下載後）](docs/system-handbook/web/tasks.html?task=ONE-J-01)
- [直接開 Ace 回報表單（下載後）](docs/system-handbook/web/tasks.html?task=ONE-J-01&report=ace)
- [DB tab 核對清單與啟用狀態回填](docs/system-handbook/DB-TAB-REVIEW.md)／[103-tab CSV](docs/system-handbook/DB-TABS.csv)：舊分類與程式引用不是目前 Live 啟用證明
- [最新完整權限整理與分工](docs/system-handbook/PERMISSIONS-REVIEW.md)／[新版工作簿](docs/system-handbook/attachments/permissions-expanded.xlsx)：七題已答，150業務動作供Owner核對，222工程組由Ace查證
- [DB r3 總說明](docs/system-handbook/db-review/START-HERE.md)／[Owner 四表](docs/system-handbook/db-review/OWNER-START.md)／[Ace 空白回覆](docs/system-handbook/db-review/ACE-REPLY-FORM.md)
- [GS 審查子包](docs/system-handbook/gs-review/GS-REVIEW-START.md)：只審盤點與下一切片，不是 GS 全量移植
- [權限初填草稿](docs/system-handbook/attachments/permissions-initial.xlsx)／[摘要](docs/system-handbook/attachments/permissions-summary.md)／[原空白備援](docs/system-handbook/attachments/permissions-template.xlsx)
- [架構與 3D](docs/system-handbook/web/explore.html)／[全球站點與倉庫](docs/system-handbook/web/network.html)／[畫布](docs/system-handbook/web/index.html)／[版式](docs/system-handbook/web/standards.html)
- [已發布基準檢查](docs/system-handbook/REVIEW-BASELINE-A94EAB41.md)／[未附證據](docs/system-handbook/evidence/UNBUNDLED-REFERENCES.md)

本機任務備註／勾選不會跨電腦自動同步。正式結果請提交 GitHub Issue，無權限則匯出 JSON。未驗證 Ace 實際 GitHub 存取，不保存 Token、不自動送出 Issue。

原全系統候選仍待驗收；READY NO，M1–M4 UNRUN。Owner 業務核對與 Ace 技術審查分開，權限初填不是核准。本次只發布文件，不連 Live／雲端 Sandbox／UAT／Supabase、不讀真資料、不部署或切換 writer。後續隔離 Supabase MVP 的環境與操作範圍待 Ace 確認並另行授權，不把本次文件 push 當環境操作授權。
