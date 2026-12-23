# 診斷：正式 App 啟動流程紀錄（🔧 50）

## 背景
iPad（iPadOS 27.2.1）上的 **Safari 分頁與主畫面 App** 都接不上 Firestore：行程列表停在「正在讀取行程…」，同步診斷只出現「App 啟動」「App Check 已取得憑證」。同一台 iPad 的 Edge 分頁、iPhone（同為 27.2.1）都正常，兩台 Safari 設定沒有差異。獨立診斷頁（`diagnostics/idb/`，iPad 主畫面 App 模式）的 IndexedDB、Firestore 記憶體快取、多分頁與單一分頁持久化都在 22 ms 內完成——**本機資料庫本身沒問題**，卡住的是正式 App 額外加上的部分（登入、App Check、service worker、伺服器連線其中之一）。

本任務在現有「同步診斷」裡補記錄，找出 iPad 上正式 App 卡在哪一步。**只在診斷開啟時有作用**；關閉時不可有任何紀錄、監聽、儲存寫入或畫面元素（維持 12/04 決策：不能干擾日常使用）。不改任何功能行為、不改 Rules、Worker。

在 `pr7b-layout` 分支進行。開始前讀 `AGENTS.md`，`git pull` 後讀 STATUS 🔧 50、🔧 51，以及 `src/firebase/client.ts`、`reconnect.ts`、`diagnostics.ts`、`DiagnosticsPanel.tsx`。STATUS 只寫「實作紀錄」。

## 要做的事

### 1. 連線流程每一步
`client.ts` 的重連流程，每一步的開始與結束各記一筆連線紀錄（`recordEvent`）：
- 「暫停連線：開始」「暫停連線：完成」（`disableNetwork`）
- 「確認憑證：開始」（完成時沿用現有「App Check 已確認憑證有效」）
- 「恢復連線：開始」「恢復連線：完成」（`enableNetwork`）
- 流程因「已離線」或「被新的重連取代」而中途結束時，記「重連中止：離線」或「重連中止：已被新的重連取代」。`reconnect.ts` 可加一個選用的回呼，維持它不依賴 Firebase；`test/reconnect.test.mjs` 補對應測試。
- 記住「最後一步」的名稱，供第 3 點使用。

### 2. 登入狀態
- `onIdTokenChanged` 第一次觸發時記「登入狀態已讀出：帳號／訪客／未登入」（只記這三種，**不記 uid、email、名稱**），之後的變化也照同樣格式記錄。
- `auth.authStateReady()` 完成時記「登入初始化完成」。

### 3. 啟動看門狗
App 啟動 10 秒後，若仍未收到伺服器快照（`receivedServerSnapshot` 未被呼叫），記「啟動 10 秒仍未收到伺服器快照（最後一步：〈名稱〉）」。30 秒時再檢查一次，記同樣格式。

### 4. Firestore 詳細紀錄
- 診斷開啟時，在建立 Firestore **之前**開啟 Firebase 的除錯紀錄並攔截內容（建議用 `firebase/app` 的 `onLog(callback, { level: 'debug' })`；若攔不到 Firestore 的內容，改攔截 `console`，於實作紀錄說明）。
- 每行記「距 App 啟動的毫秒數＋內容」，存在**記憶體**，不寫入 `localStorage`、IndexedDB。保留**最早 200 行＋最新 100 行**（中間以一行「…略去 N 行…」表示）。
- 每行最長 400 字元。把看起來像 JWT 的字串（`eyJ` 開頭、以兩個「.」分成三段）換成 `[token]`。

### 5. 診斷視窗「複製診斷內容」
- `DiagnosticsPanel` 最上方加「複製診斷內容」按鈕，複製成純文字：裝置資訊（`navigator.userAgent`、`navigator.standalone`、`display-mode: standalone`、`navigator.onLine`、是否有 service worker 控制此頁）、App Check 紀錄、Firestore 錯誤、連線紀錄（舊到新）、Firestore 詳細紀錄。
- 複製失敗時改顯示一個已全選的文字框，讓擁有者手動複製（同診斷頁做法）。
- 視窗中另加一行小字「Firestore 詳細紀錄 N 行（只包含在複製內容中）」，不在畫面上列出內容。

## 測試
- 單元測試：診斷關閉時，不註冊除錯紀錄攔截、不保存任何紀錄、不寫入儲存；開啟時保留規則正確（200＋100、每行 400 字、JWT 遮蔽）。
- 重跑 App 全部測試、Worker 測試、`tsc`、`vite build`。Rules 沒變，不必重跑 Rules 測試（實作紀錄註明）。
- 電腦 Chrome（本機開發伺服器＋Emulator）以 `?diag=1` 開啟：診斷視窗出現新的連線紀錄、按「複製診斷內容」得到完整文字；`?diag=0` 後確認無任何紀錄。

## 完成後
commit 並 push 到 `pr7b-layout`；STATUS「實作紀錄」新增一項。**停下，不要部署**。回覆 commit 編號，以及 Chrome 開啟診斷後「複製診斷內容」的全文（Emulator 環境即可）。Claude 審查通過、擁有者核准後，另行給部署指令（只部署 Hosting）。
