# 架構邊界

狀態：DRAFT。現有完整提案見 `docs/planning/PHASE2_SERVER_SUPABASE_ROADMAP_20261127.md`。

```text
既有 Web -> TypeScript/NestJS API -> Supabase PostgreSQL
                    |
                    +-> outbox/worker -> Drive / 外部 API
```

保留現有前端，不把 React 重寫綁進遷移。建議模組化單體＋pg／SQL migrations；不先引入微服務、Kubernetes、Redis 或多套 ORM。選定版本、依賴授權、runtime、region 與雲端供應商在 M0/M1 設計核准，不在本輪安裝。

Local 為開發／測試；Staging 為獨立雲端驗收，可按需；Live 為唯一正式營運。worktree 不提供 DB／token／Docker volume 隔離，還需要受控設定及 endpoint guard。本地正式開工前禁止把 inherited production-config 當 local 設定。

文件可留 Drive，核心交易與文件副作用分離；海外倉來源不產任何文件。平台訂單使用 inbox／worker／canonical orders，核心穩定後再接，不另造第二個正式庫存來源。
