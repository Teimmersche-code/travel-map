# 任務：PR 0 技術驗證（docs/SPEC.md §10.0）

開始前先讀 `AGENTS.md`、`docs/SPEC.md`（v1.5）、`docs/STATUS.md`（特別是「環境資訊」與「待確認議題」）。
本 PR 只做 §10.0 的 11 項技術驗證。不做 PR 1 以後的功能，也不做 §4.1 的樣式自訂。

## 交付物
1. `spike/`：測試頁、腳本、Worker、Rules 與 Emulator 測試。不併入正式程式。
2. `spike/README.md`：操作手冊，需要擁有者做的步驟要具體到「點哪裡、預期看到什麼」。
3. `docs/spike-report.md`：11 項的報告，格式見文末。
4. `docs/STATUS.md`：只更新「實作紀錄」一節。
5. PR，說明格式依 `AGENTS.md`。

## Git 與 PR
- `main` 有分支保護。開分支 `pr0-spike` 工作，完成後用 `gh pr create` 開 PR。**不要合併。**
- 不提交建置產物、`dist-tiles/`、`*.pmtiles`、Geofabrik 原始資料。

## 分工
- **你在 Windows 主機上做**：撰寫程式、`npm` 建置、單元測試、Firestore Emulator 測試（主機已有 Java 21）、執行 Planetiler（第 4 項）、部署 Firebase Hosting 與 Firestore Rules。部署與下載大檔前先說明，等待核准。
- **擁有者做**：iPhone 實機測試、Firebase / Google Cloud / Cloudflare 主控台的任何設定、`wrangler login`。
- **不要修改任何主控台設定**。STATUS「待確認議題」中延後的兩件事（Browser API key 的 referrer 限制、App Check 強制驗證），這個 PR 期間都不要做，也不要寫腳本去做。
- 沒在 iPhone 上實測的項目，報告一律標「未測」。

## Firebase 規則（帳號下還有其他專案）
- 所有 Firebase 設定檔放在 `spike/`：`firebase.json`、`.firebaserc`（預設專案 `travel-map-ba5ce`，可提交）、`firestore.rules`。**不要在 repo 根目錄建立 `firebase.json`**，那留給 PR 1。
- 每個 firebase 指令都要明確加 `--project travel-map-ba5ce`，部署前先執行 `firebase use` 確認目標。
- 只部署 `hosting` 與 `firestore:rules`，不部署其他項目。
- 前端設定用 STATUS「環境資訊」中的 `firebaseConfig`（可公開、可提交），寫在 `spike/src/firebase-config.ts`。

## Cloudflare 規則（帳號內有其他專案）
- Worker 名稱固定為 `travel-map-shortlink`。
- 部署前先列出現有 Workers，確認沒有同名。
- **禁止執行任何刪除指令**（`wrangler delete` 等），不修改其他 Workers 與帳號設定。
- `wrangler.toml` 不放 account ID，用 `npx wrangler` 執行。需要登入時，請擁有者執行 `npx wrangler login`。

## 共通要求
- 技術沿用 SPEC §4（Vite + React + TS、MapLibre、Firebase JS SDK），程式碼可以很陽春。
- 開發伺服器固定一個連接埠（`strictPort`），寫進報告。之後設定 API key 的 referrer 限制要用。
- spike 要能加入主畫面：要有 manifest，以及預先快取 spike 本體的 Service Worker，飛航模式下才打得開。**`.pmtiles` 不可預先快取。**
- 測試首頁要列出 11 項的連結。頁首顯示：UA 與 iOS 版本、是否為主畫面模式（`navigator.standalone`、`display-mode: standalone`）、連線狀態、登入狀態（uid 與 provider）、`storage.estimate()` 的結果與 `persisted()` 狀態、目前使用的 `authDomain`。
- 每個測試頁都要有「複製結果」按鈕，產生一段純文字（時間、iOS 版本、是否 standalone、各步驟結果），供擁有者貼回來寫報告。
- 介面文字用繁中，程式碼用英文。
- **測試資料**（repo 是公開的）：行程一律用虛構資料。景點、地址、短網址的範例只用公開知名地標（大教堂、宮殿、主要車站、博物館），不可出現住宿或可能是擁有者真實行程的內容。測試頁以執行時輸入為主。
- **外部服務規則**：測試頁也要遵守 AGENTS.md。頁面要顯示 OSM、OpenFreeMap、OpenMapTiles 的 attribution 與 Transitous sources 連結，聯絡資訊放 GitHub repo 網址。你自己從主機呼叫外部 API 時，只能少量確認回應格式，不可批次或大量呼叫。
- 不使用 Cloud Functions、Cloud Storage，不提交任何密鑰或 `.env`。

## 各項目做法

**1. iPhone 離線底圖**
- 從 Hosting 的 `/tiles/<name>.pmtiles` 整檔下載（檔案由第 4 項產生），顯示下載進度。下載前先檢查 `storage.estimate()`，並呼叫 `storage.persist()`。
- 存入 OPFS。iOS 不支援某種寫法時，依序嘗試替代方案（例如 Worker 內的 `createSyncAccessHandle`、Cache Storage、IndexedDB Blob），**記錄實際成功的是哪一種**。
- 用 pmtiles 的檔案來源搭配 MapLibre 顯示。
- 頁面上提供「檢查已存檔案」（顯示大小與存入時間），以及獨立的「重新下載」按鈕，避免重複消耗 Hosting 每日 360 MB 的傳輸額度。

**2. 主畫面 App 的 Google 登入**
- popup 與 redirect 兩個按鈕都要做，persistence 用 `indexedDBLocalPersistence`。
- `authDomain` 要能在 `travel-map-ba5ce.firebaseapp.com` 與 `travel-map-ba5ce.web.app` 之間切換（用頁面開關，存在 localStorage）。依據是 Firebase 文件〈Best practices for using signInWithRedirect on browsers that block third-party storage access〉。
- README 寫明：使用 `web.app` 前，擁有者要在 Google Cloud 主控台的 OAuth 用戶端加入重新導向 URI `https://travel-map-ba5ce.web.app/__/auth/handler`。
- 記錄四種組合（2 種登入方式 × 2 種 authDomain）在 standalone 模式下的結果，以及關閉重開後的狀態。報告中提出建議的組合，供 STATUS「待確認議題」決定。

**3. Firestore 離線快取**
- 啟用 `persistentLocalCache`，快取容量不限。用一個只限本人讀寫的 spike collection。
- 步驟：上線時讀取 → 飛航模式冷啟動後讀取 → 離線時用 `updateDoc` 修改一個欄位 → 恢復網路後，在 Windows Chrome 確認看得到這筆修改。
- 頁面顯示 `hasPendingWrites`。

**4. Planetiler 產生離線檔**（由你在主機上執行）
- 寫 `spike/scripts/build-offline.ps1` 雛形，參數照 SPEC §9.1（`-Name`、`-Source`、`-Bounds`）。
- 必須可無互動執行；開頭檢查 Java 21 以上。Geofabrik 原始資料與 Planetiler jar 快取在 repo 外（例如 `%LOCALAPPDATA%\travel-map\`），快取 7 天內沿用。
- 輸出到 `dist-tiles/` 並更新 `manifest.json`。建置 spike 時把 `dist-tiles/` 複製到輸出目錄的 `/tiles/`。
- 先估算下載量與磁碟用量，向擁有者確認後再執行。
- 做一份共用樣式：以 OpenFreeMap Positron 原樣為基礎，**不做 §4.1 的自訂**，source 可切換為線上 OpenFreeMap 或本機 pmtiles。glyphs 與 sprites 自行打包，記錄打包後的大小。
- 做一個比對頁：同一視角、同一份樣式，分別顯示線上與離線來源。
- **要記錄的已知議題**：SPEC 範例的薩爾斯堡範圍 `12.90,47.70,13.20,47.88` 含有德國側（Freilassing 一帶），只用 austria 的資料會缺這一塊。記錄實際狀況與可行的處理方式，**不要自行改變 §9 的流程**。

**5. Transitous**
- 先查閱 MOTIS 2 的 OpenAPI 文件，確認 `/plan` 的路徑、版本，以及 leg geometry、duration、distance 的格式。只使用 `https://api.transitous.org/api/`。
- 預設五組查詢，起訖點全用公開地標或主要車站：慕尼黑、薩爾斯堡、維也納市區各一組，加上慕尼黑→薩爾斯堡、薩爾斯堡→維也納兩組城際。出發時間預設為下一個平日 10:00。
- 每組一個按鈕，只在按下時才呼叫。
- 結果要在地圖上畫出路徑，並列出各段的方式、路線、方向、上下車站、時間、距離。
- 記錄瀏覽器的 CORS 結果，以及查不到的區域。

**6. Nominatim**
- 做搜尋頁：全頁節流每秒最多 1 次、相同查詢走本機快取。參數用 `format=jsonv2&addressdetails=1`。
- 定義一套規則，把結果對應到「門牌 / 街道 / 區域」三級精度，規則寫進報告。
- 擁有者會輸入 5 個景點名稱，以及每個城市 3 個地址。

**7. 照片處理**
- 用 `<input type=file accept="image/*">` 選圖。記錄 iOS 實際交出的 `file.type`。
- 處理：長邊縮到 1280 px → 輸出 JPEG，品質 0.75 起跳，目標 ≤ 300 KB；超過 900 KB 就逐步降品質，仍超過則拒絕。
- 檢查輸出中沒有 EXIF（APP1 "Exif" 區段）。
- 以 Bytes 存入 Firestore，讀回後顯示，並顯示處理前後的大小。

**8. App Check**（排在最後，於 PR 0 收尾時由擁有者開啟）
- 實作 `ReCaptchaEnterpriseProvider`（score-based 金鑰）。site key 由擁有者建立後提供，site key 可以提交。debug token 不得提交。
- 計費依據：沒有綁帳單的專案屬於 Essentials 級，每月免費 10,000 次評估，超過時回傳錯誤、不會收費。請依 token TTL 估算本專案的每月用量，寫進報告。
- README 寫出收尾時的步驟：
  1. 擁有者建立金鑰並註冊 App Check
  2. 觀察 metrics
  3. 開啟 Firestore 強制驗證
  4. 重測第 3、7、11 項
  5. 確認不帶 token 的請求被拒絕
  6. 確認離線後恢復網路時 token 會刷新、同步正常
- 程式碼要在沒有 site key 時略過 App Check 初始化，不影響其他項目的測試。

**9. Google Maps 短網址解析**
- `spike/worker/`：只接受 `maps.app.goo.gl` 與 `goo.gl/maps`。
- 用 `redirect: 'manual'` 逐次跟隨轉址，最多 5 次，每次都要檢查目的地是 Google 網域。遇到 `consent.google.com`（從歐洲節點請求時可能出現）要從 `continue` 參數取出原網址。
- 只回傳最終的完整網址。
- 檢查 Origin，允許 `https://travel-map-ba5ce.web.app`、`https://travel-map-ba5ce.firebaseapp.com`，以及開發用的 localhost 連接埠。
- 前端解析：優先取 `!3d…!4d…`，其次 `@lat,lng`（需提示精度較低），並從 `/place/<名稱>/` 取出名稱。
- 解析器要有單元測試，fixture 用虛構或公開地標的網址。
- 依上方「Cloudflare 規則」部署。

**10. Photon**
- 呼叫 `photon.komoot.io`：輸入停頓 300 ms 且至少 3 字元才送出；用 `AbortController` 確保同時只有一個請求；同一字串走快取；查詢偏向目前地圖範圍。
- 擁有者會用 5 個景點的部分名稱測試。

**11. 邀請碼加入**
- spike 的 Rules 依 SPEC §6、§6.2 撰寫，trips 只需要加入流程用到的欄位。第 3、7 項用的 spike collection 也要寫進同一份 Rules。
- 用 `@firebase/rules-unit-testing` 寫 Emulator 測試，**全部要在主機跑過才能部署 Rules**。至少涵蓋：
  - 持有效邀請碼可以加入。
  - 以下情況要被拒絕：邀請碼過期、邀請碼不存在、竄改其他欄位（含別人的 `memberNames` 或 `memberAuth`、`ownerUid`、加入別人的 uid）、超過 3 人、匿名使用者建立行程、非成員讀取 invites、非擁有者建立 invite。
  - Google 帳號可以建立行程。
- 測試頁要做出 §6.2 的流程：
  - 擁有者建立行程與邀請。
  - 在 Safari（非 standalone）開啟時，只顯示加入主畫面的步驟與「複製邀請碼」，不允許加入。
  - standalone 模式下「我有邀請碼」→ 讀取剪貼簿（需使用者確認）→ 輸入顯示名稱 → 匿名登入 → 加入。
  - 用 `linkWithPopup` 與 `linkWithRedirect` 升級為 Google，驗證 uid 不變、仍是成員。升級測試要用擁有者以外的 Google 帳號。

## spike/README.md 的測試順序
第 1、11 項要隔 2 天重測，第 1 項的檔案又來自第 4 項，所以建議順序為：4 → 部署 → 1、11（開始計算 2 天）→ 2、3、5、6、7、9、10 → 隔 2 天重測 1、11 → 收尾時做 8。

## docs/spike-report.md 格式
- 開頭放總表：# / 項目 / 結果（通過 / 失敗 / 有條件通過 / 未測）/ iOS 版本 / 測試日期。
- 每項一節：測試步驟與觀察、遇到的問題與解法、**對正式架構的影響或建議**。
- 另設以下各節：
  - 最低 iOS 版本建議（供 SPEC §11 的 README 使用）
  - 檔案大小紀錄（pmtiles、glyphs、sprites、spike 本體）
  - 開發用連接埠
  - authDomain 建議
  - 未解決的疑問
- 你在主機上驗證過的部分照實填寫；需要實機的部分標「未測」，留欄位給擁有者。

任何項目無法照規格實作時，寫在 PR 說明的「疑問」欄，不要自行改變設計。
## 執行方式
1. 先建立分支 pr0-spike，把本指令全文存成 docs/tasks/pr0.md 並 commit。
2. 依 spike/README.md 的建議順序實作（4 → 部署 → 1、11 → 2、3、5、6、7、9、10 → 8）。
3. 每完成一組，就 commit、push，並更新 docs/STATUS.md 的「實作紀錄」。
4. 只在需要擁有者操作時停下來（核准部署、主控台設定、iPhone 實測），其餘連續進行。
5. 如果對話被摘要，或不確定規則，先重讀 AGENTS.md 和 docs/tasks/pr0.md 再繼續。
