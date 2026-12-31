# 任務：PR 10 修正 1（登入頁按鈕被瀏覽器擋住）

依據：SPEC **v10.1** §10.3、任務檔 `docs/tasks/pr10.md`。
來源：Claude 審查 PR #20（`ba520c7`）。
只改 `spike/ai-connect/`（實作紀錄除外）。App、Rules、既有 Worker、SPEC 不動。做完後 push、實作紀錄寫一則、停下回報「PR 10 修正 1 完成」。**不合併、不部署、不建立雲端資源或密鑰**。與規格有出入、寫不清楚或做不到時停下回報，不自行改設計。

## 🔧 1 按「同意並登入」或「取消」沒有反應（必修）
- 現象：用真實 Chromium 開同意頁，按任一個按鈕都停在原頁。主控台訊息是 `Sending form data to '…/authorize' violates … "form-action 'self'"`。
- 原因：`src/worker.mjs` 對所有回應加上 `form-action 'self'`。瀏覽器送出表單後，連後續轉址也套用這條限制，所以轉到 `accounts.google.com`（同意）和 `claude.ai`（取消）都被擋。現有測試用 `fetch`，不執行 CSP，所以沒有發現。
- 修正：**只有 `/authorize` 的回應**拿掉 `form-action`，其他 CSP 項目不變；其他路徑維持 `form-action 'self'`。不要改成列出網域：Google 登入途中可能再轉到其他網域，列不完整就會又被擋。表單的 `action` 是寫死的 `/authorize`，頁面也沒有可插入的內容。
- 審查時已在暫存副本驗證：這樣改之後，兩個按鈕都能離開同意頁，分別到 `accounts.google.com` 與 `claude.ai`。

## 🔧 2 Google 登入一律先選帳號（小改）
- `src/login.mjs` 送往 Google 的參數加上 `prompt=select_account`。
- 原因：瀏覽器只登入一個 Google 帳號時，Google 可能直接沿用；若那不是允許的帳號，使用者會一直被拒絕，沒有機會換。

## 測試與交付
- 新增一項真實瀏覽器測試（Playwright Chromium，伺服器用本機 Worker，**不可**用 `page.route` 取代 `/authorize` 的回應）：
  1. 按「同意並登入」：瀏覽器送出前往 `accounts.google.com` 的請求，且帶有 `prompt=select_account`。
  2. 按「取消」：瀏覽器送出前往 `claude.ai` 回呼網址的請求，且帶有 `error=access_denied`。
  3. 對外的兩個網域在測試裡攔截，不真的連線。
- 新增檢查：`/authorize` 的 CSP 沒有 `form-action`、仍有 `frame-ancestors 'none'`；貼上測試頁仍有 `form-action 'self'`。
- 先確認第 1、2 項在修正前會失敗，再修正。
- `spike/ai-connect` 的 `npm test` 與新增的瀏覽器測試全部通過，README 補上執行方式。根目錄測試與截圖不必重跑（沒有改到）。
- 更新 PR #20 說明：範圍寫到修正 1 與測試結果。保留說明最前面兩行。
