# 任務：PR 8b 修正 6（兩項）

依據：SPEC **v9.7** §7.4「GitHub Actions」、§7.7「刪除」、決策 DH；design §2.15「離線地圖（手機與主機）」。
來源：擁有者 iPhone 驗收（2026-12-24，iPhone 12 Pro、iOS 27.2.1，正式站 `3f3484bf4bec4140`）。
SPEC、design、Worker、Rules 不動。做完後 push、實作紀錄寫一則、停下回報「PR 8b 修正 6 完成」。不合併、不部署。

## 🔧 1 iPhone 下載地圖後，剩餘空間與用量嚴重失真
- 現象（實機）：剩餘空間 41,201.5 MB，下載 89.9 MB 的地圖後只剩 439.2 MB；帳號設定「行程副本」也跟著虛增。關閉 App 重開才恢復為 41,110.3 MB。
- 影響：數字會誤導使用者清除行程副本；`storage.ts` 的 `freeBytes()` 用同一個估計值，剛好低於下一張地圖大小時會誤報「手機空間不足」。
- 原因：`createWritable` 在 WebKit 先寫暫存檔，每次 `write` 都以「目前寫到的總長度減正式檔大小」申請空間；正式檔在關閉前是 0，所以每一塊都把前面全部再算一次，總額約隨檔案大小平方成長。`storage.estimate()` 回報的是申請額，不是實際大小。另外，WebKit 正常關閉時只把暫存檔複製過去、不刪除，可能留下整份副本。
- 依據：WebKit 原始碼 `Source/WebKit/NetworkProcess/storage/FileSystemStorageHandle.cpp` 的 `computeCommandSpace`、`closeWritable`、`requestNewCapacityForSyncAccessHandle`，以及 `OriginQuotaManager.cpp` 的 `usage`、`grantFastPath`。
- 修正：寫入方式的順序改為 **`worker`（`createSyncAccessHandle`）→ `writable` → `cache` → `blob`**，所有瀏覽器相同，不判斷瀏覽器。取代 `docs/tasks/pr8b.md` 階段 A 寫的順序。下載前以小檔試寫再決定方式的做法不變。
- 一併確認：
  - 收到的資料仍逐塊寫入，不把整張地圖留在記憶體。
  - 下載中斷、離開頁面、試寫失敗時，Worker 要結束並放開檔案；未完成的檔案當下刪除，刪不掉時由下次下載前的殘檔清理處理，不可擋住「繼續下載」。
  - 手機上原有的地圖照常讀取，不重新下載、不改資料庫版本。
- 測試（`test/offline-storage.browser.mjs`）：
  - 既有情境改以 Worker 為第一順位，並保留 Worker 不可用時依序改用 `createWritable`、Cache Storage 的檢查。
  - 加一項：Worker 可用時，整個下載過程（含試寫）不呼叫 `createWritable`。
  - 加一項：以 Worker 寫入時在途中中斷，再下載同一張可以成功，且沒有留下殘檔。
  - Claude 已在 Chrome 以改過順序的副本試跑（模擬 90 MB、每塊 64 KB）：途中中斷、離開頁面式的取消、重新下載都成功，沒有殘檔，`createWritable` 呼叫 0 次。
  - 這個用量問題只在 WebKit 出現，Chrome／Edge 測不出來，以擁有者 iPhone 重驗為準。

## 🔧 2 從主機刪除時的等待方式（決策 DH）
- 現象：按下「從主機刪除」後 30 秒才第一次查詢狀態，畫面只寫「刪除中」，擁有者等了 10–20 秒以為卡住。
- 修正：
  - 進行中的工作是**刪除**時每 10 秒查一次；打包、重新打包，以及看不出種類的工作（`job` 為 `null` 或手動觸發）維持 30 秒。畫面不在前景時不查、回到前景立即查一次的規則不變。
  - `AccountMaps.tsx` 該列文字改為「刪除中，約需 1 分鐘，完成後會自動更新」。
- 測試：`npm test` 以假計時器檢查刪除 10 秒、打包 30 秒、種類不明 30 秒，以及工作結束後不再查詢；`screenshots-pr8b.mjs` 的 `account-*` 情境更新文字，並確認停在頁面上、不做任何操作時，刪除成功後該列會自己消失。

## 測試與交付
`npm run build`、`npm test`、`npm run test:worker`、瀏覽器儲存測試、`screenshots-pr8b.mjs` 中下載與 `account-*` 的情境通過；Rules 不必重跑。更新 PR #15 說明的測試數字，「範圍」寫到修正 1–6。
