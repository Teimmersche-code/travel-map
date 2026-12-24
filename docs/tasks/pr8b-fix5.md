# 任務：PR 8b 階段 C 修正 5（一項）

依據：SPEC **v9.6** §7.7、design §2.15；審查對象 `33d269e`（PR #15）。
SPEC、design、Worker、Rules、`firestore.indexes.json` 不動。做完後 push、實作紀錄寫一則、停下回報「PR 8b 修正 5 完成」。不合併、不部署。

修正 4 的 🔧 1–6 都已複查通過，不必再動。

## 🔧 1 主機區讀行程的查詢在正式站會因為缺索引而失敗
- 現象（Claude 以「缺索引就拒絕」的模擬資料層重現）：正式站的「主機上的地圖」會一直顯示「無法確認哪些行程正在使用地圖，請稍後重試。」，所有地圖都沒有「⋯」，無法從主機刪除。
- 原因：`src/offline/AccountMaps.tsx` 的 `readHostUsage` 用 `orderBy(documentId(), 'desc')` 讓查詢和手機區的即時查詢分開。Firestore 自動建立的 `array-contains` 索引，文件編號只有正序；倒序要另建索引，`firestore.indexes.json` 沒有。Firestore 模擬器不檢查索引，所以測試都會通過。
- 依據：Firebase 文件「Index types in Cloud Firestore」（`__name__` 用非預設方向排序要建立索引）、「Connect your app to the Cloud Firestore Emulator」（模擬器不追蹤複合索引）。
- 修正：分開查詢的目的正確，要保留；改用不需要索引的寫法 `query(memberTrips(uid), limit(1000))`，註解寫明原因（和即時查詢分開；不可用文件編號倒序，正式站沒有索引）。已用 `queryEqual` 確認它和 `memberTrips(uid)` 是不同的查詢；`orderBy(documentId())` 正序則會被視為同一個查詢，不能用。
- 測試：`npm test` 加一個原始碼檢查：`src/` 內不可出現文件編號倒序的 `orderBy`（含 `documentId()` 與 `'__name__'` 兩種寫法）。

## 測試與交付
`npm run build`、`npm test`、`npm run test:worker`、`screenshots-pr8b.mjs` 的 `account-*` 情境通過；其他情境與 Rules 不必重跑。更新 PR #15 說明的測試數字。
