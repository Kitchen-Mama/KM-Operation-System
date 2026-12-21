# DB待驗收候選 / Start Here

基準：第l輪run 20261221-043745-234169；原manifest387檔、source hash 5a4d1a5926fbb8ea62d52e9bb159935c80e8a191fd40bdf969e3a118e4e6d864。本候選凍結該輪，不包含之後仍開發中的CALC-TIMING工作。

## 請先看

1. [檢查目標與非目標](evidence/round-l/LF/pack/START-HERE.md)
2. [已知缺口](evidence/round-l/LF/pack/KNOWN-GAPS.md)
3. [完整migration清單](evidence/round-l/LF/pack/MIGRATIONS.md)
4. [逐欄crosswalk](evidence/round-l/LF/pack/CROSSWALK.csv)、[字典](evidence/round-l/LF/pack/DICTIONARY.md)、[ERD](evidence/round-l/LF/pack/ERD.md)
5. [AI閱讀規範](evidence/round-l/LF/pack/AI-REVIEW.md)、[工程師回覆表](evidence/round-l/LF/pack/ENGINEER-REPLY.csv)

## 包內驗證

從本文件所在目錄進db-review/db-structure：

```powershell
cd db-review/db-structure
node files/phase2-local/tools/dbpkg/verify.cjs --pack .
node files/phase2-local/tools/dbpkg/mig_cycle.cjs --pg-bin <已持有的pgsql/bin> --pg-root <空的pg-test目錄> --port 56060 --log-dir <包外log目錄> --expect-tables 79 --expect-views 138
```

僅限127.0.0.1、拋棄式DB及合成資料；工程師自備Node24.14及PostgreSQL17.12。不要連Live／UAT／Sandbox／Supabase，不下載真資料。驗證不需GS pin；GS另批。

33組migration（0019未使用）、79表、138view。核心商業欄仍是候選text型別，六欄OPEN、業務鍵／商業FK／RLS／Supabase／真資料仍未驗；每欄有去向不等於語意正確或資料遷移完成。

Claude該輪自動116 PASS／1 SKIP、PG清理64套PASS；人工M1–M4 UNRUN，READY NO。Codex本次另做檔案完整性／可攜UI驗證，不把他人PG數字合計為自身實跑。

## 回報

在tasks.html選DB任務ONE-C-06，按回報驗收。填實際檢查commit（git rev-parse HEAD）、限定範圍、可繼續／修正後繼續／暫停，以及檔案行號和重現證據，再於GitHub完成Issue建立。工程回覆不自動核准Owner、不自動部署或開權限。GitHub需網路與本repo的Issue權限；不能使用時可匯出回報JSON。
