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
