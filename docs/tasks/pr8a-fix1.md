# 任務：PR 8a 階段 A、B 修正 1（Worker）

依據：`docs/tasks/pr8a.md` B2、B3、B5、B7；審查對象公開 repo `917d916`、私人 repo `2550bab`。
只改公開 repo 的 `worker/`、其測試與 `docs/offline-maps-ops.md`。**私人 repo 審查通過，不修改。** Rules、App 程式、SPEC 不動。不合併、不部署 Worker、不執行 `maps.yml`。

審查方式：Claude 以 Cloudflare 的執行環境 workerd（2026-12-17 版、`compatibility_date` 2026-11-25）實際執行 `worker/index.mjs`，GitHub 與 Google 用模擬回應。🔧 1–3 都在其中重現。

## 🔧 1 `redirect: 'error'` 在 Workers 執行環境會直接丟出錯誤（必修，部署後完全不能用）
- 現象：正確的擁有者 token 一律得到 401 `invalid_token`，連 Google 公開金鑰都沒有去抓。錯誤訊息：`Invalid redirect value. Use "follow" or "manual".`
- 位置：`maps-auth.mjs` 抓公開金鑰；`maps-github.mjs` 的 `jobLog` 第二次請求（只修前者時，打包失敗一律變成 `failed`，看不到 `too_large`、`name_conflict`）。
- 修正：兩處改用 `redirect: 'manual'`，並維持「不是 2xx 就當失敗」。不加相容旗標。
- 測試：單元測試在 Node.js 執行，`redirect: 'error'` 在 Node.js 合法，所以測不出來。讓測試的模擬 `upstream` 遇到 `redirect` 不是 `follow`、`manual` 或未指定時丟出 `TypeError`，兩處都要經過。

## 🔧 2 GitHub 查不到「某一次執行」或「它的 log」時，之後永遠不能再打包（必修）
- 現象：所有 404 都當成 `token_invalid`。最近一個工作若停在未結束的狀態，而它的執行已被刪除，或工作失敗但 log 回 404（例：主機中途斷線沒有留下 log），`GET /maps/job` 與 `POST /maps/jobs` 從此都回 503 `token_invalid`，換鑰匙也沒有用。
- 修正：
  - **log** 回 404：視同讀不到 log，工作以 `failed` 結束並存檔。401、403（非限流）仍為 `token_invalid`。
  - **指定的執行**（`/actions/runs/{id}` 與其 `jobs`）回 404：觸發後 2 分鐘內維持目前狀態；超過 2 分鐘時，先讀 `maps.yml` 的執行清單確認鑰匙仍可用，清單讀得到 → 工作以 `failed` 結束並存檔；清單也讀不到 → 依清單的錯誤回 503，不改工作狀態。
  - 執行清單與觸發端點的 404 維持 `token_invalid`。
- 測試：log 404 → `failed`，且可再開始新工作；執行 404 且超過 2 分鐘 → `failed`，且可再開始；執行 404 且在 2 分鐘內 → 仍擋住新工作；執行與清單都 404 → 503 `token_invalid`，工作狀態不變。

## 🔧 3 抓不到 Google 公開金鑰時回成「登入無效」（小修）
- 現象：Google 金鑰端點連不上或回錯誤時回 401，使用者會以為要重新登入。
- 修正：這種情況回 503 `{ "error": "auth_unavailable" }`，不呼叫 GitHub。token 本身的問題照舊 401。
- 測試一例；操作手冊的錯誤對照加一列（稍後再試，不需要重新登入）。

## 📄 操作手冊補一句
「存檔後部署失敗」一節加：不要按 GitHub 的 **Re-run jobs**。它沿用同一個執行編號，已上傳的地圖檔名會重複而失敗；請依該節以 `publish` 重新部署，或重新送出打包。

## 完成後
`npm run build`、`npm test`、`npm run test:worker` 通過；commit、push，更新 PR #14 說明，STATUS 只寫「實作紀錄」。回報「PR 8a 修正 1 完成」，等 Claude 複查。
