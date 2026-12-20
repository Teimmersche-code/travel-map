# 修正：換頁前先關閉本機資料庫（🔧 50，SPEC v7.6 決策 CK）

## 背景
iPad Pro（iPadOS 27.2.1）的主畫面 App 與 Safari 分頁，在任何一次整頁跳轉後，新頁面開啟 Firestore 本機資料庫都無回應，要重開機才恢復。換頁診斷頁（`diagnostics/nav/`，`789e315`）在 iPad 主畫面證實：「先 `terminate(db)` 再跳頁」3 次都正常，「直接跳頁」1 次就卡住（STATUS 🔧 50）。本 App 的換頁全部是整頁重新載入，所以要讓**每一次離開頁面都先關閉 Firestore**，另外加上無回應時的提示。

在 `pr7b-layout` 分支進行。開始前讀 `AGENTS.md`，`git pull` 後讀 SPEC v7.6 §8「注意事項」最後兩項與決策 CK、STATUS 🔧 50，以及 `src/firebase/client.ts`、`src/firebase/clear-cache.ts`、`src/firebase/account.ts`、`src/firebase/diagnostics.ts`。STATUS 只寫「實作紀錄」。

**範圍限制**：不改畫面設計、不改 Rules、Worker、`firestore.rules`、`diagnostics/`；不處理 🔧 51（加入行程送出後無提示，留給修正 4）。

## 1. 統一的離開頁面入口
新增 `src/navigation.ts`（名稱可調整，但全 App 只能有這一個入口）：
- `leavePage(url: string, options?: { replace?: boolean })`：
  1. 設定「正在離開」旗標（見第 4 點）。
  2. `await terminate(db)`，最多等 **3 秒**；逾時或失敗都照樣繼續。
  3. `location.assign(url)`，`replace` 時用 `location.replace(url)`。
  - 重複呼叫（例如連點）時只執行一次跳轉。
- `prepareToLeave()`：只做第 1、2 步、不跳轉，給 Google 登入的跳轉方式使用（見第 3 點）。

## 2. 所有換頁都走這個入口
- **App 內連結**：在 `document` 加一個 click 處理（只註冊一次）。同源、`<a href>`、左鍵、沒有 Alt／Ctrl／Meta／Shift、沒有 `target`（或 `target="_self"`）、沒有 `download`、`event.defaultPrevented` 為 false 時，`preventDefault()` 後呼叫 `leavePage(href)`。只差 hash 的連結不處理。外部網站與 `target="_blank"` 連結不處理。
- **程式中的跳轉**：以下全部改用 `leavePage`：
  - `src/main.tsx` 改到正式網域的 `location.replace`（`replace: true`）
  - `src/firebase/clear-cache.ts` 清除後的 `location.replace('/settings')`（它已 `terminate`；`leavePage` 再呼叫一次不應出錯，請確認）
  - `src/trips/TripList.tsx` 建立行程後的 `location.assign`
  - `src/trips/TripWorkspace.tsx` 未儲存表單確認後的 `window.location.assign(link.href)`（`guardExit` 的行為不變，只換掉跳轉那一步；並確認第 2 點的 document 處理不會在 `guardExit` 詢問前就先跳走）
  - `src/trips/TripScreen.tsx` 刪除行程後的 `location.replace('/')`
  - `src/Account.tsx` 同步診斷開關的 `location.assign`
  - `src/trips/Join.tsx`「確認邀請」的 `location.assign`
  - 其他任何 `location.assign`、`location.replace`、`location.href =`、`window.location =`、`location.reload()`（上面沒列到的也算）
- **自動測試**：新增一個測試，掃描 `src/` 所有 `.ts`／`.tsx`（測試檔除外），除了 `src/navigation.ts` 之外只要出現上面幾種寫法就失敗，訊息寫明「換頁請用 leavePage（SPEC 決策 CK）」。

## 3. Google 登入的跳轉方式
`src/firebase/account.ts` 的 `signInWithRedirect`、`linkWithRedirect` 之前先 `await prepareToLeave()`。
- 跳轉若失敗（呼叫丟出錯誤、頁面沒有離開），此時資料庫已關閉、本頁無法再用：把錯誤訊息存進 `sessionStorage`，用 `leavePage(目前網址, { replace: true })` 重新載入，載入後在原本顯示登入錯誤的位置顯示這則訊息，顯示後刪除（做法可參考 `cache-clear-result.ts`）。
- 跳回 App 後 `getRedirectResult` 的流程不變。
- 彈出視窗方式（`signInWithPopup`、`linkWithPopup`）不受影響。

## 4. 關閉到離開之間不顯示錯誤
「正在離開」旗標設定後，Firestore 監聽與操作因資料庫已關閉而出的錯誤（例如 `failed-precondition`、「The client has already been terminated」），不顯示在畫面上、也不寫進同步診斷的「最近的 Firestore 錯誤」（診斷的連線紀錄可記一行「離開頁面：關閉資料庫（N ms／逾時）」）。

## 5. 本機資料庫無回應提示
- 判斷：App 啟動後，第一個需要本機資料庫的 Firestore 操作（目前是 `client.ts` `reconnect()` 的第一步 `disableNetwork(db)`）超過 **10 秒**仍未完成。離線時同樣適用（離線不影響開啟本機資料庫）。
- 顯示：頁面頂端，以 App 既有的警示行樣式（`WarningLine` 或同等元件）顯示「本機資料庫沒有回應，請關閉 App 並將裝置重新開機後再打開。」。行程列表、行程主畫面、行程設定、帳號設定、加入行程等**所有頁面**都要出現，不可遮住按鈕。
- 之後該操作完成就自動消失。不改用其他儲存方式。
- 同步診斷不受影響（原有的 10／30 秒看門狗紀錄照舊）。

## 6. 測試
- 單元測試：`leavePage` 先等 `terminate` 完成才跳轉；`terminate` 超過 3 秒或失敗時仍會跳轉；連續呼叫只跳轉一次；`replace` 選項；第 2 點的掃描測試；第 5 點的 10 秒判斷與完成後消失（可用假計時器）。
- 跑全部既有測試：App、Worker、`tsc`、`vite build`（Rules 未動，不需重跑）。
- 電腦 Chrome（正式建置的 preview 或 emulator 皆可）手動確認並截圖：
  - 行程列表 → 行程 → 返回、點頭像進帳號設定 → 返回：每次換頁同步診斷都有「離開頁面：關閉資料庫」一行，下一頁正常讀出資料、畫面無錯誤閃現。
  - 編輯中有未儲存表單時點返回：仍先跳出原本的確認詢問，選「繼續編輯」不離開。
  - DevTools 離線 → 修改一筆資料 → 換頁 → 恢復連線：修改有同步上去（未同步變更數歸零）。
  - 用 DevTools 讓 IndexedDB 開啟延遲（或暫時在開發版把第 5 點的判斷改成 1 秒）確認提示出現與消失的畫面；截圖後改回。
  - 截圖放 `docs/screenshots/pr7b-nav-guard/`（390 × 844，`deviceScaleFactor: 3`）。

## 完成後
commit 並 push 到 `pr7b-layout`，**先不要部署**；STATUS「實作紀錄」新增一項（改動檔案、測試結果、手動確認結果）。回覆 commit 編號、測試數字、截圖清單，以及任何與本任務不一致或遇到困難之處。Claude 審查通過、擁有者核准後，再只部署 Hosting（`firebase deploy --only hosting`），部署後確認 `/tiles/` 兩檔 SHA-256 與 STATUS 紀錄一致。
