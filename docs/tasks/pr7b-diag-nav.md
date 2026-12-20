# 診斷：iPad 主畫面 App 換頁後本機資料庫無回應（🔧 50 續）

## 背景
12/21 凌晨擁有者在 iPad Pro 11 吋（M5）、iPadOS 27.2.1 的正式站主畫面 App 重現 🔧 50：**重開機後第一次打開 App 正常；任何一次整頁跳轉（點頭像進帳號設定、「我有邀請碼」→「確認邀請」）之後，新頁面的 Firestore 停在 `SimpleDb Opening database: firestore/[DEFAULT]/travel-map-ba5ce/main`，再也沒有回應**，要重開機才恢復（STATUS 🔧 50）。App 的每一次換頁都是整頁重新載入（`<a href>`、`location.assign`）。

修法有兩條路：甲「換頁前先 `terminate(db)` 關閉資料庫再跳轉」（小修）、乙「改成 App 內換畫面、只載入一次」（大修）。本任務做一個**獨立的換頁診斷頁**，部署到 Firebase Hosting **預覽頻道**，比較「直接跳頁」與「先關資料庫再跳頁」在 iPad 主畫面 App 會不會卡，用來決定走哪條路。**這是臨時診斷，不是正式功能**：不改 `src/` 任何檔案、不動正式站、Rules、Worker。

在 `pr7b-layout` 分支進行。開始前讀 `AGENTS.md`，`git pull` 後讀 STATUS 🔧 50、`src/firebase/client.ts` 與既有的 `diagnostics/idb/`（沿用其建置與部署做法）。STATUS 只寫「實作紀錄」。

## 檔案範圍
- 新增的檔案只放在 `diagnostics/nav/`（例：`index.html`、`diag.ts`、`sw.js`、`manifest.webmanifest`、`vite.config.ts`、`firebase.json`、圖示）。可共用 `diagnostics/idb/diag.css`（以 import 引用，不要改它）。
- 建置輸出 `dist-diag-nav/` 加入 `.gitignore`，不 commit。
- Firebase SDK 使用 repo 現有的 `firebase`（12.19.0），不新增套件。

## 頁面
介面文字繁體中文；字級 17 px 以上、系統字型；支援安全區；`viewport` 不可縮放。

### 每次載入頁面自動執行：開啟資料庫
頁面一載入就自動執行，不需要按鈕：
1. `initializeApp({ apiKey: 'diag', appId: 'diag', projectId: 'demo-nav-diag' })`
2. `initializeFirestore(app, { localCache: persistentLocalCache({ cacheSizeBytes: CACHE_SIZE_UNLIMITED, tabManager: persistentMultipleTabManager() }) })`（**與正式 App 相同的開法**，app 名稱固定，讓每次載入開的是同一個本機資料庫）
3. `await disableNetwork(db)`（不連任何伺服器）
4. `setDoc(doc(db, 'diag', 'probe'), { at: Date.now() })` **不等待**，接著 `await getDocFromCache(同一份文件)`，確認讀得到剛寫的值。

步驟 3 開始前呼叫 `setLogLevel('debug')` 並攔截 `console.*`，保留本次載入的 Firestore 紀錄（距頁面載入的毫秒數＋內容），畫面用 `<details>`（預設收合）顯示。

3、4 各自計時，最多等 **10 秒**；逾時不取消，之後若完成或失敗，在原結果後補「（第 N 秒才完成）」或「（第 N 秒失敗：…）」。結果格式：`✅ 完成（N ms）`／`⏱ 10 秒內無回應`／`❌ 錯誤名稱：訊息`。

### 跨頁紀錄
每次載入把一筆紀錄存進 `localStorage`（鍵 `diag-nav-history`，最多保留 30 筆，寫入失敗時只在畫面顯示），內容：
- 第幾次載入（遞增編號）、當地時間到秒
- 怎麼來的：網址參數 `via`——`direct`（直接跳頁）、`close`（先關資料庫再跳頁）、沒有參數記為「直接打開」
- 上一頁「先關資料庫」的結果（見下方按鈕，由上一頁先寫進 `localStorage`）
- 是否有 service worker 控制此頁
- 步驟 3、4 的結果（逾時後才完成的，回頭更新同一筆）

畫面上方用表格顯示全部紀錄，最新在最上面。

### 按鈕
- 「直接跳頁」：`location.assign('/?via=direct&t=' + Date.now())`。
- 「先關資料庫再跳頁」：`await terminate(db)`（計時，最多等 10 秒），把結果（`✅ N ms`／`⏱ 逾時`／`❌ 錯誤`）寫進 `localStorage`，然後 `location.assign('/?via=close&t=' + Date.now())`。逾時也照樣跳頁。
- 「安裝 service worker」／「移除 service worker」（依目前狀態顯示其中一個）：
  - 安裝：`navigator.serviceWorker.register('/sw.js')`，等 `ready` 後提示「已安裝，請按『直接跳頁』讓下一頁由 service worker 提供」。
  - 移除：取消註冊所有 registration 並刪除全部 Cache Storage，然後提示完成。
- 「複製結果」：環境資訊（userAgent、standalone、display-mode、onLine、SDK_VERSION）＋跨頁紀錄表＋本次載入的 Firestore 紀錄，複製成純文字；`clipboard.writeText` 失敗時改顯示已全選的文字框。
- 「清除紀錄」：刪除 `diag-nav-history`（不動資料庫）。

按鈕在步驟 3、4 有結果（或逾時）之前也要可以按。

### `sw.js`（模擬正式 App 由 service worker 提供頁面）
- `install`：`skipWaiting()`；`activate`：`clients.claim()`。
- `fetch`：同源 GET 才處理。導覽請求（`request.mode === 'navigate'`）一律回應快取中的 `/index.html`，快取沒有時從網路取得並放進快取；其他同源 GET 先查快取，沒有再從網路取得並放進快取。快取名稱 `diag-nav-v1`。
- 不使用 Workbox、VitePWA。`sw.js` 原樣複製到輸出根目錄（放 `diagnostics/nav/public/`）。

## 主畫面 App 設定
- 自己的 `manifest.webmanifest`：`id: '/'`、`name`／`short_name`：「換頁診斷」、`start_url: '/'`、`display: 'standalone'`、圖示沿用 repo 的 `icon-192.png`／`icon-512.png`。
- `index.html` 加 `apple-mobile-web-app-capable`、`apple-mobile-web-app-title`（「換頁診斷」）與 `apple-touch-icon`。
- 頁面不會自動註冊 service worker，只有按「安裝 service worker」才註冊。

## 部署到預覽頻道
- 用 `diagnostics/nav/vite.config.ts` 只建置診斷頁，輸出到 `dist-diag-nav/`，根目錄的 `index.html` 就是診斷頁。**不包含** `public/` 下的正式資源。
- `diagnostics/nav/firebase.json`：`hosting.site` 為 `travel-map-ba5ce`，`public` 指向 `dist-diag-nav`；`sw.js` 加 `Cache-Control: no-cache` header，其他不加 headers、rewrites。從該資料夾執行：
  `firebase hosting:channel:deploy diag-nav --expires 7d --project travel-map-ba5ce`
- **禁止**執行 `firebase deploy` 或任何部署到 live 頻道的指令。部署後執行 `firebase hosting:channel:list --project travel-map-ba5ce`，確認 live 頻道版本未變（目前為 `16e507aa7d4e73bc`），`diag-idb` 頻道仍在。

## 自我檢查
- 電腦 Chrome 開預覽網址：自動開啟資料庫 3、4 ✅；按「直接跳頁」兩次、「先關資料庫再跳頁」兩次，紀錄表共 5 筆、每筆 3、4 都 ✅、「先關」那兩筆的上一頁關閉結果為 ✅。
- 按「安裝 service worker」後再「直接跳頁」：新的一筆顯示 service worker 控制此頁「是」，3、4 ✅；DevTools 確認導覽由 service worker 回應。再按「移除 service worker」後重新整理，控制此頁為「否」、Cache Storage 為空。
- 確認輸出的 `index.html` 沒有 `registerSW.js` 或其他自動註冊。
- `git diff --stat` 確認 `src/`、`public/`、`diagnostics/idb/`、根目錄的 `vite.config.ts`、`firebase.json` 都沒有變更。
- 截一張 Chrome 跑完（含 5 筆以上紀錄）的畫面到 `docs/screenshots/diag-nav/chrome.png`（390 × 844，`deviceScaleFactor: 3`）。

## 完成後
commit 並 push 到 `pr7b-layout`；STATUS「實作紀錄」新增一項（預覽網址與到期時間、建置與部署做法、live 頻道核對結果、Chrome 自我檢查結果）。回覆：**預覽網址**、到期時間、commit 編號，以及 Chrome 自我檢查後「複製結果」的全文。
