# GuideMap 架構

核對基準：`f955aa8`（2026-12-26，SPEC v10.0）。本檔寫「程式現在怎麼運作」，設計理由與細節看 [SPEC](SPEC.md)。改到本檔描述的內容時，在同一個 PR 更新本檔。

相關文件：[資料契約](data-contract.md)、[踩坑清單](pitfalls.md)、[使用手冊](manual.md)。

## 1. 全貌

```
iPhone / iPad 主畫面 App、電腦瀏覽器（React PWA，單一網站）
 ├─ Firebase Auth ........ Google 登入、匿名登入（邀請碼）
 ├─ Cloud Firestore ...... 行程資料與照片；本機快取、離線排隊
 ├─ Firebase Hosting ..... App 網站；另一個網站放離線地圖
 ├─ Cloudflare Worker .... 地點搜尋代理、短網址解析、打包轉接
 │    └─ GitHub Actions（私人 repo travel-map-tiles）打包離線地圖
 └─ 直接呼叫 ............. OpenFreeMap、Transitous、Photon、Wikidata、MyMemory
```

- 沒有自己的後端伺服器。資料權限完全靠 `firestore.rules`（SPEC §6）。
- 維持 Firebase Spark 免費方案，不使用 Cloud Functions 與 Cloud Storage（SPEC §6.1、§8.2）。

## 2. 程式分區

| 位置 | 責任 |
|---|---|
| `src/main.tsx` | 入口。依網址決定畫面，啟動換頁保護與字級 |
| `src/navigation.ts` | 處理 App 內換頁、返回、未儲存詢問與整頁載入 |
| `src/app-update.ts`、`src/ui/lazy-screen.tsx` | 偵測新版、等候操作結束、提示重新載入 |
| `src/model/index.ts` | 全部資料的 TypeScript 型別 |
| `src/firebase/` | 連線設定、登入、App Check、監聽與重連、寫入失敗提示、連帶刪除、用量估計、診斷 |
| `src/trips/` | 行程列表、主畫面、設定、邀請、成員資料、匯出匯入 |
| `src/days/`、`src/places/`、`src/legs/`、`src/photos/` | 天數、地點與搜尋、連線與路線、照片。各自的 `data.ts` 集中讀寫 |
| `src/map/` | 底圖、標記、路線的顯示。樣式設定集中在 `style-config.ts` |
| `src/offline/` | 準備離線、離線地圖的判斷、打包、下載與儲存 |
| `src/ui/` | 共用元件、日期時間、字級、表單離開確認 |
| `worker/` | Cloudflare Worker |
| `test/`、`test/rules/`、`worker/test/` | App 單元測試、Rules 測試、Worker 測試 |
| `scripts/` | 底圖資產準備、建置檢查、截圖與畫面檢查、手冊閱讀版 |
| `dev/` | 打包服務的本機測試頁，不進正式建置 |
| `spike/` | PR 0 技術驗證，不是正式程式 |

**最集中的檔案**：`src/trips/TripWorkspace.tsx`（538 行）是行程主畫面，負責組合天數、地點、路線、照片、地圖，以及檢視／編輯模式。

**較獨立的部分**：`TripMarkers`、`TripRoutes`、`places/itinerary.ts` 執行時不載入 Firebase。`TravelMap` 會經由離線地圖儲存間接載入診斷模組與 Firebase。

### 網址

沒有路由套件。`main.tsx` 訂閱 `navigation.ts` 的網址，依路徑切換畫面。App 內連結與 `navigate` 更新瀏覽器歷史紀錄，保留 Firestore。返回按鈕在上一筆就是上層時回上一頁，其他情況取代目前這筆。瀏覽器上一頁、下一頁和滑回手勢都走 `popstate`。有未儲存的內容時，先回復原網址，確認放棄才繼續。

行程依 ID 和帳號重建。離開時解除監聽、取消查詢、停止下載、移除地圖並釋放照片網址。Firestore 已排隊的寫入照常送出。列表記住捲動位置，回來時等資料顯示後還原。

| 網址 | 畫面 |
|---|---|
| `/` | 行程列表；未登入時為登入畫面 |
| `/trips/<行程 ID>` | 行程主畫面 |
| `/trips/<行程 ID>/settings` | 行程設定、準備離線 |
| `/settings` | 帳號設定、這台裝置上的地圖 |
| `/join/<行程 ID>/<邀請碼>` | 加入行程 |
| `/map`、`/#map=…` | 只有底圖，MapLibre 更新位置時維持同一畫面 |

`firebase.json` 把 `__`、`tiles`、`basemap`、`assets` 以外的路徑都轉到 `index.html`。

### 換上新版

Service Worker 沿用 `autoUpdate`。新版接手後，`app-update.ts` 讀取 Workbox 預先快取的首頁版本。回到前景或恢復網路時也會檢查。等行程列表已顯示、沒有未儲存內容、操作或下載時，記錄這個分頁已載入的版本，再呼叫 `leavePage`。同一版本只自動重新載入一次。

選好匯入檔案後，確認面板與等待重試或刪除的期間都算操作中。匯入成功後若列出「已移到候選的地點」，等使用者離開行程列表才解除等待。

延遲載入的檔案失敗時，線上顯示重新載入按鈕，離線顯示該畫面的失敗提示，恢復網路後顯示重新載入按鈕。換上新版、Google 登入轉址、清除離線行程資料、同步診斷切換與舊網址轉址都先關閉 Firestore，最多等 3 秒。

## 3. 資料流

### 讀取

1. 畫面呼叫各區 `data.ts` 的 `watch…`。
2. `firebase/subscriptions.ts` 的 `watchQuery` 監聽 Firestore，先給本機快取，再給伺服器資料。
3. 監聽出錯會中止，由同一支程式依 2、5、15、30、60 秒重掛，並保留畫面上最後可用的資料。

照片例外：畫面只讀本機快取，另外向伺服器補新照片並核對張數（`photos/data.ts`、`photos/cache.ts`，SPEC §7.6）。

### 寫入

1. 畫面呼叫 `data.ts` 的寫入函式，只送有改的欄位。
2. 新增子文件時，同一批次更新行程的 `updatedAt`（`markTripChildCreated`）。
3. Firestore 先寫本機、再排隊送出。離線可做的操作見 SPEC §8.1。
4. `observeResult` 接住被拒的寫入，顯示哪一筆沒存到。

需要確認伺服器狀態的操作（封存、移除成員、離線地圖清單、匯入、刪除）使用交易或伺服器讀取，離線時不能做。

### 恢復連線

網路恢復或 App 回到前景時，`firebase/client.ts` 固定依序執行：暫停 Firestore 連線 → 確認 App Check 憑證 → 恢復連線（決策 AO）。

### 本機儲存

| 內容 | 位置 |
|---|---|
| 行程資料、照片、待送出的修改 | Firestore 的 IndexedDB，容量不限 |
| 登入身分 | Firebase Auth 的 IndexedDB |
| 離線地圖檔 | OPFS（瀏覽器的私有檔案區）優先，備援為 Cache Storage、IndexedDB；目錄在 IndexedDB `travel-map-offline-v1` |
| App 本體、字型、圖示、頭像 | Service Worker 預先快取，另有 `basemap-glyphs-v1` |
| 準備離線紀錄、編輯模式、字級、小卡、搜尋快取等 | `localStorage`，鍵值以 `travel-map` 開頭 |

登出只結束登入，不會清除上述行程快取與地圖檔。

### 離線地圖

1. App 依全部地點、連線、方案算出缺哪些範圍（`offline/map-plan.ts`）。
2. 擁有者按打包 → Worker 驗證身分 → 觸發私人 repo 的 GitHub Actions。
3. 打包結果部署到地圖網站，App 讀 `manifest.json`。
4. 擁有者把地圖加入行程的 `offlineRegions`；每台裝置各自整檔下載。
5. 有網路用 OpenFreeMap；離線，或線上圖磚連續失敗 3 次時，改用本機檔（`map/offline-basemap.ts`）。

流程規則見 SPEC §7.7、§9.1。

## 4. 外部服務

| 服務 | 用途 | 呼叫位置 | 規則 |
|---|---|---|---|
| OpenFreeMap | 線上底圖 | `map/style.ts` | §4 |
| Nominatim | 正式搜尋、反查、地圖取名 | 只經 Worker | §7.4、決策 O |
| Photon | 打字建議 | `places/search.ts` | §7.4、決策 CO |
| Wikidata、MyMemory | 補中文名稱 | `places/confirm-name.ts` | §7.4、決策 BS |
| Transitous | 步行與大眾運輸路線 | `legs/transitous.ts` | §7.5 |
| reCAPTCHA Enterprise | App Check 憑證 | `firebase/app-check.ts` | §6.1 |
| Google Maps | 只有外開連結與短網址轉址，不用任何 Google Maps API | `places/search.ts`、Worker | §7.4 |

### Worker `travel-map-shortlink`

| 路徑 | 方法 | 用途 |
|---|---|---|
| `/resolve` | GET | 展開 Google Maps 短網址 |
| `/nominatim/search`、`/nominatim/reverse` | GET | 搜尋代理：合計每 1.1 秒最多一次、快取 30 天、每個 UTC 日 1,000 次 |
| `/maps/jobs` | POST | 送出打包或刪除工作 |
| `/maps/job` | GET | 查最近的工作狀態 |

- 只接受 `worker/router.mjs` 列出的網域。`/maps/*` 另外驗證 Firebase 登入憑證，並限定可建立行程的 Google 帳號。
- 主控台設定：`NOMINATIM_ENABLED`、`NOMINATIM_BASE_URL`、secret `GITHUB_MAPS_TOKEN`。`wrangler.toml` 的 `keep_vars` 用來在部署時保留主控台變數。

## 5. 開發與測試

正式環境是 Windows 主機、Node.js 24、PowerShell。

```powershell
npm ci
.\scripts\prepare-basemap.ps1
firebase emulators:start --only auth,firestore --project demo-travel-map   # 另開終端機
npm run dev                                                                # http://localhost:5173
```

- 開發與本機預覽一律連模擬器，不會碰到正式資料。**但 Worker、搜尋與路線查詢是正式服務。**
- 埠號固定 5173：Worker 的允許網域與 API key 的來源限制都用這個位址。

| 指令 | 內容 | 本次結果（2026-12-26） |
|---|---|---|
| `npm test` | App 單元測試 | 215／215 |
| `npm run test:worker` | Worker 測試 | 41／41 |
| `npx tsc --noEmit` | 型別檢查 | 通過 |
| `npm run test:rules` | Rules 測試，需 Java 與 Firebase CLI | 未執行（環境抓不到模擬器）。最近紀錄 46／46，之後 Rules 沒變 |
| `npm run build` | 檢查底圖資產、型別、建置、防止測試頁混入 | 只執行其中的型別檢查與 Vite 建置，均通過 |

`scripts/pr*-checks.mjs`、`screenshots*.mjs` 與 `test/offline-storage.browser.mjs` 需要本機瀏覽器，不包含在 `npm test`，本次沒有執行。

## 6. 部署

每次部署都要先取得擁有者核准。目前正式版本編號記在 [STATUS](STATUS.md)「環境資訊」。

1. 工作目錄乾淨，測試全部通過。Rules 有改時必須跑 `npm run test:rules`。
2. `firebase use` 與 `firebase projects:list` 確認目標是 `travel-map-ba5ce`。
3. 記下目前的 Hosting 版本與 Rules 規則集編號，供退版使用。
4. `npm run build`，確認 `dist/` 沒有 `.pmtiles`。
5. 依序部署有變更的項目：**Worker → Rules → App 網站**。

```powershell
# Worker：在 worker/ 目錄，先確認帳號內的 Worker 名稱
npx wrangler@4.168.0 deploy

firebase deploy --only firestore:rules --project travel-map-ba5ce
firebase deploy --only hosting:travel-map-ba5ce --project travel-map-ba5ce
```

6. 讀回 Rules 內容與 Hosting 版本，核對首頁、入口程式與 `sw.js`。
7. 連網回到行程列表，等操作與下載結束，確認 App 自動重新載入新版。

- 索引設定有改時，另外部署 `firestore:indexes`。
- 地圖網站由私人 repo 部署，不從這裡部署（SPEC §9.1）。
- 未確認：Worker 的完整部署指令沒有紀錄，上面依 `wrangler.toml` 與版本紀錄寫成，首次使用前請先核對。

## 7. 退版

| 項目 | 做法 |
|---|---|
| App 網站 | Firebase Console 的 Hosting 版本紀錄 → Roll back。步驟見[使用手冊](manual.md)「退回上一版」 |
| Rules | 不會跟著 App 退。先判斷新 Rules 是否相容舊 App；要退時，從 Git 取舊的 `firestore.rules` 重新部署。未確認：沒有實際退版紀錄 |
| Worker | 不會跟著 App 退。上一版編號記在 STATUS 實作紀錄。未確認：沒有退版指令的紀錄 |
| 行程資料 | 退版不會還原資料。資料備份只有 JSON 匯出與照片 zip |

退 Rules 前先看[踩坑清單](pitfalls.md)第 12 項。
