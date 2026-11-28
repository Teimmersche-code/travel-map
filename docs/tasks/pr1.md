# 任務：PR 1 專案骨架、PWA 外殼、線上底圖與自訂樣式（docs/SPEC.md §10.1 PR 1）

開始前先讀 `AGENTS.md`、`docs/SPEC.md`（v1.7，特別是 §4、§4.1、§8、§11）、`docs/STATUS.md`、`docs/spike-report.md`。
本 PR 只做以下範圍。**不做** Firebase 登入、Firestore、Rules、行程資料、搜尋、路線、離線底圖切換與下載（分別屬於 PR 2–5）。

## 分支與交付
- 分支：`pr1-skeleton`（Claude 已建立並推上 GitHub）。`git fetch` 後切換到此分支工作，**不要從 main 另開分支**。
- 每完成一個階段就 commit、push，並在 `docs/STATUS.md`「實作紀錄」新增一則（只改這一節）。
- 全部完成後用 `gh pr create --base main` 開 PR，說明格式依 `AGENTS.md`。**不要合併。**
- 模型：Sol（高）。

## 階段 A：專案骨架（repo 根目錄）
1. 正式程式放在 repo 根目錄：`package.json`、`index.html`、`src/`、`public/`、`scripts/`、`vite.config.ts`、`tsconfig.json`。`spike/` 保持原樣，不併入正式程式，也不被根目錄的建置、型別檢查、測試包含。
2. 技術：Vite + React + TypeScript、MapLibre GL JS、`vite-plugin-pwa`（版本與 spike 相同大版本即可）。本 PR **不安裝** firebase、pmtiles 以外的地圖或 UI 套件；firebase 本 PR 也不需要。
3. 開發與 preview 固定 `http://localhost:5173`，`strictPort: true`（已列入 Browser API key 的 referrer 允許清單，不可改埠號）。
4. npm scripts 至少有：`dev`、`build`（含型別檢查與下方的樣式檢查）、`test`、`preview`、`screenshots`。
5. `README.md`（根目錄）改寫為正式專案說明：用途一段、開發指令、部署指令、**已驗證的 iOS 版本**（iPhone 12 Pro、iOS 27.0.1；最低支援版本暫定為此版本，PR 5 離線驗收後再確認）、attribution 說明、指向 SPEC／STATUS。

## 階段 B：地圖與 §4.1 自訂樣式
1. 以 `spike/src/positron.json`（OpenFreeMap Positron）為基礎，複製到正式程式後修改。來源 `openmaptiles` 指向 `https://tiles.openfreemap.org/planet`。
2. 樣式由兩部分組成：
   - `src/map/style-config.ts`：**單一設定檔**，集中所有圖層群組的顏色、字級、字距、顯示縮放級別、POI `rank` 門檻（§4.1 要求）。
   - `src/map/style.ts`：`buildStyle(source)` 由基礎樣式與設定檔產生 MapLibre style。`source` 參數要能換成其他 vector source（PR 5 會改成本機 pmtiles），所以所有圖層只能引用 `openmaptiles` 這一個來源。
3. 依 §4.1 調整：
   - **街道與名稱（優先 1）**：主要道路名稱在中縮放級（約 z13 起）顯示，一般街道名稱放大後（約 z15 起）顯示；名稱清楚可讀。
   - **城市區塊名稱（優先 1）**：行政區、街區、老城區（`place` 的 suburb、quarter、neighbourhood 等）中縮放級顯示，淡色、大寫、字距拉開，與街道名稱明顯區隔。
   - **自然景觀（優先 1）**：水體、大型公園綠地淡色面填色；河流名稱沿河道顯示；湖泊、山丘名稱顯示（Positron 沒有的圖層自行新增，例如 `mountain_peak`）。
   - **大型地標（優先 2）**：Positron 沒有 POI 圖層，自行從 `poi` 新增一個標籤圖層：只顯示主教堂、宮殿／城堡、主要車站、主要廣場、大型博物館等類別，並以 `rank` 門檻篩選；淡色小字、**無圖示**。門檻放在設定檔。
   - **建築物（優先 2）**：高縮放級極淡色輪廓。
   - **鐵路與車站名稱（優先 3）**：淡色細線；車站名稱中縮放級顯示。
   - **商店、餐廳、飯店與一般 POI 圖示與名稱：全部不顯示。**
   - 標籤文字沿用 Positron 的 `name:latin` 規則（奧地利、德國即當地德文名稱）。不要改成中文或英文。
4. 字型與圖示自行打包（§4）：把 `spike/scripts/prepare-basemap.ps1` 移植到 `scripts/`，輸出到 `public/basemap/`（不進 Git，已在 `.gitignore` 的規則中則沿用；沒有就補上 `/public/basemap/`）。`build` 前檢查樣式用到的每個字型、sprite 都存在（可改寫 `spike/scripts/check-basemap.mjs`）。新增的地標圖層不使用 sprite 圖示。
5. 地圖畫面：全螢幕地圖，預設視角薩爾斯堡老城區。啟用 MapLibre 的 URL hash（例：`#map=15/47.7995/13.0440`），讓擁有者在 iPhone 上可直接開指定視角。顯示 attribution：OpenFreeMap、© OpenMapTiles、© OpenStreetMap contributors，各附連結（§11）。不加其他 UI。
6. **線上圖磚不做預先下載或快取**（§4.1）：Service Worker 不可攔截或快取 `tiles.openfreemap.org` 的請求。

## 階段 C：PWA 外殼
1. manifest：`name` 與 `short_name` 用「旅遊地圖」、`lang: zh-Hant`、`display: standalone`、`start_url: /`、`id: /`，192／512 圖示，加上 `apple-touch-icon` 與 iOS 需要的 meta。圖示可沿用 spike 的或重新產生簡單圖示。
2. Service Worker 預先快取 App 本體。`cleanupOutdatedCaches: true`，讓 iPhone 上 PR 0 spike 留下的快取被清掉。`navigateFallbackDenylist` 保留 `/__/`（Firebase Auth 之後要用）。
3. **字型預先快取要精簡**：spike 把 768 個字型檔（約 104.6 MB）全部預先快取，會很快耗盡 Hosting 每日傳輸額度。改為只預先快取樣式實際用到的字型中，拉丁文字需要的 Unicode 區段（至少 `0-255`、`256-511`、`8192-8447`），其餘字型檔改為執行時快取（CacheFirst，有數量上限）。在 PR 說明中列出：預先快取的檔案數與總大小，以及首次安裝的實際傳輸量估計。若你認為還需要其他區段，說明理由。
4. 套件版本更新策略維持 `autoUpdate`。

## 階段 D：檢查、截圖與部署
1. `npm test`：至少檢查（可用 Node 內建 test runner）：
   - 所有圖層只引用 `openmaptiles` 來源。
   - 樣式中不含商店／餐廳／飯店類 POI 圖層；地標圖層有 `rank` 篩選且無 `icon-image`。
   - 樣式中的外部網址只有 `tiles.openfreemap.org`（字型、sprite 都指向本站）。
   - 樣式的顏色、字級、縮放級別都來自 `style-config.ts`（至少抽查主要群組）。
2. `npm run screenshots`：用主機上已安裝的 Chrome 搭配 `playwright-core`（不要下載瀏覽器；需要安裝其他工具時先停下來說明），對本機 preview 擷取 iPhone 尺寸（390×844、devicePixelRatio 3）截圖，存到 `docs/screenshots/pr1/` 並 commit：
   - 薩爾斯堡老城區，中心 `47.7995, 13.0440`：z13、z15、z17
   - 維也納市中心，中心 `48.2085, 16.3730`：z13、z15、z17
   - 檔名例：`salzburg-z15.png`。等地圖 idle（圖磚、字型載入完成）再截圖。這只是少量畫面讀取，不可批次截大量範圍。
3. 部署（**部署前先停下來等擁有者核准**）：
   - 根目錄建立 `firebase.json`（只有 `hosting`，**不要有 `firestore` 區塊**；本 PR 不動 Rules）與 `.firebaserc`（預設 `travel-map-ba5ce`）。`sw.js`、`index.html` 設 `Cache-Control: no-cache`；SPA 路徑導回 `index.html`。
   - 部署前執行 `firebase use` 與 `firebase projects:list`，確認目標是 `travel-map-ba5ce`（帳號下還有 `lineage-mvp`）。
   - 只執行 `firebase deploy --only hosting --project travel-map-ba5ce`。
   - 這次部署會取代 PR 0 spike 頁面，Hosting 上的 `/tiles/*.pmtiles` 也會一併移除，這是預期結果（PR 5 再上傳）。部署前在回報中寫明這一點。
   - 部署後確認正式站 `https://travel-map-ba5ce.web.app` 可開啟，回報 Service Worker 預先快取筆數與總大小。
4. 部署後把 `docs/screenshots/pr1/` 的截圖連結列在 PR 說明，請擁有者確認樣式。擁有者要求修改樣式時，只改 `style-config.ts`（必要時 `style.ts`），重新截圖、commit、部署（部署仍需核准）。

## 需要擁有者在 iPhone 實機確認的項目（寫在 PR 說明，逐步列出）
1. 刪除舊的「地圖驗證」主畫面 App（PR 0 已結束，可以刪）。
2. Safari 開 `https://travel-map-ba5ce.web.app` → 分享 → 加入主畫面（開啟「打開為網頁 App」）→ 從主畫面開啟，確認是全螢幕 App、名稱為「旅遊地圖」。
3. 在 App 內看薩爾斯堡與維也納市中心（可用 `#map=` 網址），確認街道名稱、街區名稱、河流與地標可讀，沒有商店餐廳圖示，attribution 可見。
4. 記錄首次開啟大約幾秒（§11 目標 < 3 秒，主觀感受即可）與 iOS 版本。

## 驗收自評（PR 說明中逐條 ✅ / ❌ / 未測）
- 手機可開啟並加入主畫面（iPhone 項目由擁有者測，未測就標未測）
- 薩爾斯堡、維也納市中心截圖已提供
- §4.1 各優先項目逐項說明做法與對應截圖
- 樣式參數集中於單一設定檔
- 線上圖磚未被 Service Worker 快取
- 字型、sprite 自行打包；預先快取大小已列出
- attribution 顯示
- 公開 repo 無密鑰、無真實行程資料

## 執行方式
1. `git fetch`，切換到 `pr1-skeleton`，`git pull`。
2. 依階段 A → B → C → D 連續進行。只在需要擁有者操作時停下來（核准安裝、核准部署、iPhone 實測、樣式意見）。
3. 每個階段結束就 commit、push，並寫一則「實作紀錄」。
4. 規格不清或無法照做時，寫在 PR 說明「疑問」欄並回報，不要自行改設計。
5. 對話被摘要或不確定規則時，先重讀 `AGENTS.md` 與 `docs/tasks/pr1.md`。
