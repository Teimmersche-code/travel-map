# 診斷：iPad 主畫面 App 本機資料庫無回應（🔧 50）

## 背景
iPad Pro 11 吋（M5）、iPadOS 27.2.1 的主畫面 App 接不上 Firestore：同步診斷只出現「App 啟動」「App Check 已取得憑證」，之後全無。`src/firebase/client.ts` 的 `reconnect()` 卡在第一步 `disableNetwork(db)`——它要等 Firestore 本機持久化（IndexedDB）啟動完成，推測就是這一步沒有回應。同一台 iPad 的瀏覽器分頁、同版本（27.2.1）的 iPhone 主畫面 App 都正常（STATUS 🔧 50）。

本任務做一個**獨立的診斷頁**，部署到 Firebase Hosting **預覽頻道**，讓擁有者加入 iPad 主畫面後執行，逐步找出哪一層沒有回應。**這是臨時診斷，不是正式功能**：不改 `src/` 任何檔案、不動正式站、Rules、Worker。

在 `pr7b-layout` 分支進行。開始前讀 `AGENTS.md`，`git pull` 後讀 STATUS 🔧 50、🔧 51 與 `src/firebase/client.ts`。STATUS 只寫「實作紀錄」。

## 檔案範圍
- 新增的檔案只放在 `diagnostics/idb/`（例：`index.html`、`diag.ts`、`manifest.webmanifest`、`vite.config.ts`、`firebase.json`，以及圖示）。
- 建置輸出 `dist-diag/` 加入 `.gitignore`，不 commit。
- Firebase SDK 使用 repo 現有的 `firebase`（12.19.0），不新增套件。

## 頁面
介面文字繁體中文；字級 17 px 以上、系統字型；支援安全區（`env(safe-area-inset-*)`）；`viewport` 不可縮放。

### 頁首：環境資訊
逐行顯示：測試時間（當地時間到秒）、`navigator.userAgent`、`navigator.standalone`、`matchMedia('(display-mode: standalone)').matches`、`navigator.onLine`、`navigator.storage.persisted()`、`navigator.storage.estimate()`（已用／配額，MB）、目前是否有 service worker 控制此頁（應為「否」）、Firebase `SDK_VERSION`、`localStorage` 中 `firestore_` 開頭的鍵數。

### 按鈕
- 「開始測試」：依序執行下方測試，執行中變灰。每次載入頁面只能跑一次；跑完後按鈕改為「重新整理再測一次」（`location.reload()`）。
- 「複製結果」：把環境資訊、每一步結果與全部 Firestore 紀錄複製成純文字（`navigator.clipboard.writeText`；失敗時改為顯示一個已全選的文字框，讓擁有者手動複製）。

### 每一步的結果格式
每一步一行：步驟名稱＋結果——`✅ 完成（N ms）`／`⏱ 10 秒內無回應`／`❌ 錯誤名稱：訊息`。
- 每一步最多等 **10 秒**；逾時不取消，直接進行下一步。逾時的步驟若之後才完成或失敗，在原行後補「（第 N 秒才完成）」或「（第 N 秒失敗：…）」。
- 有 `onblocked`、`onversionchange` 等事件時，在該步驟下方加一行記錄。

### 測試項目（依序）
**① 基本 IndexedDB**（不經 Firebase）——每個小步驟各自一行、各自計時：
1. `indexedDB.deleteDatabase('diag-raw')`（清掉上次殘留）
2. `indexedDB.open('diag-raw', 1)`，`onupgradeneeded` 建立物件存放區 `kv`
3. `readwrite` 交易寫入一筆，等 `oncomplete`
4. `readonly` 交易讀回，確認值相同
5. `close()` 後 `deleteDatabase('diag-raw')`

**② 列出資料庫（開始時）**：`indexedDB.databases()` 的名稱與版本；不支援時寫「不支援」。

**③ Firestore 不存離線資料**：`initializeApp(設定, 'diag-memory')`，`initializeFirestore(app, { localCache: memoryLocalCache() })`，然後 `await disableNetwork(db)`。

**④a Firestore 存離線資料（與 App 相同的開法）**：`initializeApp(設定, 'diag-multi')`，`initializeFirestore(app, { localCache: persistentLocalCache({ cacheSizeBytes: CACHE_SIZE_UNLIMITED, tabManager: persistentMultipleTabManager() }) })`，然後：
1. `await disableNetwork(db)`
2. 本機寫入：`setDoc(doc(db, 'diag', 'probe'), { at: Date.now() })` **不等待**（離線時它要等伺服器確認才會完成），接著 `await getDocFromCache(同一份文件)`，確認讀得到剛寫的值。

**④b Firestore 存離線資料（單一分頁模式）**：同 ④a，但 app 名稱 `diag-single`、`tabManager: persistentSingleTabManager(undefined)`。

**⑤ 列出資料庫（結束時）**：同 ②。

設定：`{ apiKey: 'diag', appId: 'diag', projectId: 'demo-idb-diag' }`。每個 Firestore 測試用不同的 app 名稱，讓本機資料庫彼此獨立。整個診斷**不連任何 Firebase 伺服器**（每個 Firestore 測試的第一個動作就是 `disableNetwork`），也不使用 App Check、Auth。

### Firestore 詳細紀錄
③ 開始前呼叫 `setLogLevel('debug')`，攔截 `console.debug/log/info/warn/error`，每行記錄「距開始測試的毫秒數＋目前步驟＋內容」。畫面上每個 Firestore 測試下方用 `<details>`（預設收合）顯示該步驟的紀錄；「複製結果」包含全部紀錄。

## 主畫面 App 設定
- 自己的 `manifest.webmanifest`：`id: '/'`、`name`／`short_name`：「IDB 診斷」、`start_url: '/'`、`display: 'standalone'`、圖示可沿用 repo 的 `icon-192.png`／`icon-512.png`。
- `index.html` 加 `apple-mobile-web-app-capable`、`apple-mobile-web-app-title`（「IDB 診斷」）與 `apple-touch-icon`。
- **不註冊 service worker**、不使用 VitePWA。

## 部署到預覽頻道
- 用 `diagnostics/idb/vite.config.ts` 只建置診斷頁，輸出到 `dist-diag/`，入口檔在輸出中為 `index.html`（預覽網址根目錄直接開啟診斷頁）。**不包含** `public/` 下的正式資源（tiles、basemap、avatars 等），只放診斷頁需要的圖示與 manifest。
- 在 `diagnostics/idb/firebase.json` 放診斷專用設定（`hosting.site` 為 `travel-map-ba5ce`，`public` 指向 `dist-diag`，不加 headers、rewrites）。從該資料夾執行：
  `firebase hosting:channel:deploy diag-idb --expires 7d --project travel-map-ba5ce`
- **禁止**執行 `firebase deploy` 或任何部署到 live 頻道的指令。部署後執行 `firebase hosting:channel:list --project travel-map-ba5ce`，確認 live 頻道版本未變（目前為 `aabb8f246052373b`）。

## 自我檢查
- 在電腦 Chrome 開啟預覽網址，按「開始測試」：①–⑤ 應全部 ✅，主控台無未處理錯誤；按「重新整理再測一次」後再跑一次，也全部 ✅（④a、④b 這次是開啟已存在的資料庫）。
- 確認輸出的 `index.html` 只有診斷頁自己的 manifest 連結，沒有 `registerSW.js` 或其他 service worker 註冊。
- `git diff --stat` 確認 `src/`、`public/`、根目錄的 `vite.config.ts`、`firebase.json` 都沒有變更。
- 截一張 Chrome 跑完的畫面到 `docs/screenshots/diag-idb/chrome.png`（390 × 844，`deviceScaleFactor: 3`）。

## 完成後
commit 並 push 到 `pr7b-layout`；STATUS「實作紀錄」新增一項（預覽網址與到期時間、建置與部署做法、live 頻道核對結果、Chrome 兩次執行結果）。回覆：**預覽網址**、到期時間、commit 編號，以及 Chrome 第二次執行「複製結果」的全文。
