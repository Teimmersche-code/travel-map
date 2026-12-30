# 任務：PR 10 修正 2（Google 登入後顯示「無法完成登入」）

依據：SPEC **v10.1** §10.3、任務檔 `docs/tasks/pr10.md`。
來源：擁有者 2026-12-30 在真正的 Claude 連接時，畫面顯示「無法完成登入」。
只改 `spike/ai-connect/`（實作紀錄除外）。App、Rules、既有 Worker、SPEC 不動。與規格有出入、寫不清楚或做不到時停下回報，不自行改設計。

## 🔧 1 向 Google 換憑證時一定失敗（必修）
- 原因：`src/login.mjs` 的 `finishGoogle` 用 `fetch(..., { redirect: 'error' })`。Workers 執行環境預設不支援這個值，會直接丟出例外：`Invalid redirect value. Use "follow" or "manual"…`，外層 `catch` 再回「無法完成登入」。審查時已用同版 Wrangler 與相同的相容性設定重現；改成 `manual` 就能正常連到 Google。
- 為什麼測試沒發現：測試入口整個換掉 `fetch`，這個參數從來沒有交給真正的執行環境檢查。
- 修正：改為 `redirect: 'manual'`。遇到轉址時狀態碼是 3xx，`response.ok` 為否，照樣拒絕，不會把密鑰送往別處。不要改用 `follow`，也不要開相容性旗標。

## 🔧 2 失敗時記錄原因代號（小改）
- `/google/callback` 與 `/authorize` 拒絕時，在既有的紀錄加一個 `reason`，只用固定代號，例如 `google_token`、`claims`、`not_allowed`、`exception`。
- 不記錄授權碼、token、email、Google 的回應內容或例外訊息。給使用者看的文字不變。

## 測試
- `test/worker.mjs` 攔截 `fetch` 時，先執行 `new Request(url, options)`，讓執行環境檢查參數。先確認修正前登入流程的測試會失敗，再修正。
- 新增檢查：Google 端點回 3xx 時登入被拒，不建立授權；紀錄裡有 `reason`，沒有 email 與授權碼。
- `npm test`、`test/consent.browser.mjs`、`node test/local.mjs` 全部通過。根目錄測試與截圖不必重跑。

## 部署（只限 `travel-map-ai-test`，擁有者貼上指令時核准）
1. `npx wrangler deploy --dry-run` 核對目標與綁定。
2. 服務目前是開啟的，`wrangler.toml` 的 `TEST_ENABLED = "false"` 會在部署時蓋掉主控台的值。部署用 `npx wrangler deploy --var TEST_ENABLED:true` 維持開啟，`wrangler.toml` 不改。
3. 確認三個 Google 相關 secret 與 `TEST_ADMIN_KEY` 都還在（只看名稱），`/paste` 回 200、未登入的 `/mcp` 回 401。
4. 不執行刪除指令，不動其他 Worker 與帳號設定，不合併。

完成後 push、更新 PR #20 說明（保留最前面兩行）、實作紀錄寫一則，停下回報「PR 10 修正 2 完成並已部署」。
