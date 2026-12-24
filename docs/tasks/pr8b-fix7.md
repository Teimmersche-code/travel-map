# 任務：PR 8b 修正 7（一項）

依據：SPEC **v9.7** §7.7、`docs/tasks/pr8b-fix6.md` 🔧 1（本項是它的補正）。
來源：擁有者 iPhone 重驗（2026-12-24 15:47–15:51，正式站 `2108db73183120b0`）。
SPEC、design、Worker（Cloudflare）、Rules 不動。做完後 push、實作紀錄寫一則、停下回報「PR 8b 修正 7 完成」。不合併、不部署。

## 🔧 1 iPhone 沒有真的用到 Worker 寫入，悄悄退回 `createWritable`
- 現象（實機）：下載、中斷、繼續都成功，但剩餘空間由 41,201.4 MB 變為 29,145.6 MB（只下載約 114 MB），仍嚴重失真。
- 原因：`workerWriter` 把 `FileSystemFileHandle` 以 `postMessage` 傳給 Worker。Safari 不能複製這種物件，會丟出 `DataCloneError`，試寫失敗後 `selectMethod` 就改用下一個方式 `createWritable`。這是修正 6 任務檔沒考慮到的，不是實作錯誤。
- 依據：
  - WebKit 原始碼 `SerializedScriptValue.cpp` 以 `fileSystemHandleSerializationEnabled` 控制能否複製，2026-07-14 才在主線改為預設啟用（commit `6ff71b62be`），iPhone 目前的版本不一定包含。
  - 其他專案回報相同錯誤，且同樣改為傳檔名解決（WindShare PR #254；dev.to「Browser-Side MP4 Muxing…Safari's DataCloneError」）。
  - Claude 在 Chrome 模擬「不能傳遞檔案代碼」：`4328b71` 的 Worker 每次都被拒絕並改用 `createWritable`；改為傳名稱後，拒絕 0 次、`createWritable` 0 次，中斷後可再下載，沒有殘檔。
- 修正：
  - 主執行緒只把**資料夾名稱與檔名**（字串）傳給 Worker；Worker 自己以 `navigator.storage.getDirectory()` 開啟資料夾、建立檔案並呼叫 `createSyncAccessHandle()`。任何 `postMessage` 都不可帶檔案或資料夾代碼。
  - 中斷、離頁、試寫失敗時的收尾維持修正 6 的行為：Worker 開檔到一半被結束時，留下的檔案要當下刪除，或由下次下載前的殘檔清理處理。
  - **記錄實際使用的寫入方式**：每次選定方式時，以現有的 `recordEvent` 記一筆「離線地圖寫入方式：〈方式〉」；某個方式試寫失敗而改用下一個時，也記下該方式與錯誤名稱（例如「離線地圖寫入方式 worker 不可用 · DataCloneError」）。不記檔名與行程資料，畫面不變。目的是讓 iPhone 重驗時能從同步診斷直接確認，不再只靠剩餘空間推測。
- 測試（`test/offline-storage.browser.mjs`）：
  - 整個測試期間，讓 `Worker.postMessage` 收到檔案或資料夾代碼時丟出 `DataCloneError`（模擬 Safari），Worker 寫入仍為第一順位，且不呼叫 `createWritable`。
  - 既有的中斷續下、離頁、Worker 不可用時的備用順序、殘檔清理照常通過。
  - 檢查選定方式與改用下一個方式時都有記錄。

## 測試與交付
`npm run build`、`npm test`、`npm run test:worker`、瀏覽器儲存測試、`screenshots-pr8b.mjs` 的下載情境通過；`account-*` 與 Rules 不必重跑。更新 PR #15 說明的測試數字，「範圍」寫到修正 1–7。
