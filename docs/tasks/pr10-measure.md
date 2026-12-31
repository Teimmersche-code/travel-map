# 任務：PR 10 階段 C 量測（正式環境）

依據：SPEC **v10.1** §10.3「驗收」、`docs/tasks/pr10.md` 階段 C、`spike/ai-connect/README.md`「量測與停用」。
只動 `travel-map-ai-test` 與 `spike/ai-connect/REPORT.md`、STATUS「實作紀錄」。**不改程式、不重新部署程式、不合併、不執行刪除指令、不動其他 Worker 與帳號設定、不升級付費。** 做不到或數字不合理時停下回報，不推測補值。

## 1. 讀取 CPU 時間
- 從 Workers Logs 取 2026-12-30 15:00 UTC 之後 `travel-map-ai-test` 的 invocation，以 `cpuTimeMs` 依 REPORT.md 的步驟分列次數、中位數、最大值。Durable Object 分開列。沒有出現過的步驟寫「無樣本」。
- `cpuTimeMs` 為整數毫秒，記下是否捨去小數。若另有 `$workers`／GraphQL 的更細數值（例如 P50、P99 微秒），一併列出並註明來源。
- 列出所有非 2xx／3xx 的請求（步驟、狀態碼、`reason`）與是否有 `exceededCpu`。
- 檢查紀錄裡沒有授權碼、token、email。若有，立即把 `TEST_ENABLED` 改為 `false` 並回報，不要把內容貼出來。

## 2. 每題請求數
- 擁有者問了三題：約 15:08（第 1 題，電腦）、15:11～15:13（第 2、3 題，iPhone），以上為 UTC。列出每題的 MCP 請求數、呼叫的動作與讀取的段落代號。第 1 題要確認只讀總覽與 `days-1-4`。
- 15:13～15:15 有一批連續讀取是審查用的取樣，不算進每題平均，但算進 CPU 樣本。

## 3. 寫入量
- 重新產生 `TEST_ADMIN_KEY` 並直接寫入 secret（只用於這次量測，不顯示、不存檔、不提交）。寫入後確認 `TEST_ENABLED` 仍為 `true`。
- 先送 `{"version":1}`，再各跑 200 次：`{"mode":"one","saves":20}` 十次、`{"mode":"all","saves":20}` 十次。加總 `rowsWritten`。
- 最後送 `{"version":2}`，**停在第 2 版**，留給擁有者隔天測試。

## 4. 用量
- 記下量測前後的全帳號用量（Workers 請求、Durable Objects 寫入列數、KV 寫入）。
- 以實測值推算密集一天（改 200 次、問 100 題，App 每次送出另計一次 CORS 預檢），填入 REPORT.md 與免費額度占比。

## 交付
- 填 REPORT.md 有數據的欄位；實機與隔天登入的欄位留白，由 Claude 填。不含帳號、email、密鑰。
- 服務**保持開啟**。push、實作紀錄寫一則，停下回報「PR 10 量測完成」，並附 CPU 表、每題請求數與用量。

---

## 續做（2026-12-30，第一次量測停下後）

第一次結果：166 次請求全部成功，中位數 3.064 ms、P99 19.889 ms、最大 24.120 ms，5 個不同分鐘的峰值超過 10 ms；Workers Logs API 回 403。
判讀：官方說明偶爾超過 10 ms 會容許，**持續**超過才會中斷（`exceededCpu`）。所以要先分清楚是哪個步驟、每次都超過還是只有剛啟動時超過。**超過 10 ms 不必再停下，照實記錄並做完以下步驟；** 只有出現 `exceededCpu`、非預期的 5xx 或敏感資料時才停。

### A. 用現有資料定位（不需要擁有者操作）
1. 用 GraphQL `workersInvocationsAdaptive` 查 2026-12-30 15:00 UTC 之後的 `travel-map-ai-test`，以 `datetime`（秒）、`status`、`scriptVersion` 分組，取請求數、subrequests、CPU P50／P99（微秒）。有取樣時註明。
2. 列出 CPU 超過 7 ms 的每一秒，連同前後 10 秒的請求。依順序與 subrequests 推測步驟：同意畫面（讀 CIMD 文件）→ 數秒 → 按下同意 → 數秒 → Google 回呼（連 Google 並寫 KV）→ 換 token → `/mcp`。無法確定就寫「無法判定」。
3. 15:13:30～15:13:50 前後約 23 次是連續讀取，單獨列一組，用來看服務已啟動時的讀取成本。
4. 標出每個峰值之前多久沒有請求，用來判斷是否和剛啟動有關。

### B. 即時取樣（A 仍無法判定時一併做）
1. 用 `npx wrangler tail travel-map-ai-test --format json`，**直接用管線過濾**，只輸出 `eventTimestamp`、`outcome`、`cpuTime`、請求方法、路徑（去掉 `?` 之後）、狀態碼，以及程式自己的 log 欄位 `step`、`reason`。原始輸出不可存檔、不可顯示：裡面的網址帶有授權碼。
2. 開著 tail，對下列公開步驟各送 10 次，前 1 次在閒置 10 分鐘以上之後送：中繼資料、同意畫面（用 Claude 的 CIMD 網址 `https://claude.ai/oauth/mcp-oauth-client-metadata`）、未登入的 `/mcp`。不要送 `/register`，以免多寫 KV。
3. 若 tail 也沒有權限，寫明缺哪個權限並略過，不要自行增加權限。

### C. 完成原本第 3、4 節
重新產生 `TEST_ADMIN_KEY`、模擬儲存、切到第 2 版、記錄用量與推算。KV 另外算出每次登入平均寫幾次（目前 5 次登入，當日共 34 次）。

### D. 交付
同原本的「交付」。CPU 表分成「剛啟動」與「已啟動」兩欄；推測得來的步驟要標明是推測。完成後 push，停下回報「PR 10 量測完成」。

---

## 補查：更新 token 的 CPU（2026-12-31）

擁有者最後一次登入是 2026-12-30 15:43 UTC，約 17:15～17:18 UTC 在 iPhone 問第 1 題，不必重新登入。access token 效期 1 小時，這段時間應有一次更新 token。只查資料，不送請求、不改程式、不部署、不輪替金鑰。

1. 用 GraphQL `workersInvocationsAdaptive` 查 2026-12-30 16:10 UTC 之後的 `travel-map-ai-test`，依秒、HTTP 狀態、版本分組，列出請求數、子請求數、CPU（微秒）、啟動 CPU 與取樣間隔。
2. 找出更新 token：預期是一次 401 之後，或在 MCP 讀取之前的單獨一次 200。寫明判斷依據；無法確定就寫「無法判定」，不要硬套。
3. 查同一時段的 KV 寫入次數，協助確認是否真的更新過。
4. 列出這題的 MCP 讀取 CPU，以及是否有 `exceededCpu` 或 5xx。
5. 結果補進 REPORT.md 的「更新 token」列與新的小節，實作紀錄加一句。push 後停下回報「PR 10 補查完成」。
