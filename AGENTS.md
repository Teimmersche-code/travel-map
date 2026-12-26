# AGENTS.md — Codex 工作規則

本專案是給 1–3 人使用的旅遊規劃地圖 PWA，主要在 iPhone 上使用，需支援離線。

## 必讀文件
每次開始工作前先讀：
- `docs/STATUS.md`：目前進度與這次要做的 PR。只讀「目前階段」最上面一段、「下一步」與「環境資訊」，其餘是歷史紀錄。
- `docs/architecture.md`：程式分區、資料流、測試、部署、退版。
- `docs/data-contract.md`：資料欄位、權限、新增資料時要一起改的地方。
- `docs/pitfalls.md`：看程式碼看不出來的限制。
- `docs/SPEC.md`：規格書，所有實作的唯一依據。只讀這次工作相關的章節。

## 工作原則
1. **只做指定 PR 的範圍**（見 `SPEC.md` §10）。不提前實作後面 PR 的功能，也不加規格沒有的功能。
2. **規格衝突或無法實現時，停下來回報**，不要自行改變設計。在 PR 說明的「疑問」欄寫清楚：哪一節、遇到什麼問題、建議的替代做法。
3. **PR 0 是技術驗證**：程式碼放在 `spike/`，不併入正式程式；產出 `docs/spike-report.md`。任何一項失敗或有條件通過時，停止並回報，不可自行改架構後繼續。
4. 每個 PR 完成時，更新 `docs/STATUS.md` 的「實作紀錄」一節（只改這一節）。

## 分支與 STATUS 共同編輯（2026-11-26 起）
`docs/STATUS.md` 由 Codex 與 Claude 共同寫入同一個工作分支，以 repo 上的版本為唯一依據。
- 目前的工作分支記在 STATUS「目前階段」。PR 進行中一律在該分支工作。
- **每次開始工作前先 `git pull`** 工作分支，再依「必讀文件」的範圍閱讀。
- **每完成一個任務就 commit 並 push**，不要讓未 push 的 commit 留在本機。
- 寫入分工：
  - Codex 只改「實作紀錄」一節（新增項目，不改舊項目）。
  - 其他區塊（目前階段、下一步、各項進度、待確認議題、最近決策、對話紀錄、環境資訊）由 Claude 直接 commit。即使擁有者轉達的指令要你更新這些區塊，也先回覆「此區塊由 Claude 更新」，只寫實作紀錄。
- push 被拒（遠端有新 commit）時：`git pull --rebase` 後再 push。遇到衝突就停下來回報擁有者，不可 force push，也不可覆蓋 Claude 寫的區塊。

## 換頁規則（SPEC 決策 CK）
- 任何離開目前頁面的操作（App 內連結以外的程式跳轉、重新載入、Google 登入的跳轉方式）一律呼叫 `src/navigation.ts` 的 `leavePage`（或跳轉前的 `prepareToLeave`），不可直接用 `location.assign`、`location.replace`、`location.reload`、`location.href =`、`window.location =`。原因：iPad 主畫面 App 若沒先關閉 Firestore 就整頁跳轉，下一頁會開不了本機資料庫。`test/navigation.test.mjs` 會掃描檢查。
- 新增的 App 內連結用一般 `<a href>` 即可，由 `navigation.ts` 的全域點擊處理接手。

## 安全規則（repo 為公開）
- 不得提交任何真實行程資料、真實飯店或景點清單、行程匯出檔。範例、測試、seed 一律使用虛構資料。
- 不得提交任何密鑰（服務帳號金鑰、`.env`、付費 API key）。Firebase 前端設定值可以提交。
- `.pmtiles`、`dist-tiles/`、Geofabrik 原始資料不進 Git。
- Firestore Security Rules 的任何修改都必須附 Emulator 測試，並全部通過。

## 外部服務規則（詳見 SPEC 對應章節）
- Nominatim：不可用於打字建議；全 App 每秒最多 1 次；結果快取；顯示 attribution（§7.4）。
- Photon：輸入停頓 300 ms、至少 3 字元才送出；同時只有一個請求（§7.4）。
- Transitous：只在使用者操作時呼叫（建立連線時自動查一次步行草稿，以及按下查詢類按鈕時）；不批次、不背景重查、不預先查詢；使用正式端點；顯示 sources 連結與聯絡方式（§7.5）。
- Wikidata、MyMemory：只在使用者按下「確認位置」進入地點表單、且選定的那筆沒有 OSM 中文名稱時各呼叫最多 1 次（搜尋結果清單、預選或選中的列都不呼叫）；Wikidata 帶 `Api-User-Agent`；MyMemory 只送地點名稱、匿名使用（§7.4）。
- Google：不呼叫任何 Google Maps Platform API。
- OpenFreeMap：不預先下載或大量快取線上圖磚（§4）。
- Firebase：只用 Spark 方案可用的功能，不使用 Cloud Functions、Cloud Storage（§6.1、§8.2）。

## 語言與格式
- 程式碼、變數名稱、commit message：英文。
- 介面文字、`docs/` 下的文件、PR 說明：繁體中文。

## PR 說明格式
```
## 範圍
PR 編號與對應 SPEC 章節

## 完成項目
- 

## 驗收自評
逐條列出 SPEC §10 中本 PR 的驗收標準，標示 ✅ / ❌ / 未測，並說明。

## 需要擁有者在 iPhone 實機測試的項目
逐步列出測試步驟與預期結果。

## 疑問 / 與規格不一致之處
（沒有就寫「無」）
```
