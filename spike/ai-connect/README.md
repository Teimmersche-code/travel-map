# GuideMap AI 連接測試

對應 SPEC v10.1 §10.3 與 [PR 10 任務](../../docs/tasks/pr10.md)。本目錄獨立於 GuideMap。測試資料為兩人的虛構行程，僅供擁有者驗證 Claude 連接器。正式網址預計為 `https://travel-map-ai-test.viatharos.workers.dev`。

## 本機重跑

使用 Node.js 24、npm 11 與本機 Chrome。在本目錄執行以下指令。測試使用本機 workerd、KV、SQLite 及模擬的 Google 和 CIMD 回應。

```powershell
npm ci
npm test
npx wrangler dev --local --config test/wrangler.toml --persist-to .wrangler/local-test
```

等本機服務在 `127.0.0.1:8793` 啟動後，另開終端機執行以下指令。完成後按 Ctrl+C 停止服務。

```powershell
npm run local
node --test test/consent.browser.mjs
node test/screenshots.mjs
```

同意頁測試用 Playwright 啟動本機 Chrome，直接載入 Worker 的 `/authorize`。按「同意並登入」時檢查 Google 請求的 `prompt=select_account`，按「取消」時檢查 Claude 回呼的 `error=access_denied`。測試會攔截兩個外部網域的請求。

`npm test` 先執行 `node build.mjs`，再跑自動測試。若只跑本機服務，先執行建置。測試入口在 `test/worker.mjs`，正式設定只從 `src/worker.mjs` 建置。測試入口會攔截對外請求，正式入口固定使用 Google HTTPS 端點。

| 寬度 | 貼上測試 | 同意畫面 |
|---|---|---|
| 390 px | [貼上](screenshots/paste-390.png) | [同意](screenshots/consent-390.png) |
| 820 px | [貼上](screenshots/paste-820.png) | [同意](screenshots/consent-820.png) |
| 1280 px | [貼上](screenshots/paste-1280.png) | [同意](screenshots/consent-1280.png) |

## 階段 B 部署步驟

須先經 Claude 審查及擁有者另行核准。以下指令從本目錄執行，僅使用根據 `wrangler.toml` 建置的正式入口。Wrangler 在沙箱外執行。

1. 確認 Cloudflare 帳號、免費方案、當日共用額度和現有 Workers。確認 `travel-map-ai-test` 尚未使用。若同名或網址有異，停止並回報。
2. 建立此測試專用的 KV namespace。在 `wrangler.toml` 末尾啟用 `[[kv_namespaces]]`，填入該 namespace 的 ID，綁定名稱為 `OAUTH_KV`。保留 `TEST_ENABLED = "false"`、`keep_vars = true` 和 SQLite migration。
3. 確認 `observability.redact_query_string = true`、invocation logs 與取樣率 1。若無法確認查詢字串會移除，停止並回報。核對 `npx wrangler deploy --dry-run` 的目標和綁定後，才執行 `npx wrangler deploy`。確認 `/paste` 回 200，`/mcp` 回 503。
4. 在主機產生測試管理金鑰，直接寫入 Worker secret `TEST_ADMIN_KEY`。由擁有者在 Google 設定網頁 OAuth 用戶端，將回呼設為 `https://travel-map-ai-test.viatharos.workers.dev/google/callback`。只要求 `openid email`。
5. 擁有者在該 Worker 的設定中加入三個 secret，分別為 `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、`ALLOWED_EMAILS`。名單使用擁有者的 Google 帳號，多筆以逗號分隔。所有值只填入 Worker secret，避免出現在指令參數、檔案、截圖或紀錄。
6. 在主控台將 `TEST_ENABLED` 設為字串 `true`。驗證未登入的 `/mcp` 回 401 並附 `resource_metadata`，`/paste` 可開，更新入口帶錯誤金鑰回 401。核對原有短網址解析與地點搜尋。
7. 在 Claude 新增自訂連接器，填入 `https://travel-map-ai-test.viatharos.workers.dev/mcp`。核對同意畫面的讀取範圍和授權網域 `claude.ai`，按「同意並登入」後使用允許的 Google 帳號。唯一的 Claude 回呼為 `https://claude.ai/api/mcp/auth_callback`。

## 量測與停用

測試管理入口為 `POST /test/summary`。使用 `Authorization: Bearer <TEST_ADMIN_KEY>`，以 JSON 傳入下列其中一種內容。管理金鑰只在執行時從安全來源提供。先切到第 1 版確認資料已初始化，再做量測。

| JSON | 效果 |
|---|---|
| `{"version":1}` | 第 3 天城堡停留 3 小時 |
| `{"version":2}` | 第 3 天城堡停留 4 小時 |
| `{"mode":"one","saves":20}` | 連續儲存第 1–4 天段落 |
| `{"mode":"all","saves":20}` | 連續儲存八段及總覽 |

每次可模擬 1–20 次儲存。模擬儲存更新指定列的時間，保留原有版本及內容。切版只更新有文字變動的段落。回應的 `rowsWritten` 是各 SQL cursor 的實際寫入列數總和，首次初始化也會計入。每輪 200 次分十次執行，將回應加總。用 Workers Logs 的 CPU 時間填入 [量測表](REPORT.md)，另列 Durable Object。若看到授權碼或其他敏感資料，立即停用並回報。

量測完成後，在該 Worker 主控台把 `TEST_ENABLED` 設為字串 `false`。確認 `/mcp`、`/authorize`、`/oauth/token`、`/test/summary` 都回 503，`/paste` 及其靜態資源仍可開啟。停用會中止服務，既有授權依原定期限到期。

## 文件依據

- [Claude 連接器登入](https://claude.com/docs/connectors/building/authentication)
- [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect)
- [Cloudflare Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)
