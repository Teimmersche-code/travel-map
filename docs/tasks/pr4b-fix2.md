# 任務：PR 4b 修正 2（iPhone 雙指縮放時準星偏移，SPEC v4.0 §7.4）

修正 1（`52d8826`）部署後的 iPhone 續測（2026-12-03，iPhone 12 Pro 主畫面 App）：重新定位微調時，雙擊縮放與拖動正常，但**雙指縮放後準星下的位置仍會偏掉**。電腦滾輪、雙擊皆正常。本任務仍在 `pr4b-legs` 分支、PR #9 上進行。

開始前先讀 `AGENTS.md`，`git pull` 後讀 `docs/SPEC.md` v4.0 §7.4「微調位置」（縮放一律以畫面中心為中心，縮放不改變圖釘下的位置）。STATUS 只寫「實作紀錄」一節。

## 原因（Claude 審查推定，請先確認）
修正 1 以 `touchZoomRotate.enable({ around: 'center' })` 讓縮放本身以中心為錨點，但 MapLibre 的 `TouchPanHandler`（屬於 `dragPan`）在兩指時仍以手指中點的位移平移地圖（`node_modules/maplibre-gl/src/ui/handler/touch_pan.ts` 的 `_calculateTransform`），並回傳中點作為 `around`；雙指縮放時手指中點幾乎一定會移動，所以準星下的位置跑掉。

## 修正（`src/places/LocationPicker.tsx`）
- 微調模式期間，**兩指以上觸控時不平移地圖**：例如在地圖容器監聽 `touchstart`／`touchend`／`touchcancel`，觸控點 ≥ 2 時暫停 `dragPan`，回到 < 2 時恢復；或其他等效做法（例：雙指時自行計算縮放並 `jumpTo` 以中心縮放）。
- 雙指旋轉：維持目前專案的設定，不另外開啟。
- 單指拖動、雙擊縮放、電腦滾輪的行為不變（修正 1 已通過）。
- 離開微調模式（完成、取消、改用搜尋或網址、元件卸載）時一定恢復 `dragPan` 原狀態；不影響其他畫面（地圖瀏覽、描線）。

## 驗證與交付
- `npm run build`、`npm test`、`npm run test:worker` 通過（未改 Rules）。
- Chrome DevTools 觸控模擬或其他方式確認：雙指縮放時準星下的位置不變；單指仍可拖動；離開微調後地圖瀏覽的雙指縮放與拖動恢復原行為。實機由擁有者驗收。
- commit、push 到 `pr4b-legs`，在 STATUS「實作紀錄」新增一則。
- 只部署 **Hosting**。部署前確認 Firebase 目標為 `travel-map-ba5ce`，**等擁有者核准後才部署**。
- PR #9 說明的續測清單加註此修正。不要合併。
- 模型：Sol（高）。

## 擁有者續測
- iPhone：重新定位城堡，雙指放大縮小數次，準星下的位置不變；單指拖動正常；按取消後一般地圖的雙指縮放與拖動正常。
