# 身份與安全契約

狀態：DRAFT。

M1 就建 Login／ERP ACL。Google Login 是身份，不是公司權限，也不是 Gmail 授權。個人 user、公司／站點／倉庫 membership 與 action permission 分開；停權／撤權立即有驗收案例。

API 驗證 token 與 scope，不信任 payload actor/company。核心寫入不可由瀏覽器任意直改 DB。後端 least-privilege role、RLS/grants、pool request context 與負向測試一起設計；特權 role 不作所有使用者請求的萬用身份。

秘密只在受控 Server／worker。禁止正式 DB key／refresh token／session／資料 dump 進 Git、前端或報告。開發環境外部寫入預設 disabled，不載入正式 secrets；Local 服務不公開於公網。

Gmail 與平台 API 後續另案，以最小 scopes、簽章驗證、token refresh/revocation、限流及去重收件。不能因方便就設公開 Drive 資料夾或授權整個信箱。
