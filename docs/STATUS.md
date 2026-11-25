# 專案狀態

## 目前階段
**準備期已完成**：開發環境、帳號、專案設定都已就緒，下一步開始 PR 0。

- 規格書版本：`docs/SPEC.md` v1.5（2026-11-24 定稿）
- 出發日：2027-04-30
- 時程目標：12 月上旬完成 PR 0；2027-02 底完成 PR 1–7（詳見 SPEC §10.2）

## 下一步（只有一件）
由 Claude 撰寫 PR 0（技術驗證）的 Codex 指令。

## 進度總覽
| PR | 內容 | 狀態 |
|---|---|---|
| 0 | 技術驗證 | 未開始 |
| 1 | 專案骨架、PWA、底圖樣式 | 未開始 |
| 2 | 登入、資料模型、Rules、邀請 | 未開始 |
| 3 | 天數與地點 | 未開始 |
| 4 | 交通段與路線 | 未開始 |
| 5 | 離線 | 未開始 |
| 6 | 照片、準備離線 | 未開始 |
| 7 | 多行程、封存、細節修整 | 未開始 |

## 環境資訊

### GitHub
- Repo：`Teimmersche-code/travel-map`（公開，MIT 授權）
- 已啟用：Secret Protection、Push protection
- `main` 分支保護（ruleset `protect-main`）：禁止刪除、禁止 force push、必須透過 PR 合併（不需核准數）。所有修改（含文件）都要開 PR 再合併
- commit email 使用 GitHub noreply 地址（僅在本 repo 設定）

### Windows 主機
- Repo 路徑：`C:\Users\teimm\Projects\travel-map`
- 已安裝：Git 2.54、Node.js v24、npm 11、Java 21（Temurin）、GitHub CLI 2.105（已登入）、Firebase CLI 15.37（已登入）
- 注意：Firebase CLI 帳號下還有其他專案（`lineage-mvp`）。部署前必須確認目標是 `travel-map-ba5ce`，並以 `.firebaserc` 固定預設專案

### Codex
- 使用 Codex Windows 桌面版，專案資料夾指向上述 repo 路徑
- 「要求核准」保持開啟
- 模型建議：一般工作 GPT-6.2 Sol（中 / 高）；PR 0、PR 5、Security Rules 可考慮 Astra

### Firebase
- 專案 ID：`travel-map-ba5ce`（Spark 方案，未綁卡）
- Google Analytics：未啟用；Gemini in Firebase：未啟用
- 網頁應用程式：`travel-map-web`，已連結 Hosting 網站 `travel-map-ba5ce`
- Authentication：已啟用 Google、匿名
- Firestore：Standard 版、`(default)`、位置 `asia-east1`、正式版模式（全部拒絕）
- 前端設定（可公開，見 SPEC §6.1）：

```js
const firebaseConfig = {
  apiKey: "AIzaSyDx4M4hVQ0o8Wg8SgRkYFxqSG3x9Kcv6AM",
  authDomain: "travel-map-ba5ce.firebaseapp.com",
  projectId: "travel-map-ba5ce",
  storageBucket: "travel-map-ba5ce.firebasestorage.app",
  messagingSenderId: "858369220474",
  appId: "1:858369220474:web:b8714f2d295482f62980c3"
};
```

### Cloudflare
- 沿用擁有者既有帳號（Workers 免費方案，每日 10 萬次請求，與帳號內其他 Workers 共用；本專案用量可忽略）
- 帳號內已有其他專案的 Workers。本專案的安全規則：
  - Worker 名稱固定為 `travel-map-shortlink`
  - 部署前先列出現有 Workers，確認名稱不重複
  - 禁止執行任何刪除指令（`wrangler delete` 等）
  - 不修改其他 Workers 與帳號設定

## 待確認議題
（階段驗收時再確認）
- PR 0 的 11 項技術驗證結果，特別是：iPhone 離線底圖、主畫面 App 的 Google 登入、Transitous 對慕尼黑 / 薩爾斯堡 / 維也納的涵蓋、Google Maps 短網址解析。
- **延後到 PR 0 收尾時設定**：
  - Browser API key 的 HTTP referrer 限制（SPEC §6.1）：等確定開發用的本機連接埠後再設定，避免開發期間被擋
  - App Check 強制驗證（SPEC §6.1、PR 0 第 8 項）：Firebase 主控台的「設定 App Check」提示先不要按
- `authDomain` 目前是 `firebaseapp.com`。PR 0 第 2 項（iPhone 主畫面 App 的 Google 登入）需確認是否要改為 `travel-map-ba5ce.web.app`。

## 最近決策
- 2026-11-24：Cloudflare 沿用既有帳號（不另開帳號），以命名與禁止刪除規則隔離。
- 2026-11-24：API key 限制與 App Check 延後到 PR 0 收尾時設定。
- 2026-11-24：Codex 使用 Windows 桌面版，直接在本機 repo 工作。
- 2026-11-24：規格書 v1.5 定稿，可進入實作。其他潛在議題留待各階段驗收時確認。
- 2026-11-24：「準備離線」維持手動按一次，不做自動背景補齊。
- 2026-11-24：擁有者用 Google 登入；旅伴可選 Google 或只用邀請碼。
- 2026-11-24：分工為 Claude 規劃與驗收、Codex 實作；ChatGPT 端只使用 Codex。

## 實作紀錄
- 2026-11-24：已從最新的 `origin/main` 建立 `pr0-spike` 分支，完整任務與執行順序已存於 `docs/tasks/pr0.md`。11 項驗證皆尚未執行。
- 2026-11-24：第 4 項已備妥 Planetiler 與樣式資產腳本、同步視角比對頁及操作手冊。TypeScript 與 PWA 本體建置通過，本體預快取清單未含圖磚。首次打包估計下載約 2.42 GB（含字型與圖示）。等待擁有者核准下載、執行 Windows 打包及實際比圖，第 4 項仍為未測。

- 2026-11-24：已依核准下載，在 Windows 產出 8,567,892 bytes 的薩爾斯堡 PMTiles，完成建置、Chrome 同視角比圖及離線重載。第 4 項有條件通過：奧地利市中心正常，德國 Freilassing 的路網與建築大多缺漏。依 §10.0 暫停於部署前，待決定跨境範圍與第 1 項約 40 MB 測試檔；iPhone 各項仍未測。詳見 [技術驗證報告](spike-report.md)。

- 2026-11-24：依擁有者決定補驗奧地利與巴伐利亞合併打包。確認 Planetiler 0.10.2 限單一 OSM 檔，已準備 Osmosis 合併流程。待分別核准巴伐利亞資料下載（858.98 MB）與 Osmosis 安裝（14.18 MB）後執行，並比對原範圍與約 40 MB 測試檔。

- 2026-11-25：Osmosis 在 Windows 合併奧地利與巴伐利亞 PBF，耗時 4 分 10 秒。Planetiler 重建原範圍，產物 10,088,267 bytes。Freilassing 的道路、街名與建築在 Chrome 同視角比對已補齊，第 4 項 Windows 跨國補驗通過。第 1 項測試檔 41,688,360 bytes 已用本機合併快取完成，兩份跨國檔均通過完整圖磚解碼及本機 preview 檢查。等待 Firebase Hosting 部署核准，iPhone 仍未測。

- 2026-11-25：確認目標為 `travel-map-ba5ce` 後，依擁有者核准部署 Firebase Hosting。正式站清單、三份 PMTiles 的 ETag 與檔頭均核對一致。已發布的 Service Worker 共 782 筆預快取、其中 PMTiles 0 筆。Hosting 的 Range 請求回應 HTTP 200，遠端逐段比對未通過。Firestore Rules 待第 11 項 Emulator 全數通過後另外核准。

- 2026-11-25：移除 spike 的 Hosting PMTiles 逐段讀取，改為手動整檔下載後選取本機檔。新版已重新建置，待核准發布。補查 HEAD 看到 gzip，無法確認 Range 失敗的根因。流量估算與 SPEC §13 備援限制見 [技術驗證報告](spike-report.md)。

- 2026-11-25：再次透過 `firebase use` 確認 `travel-map-ba5ce`，依核准僅部署 Firebase Hosting。正式站第 4 項已採手動整檔下載及本機選檔，開頁驗證的 `/tiles/` 請求及 PMTiles 預快取皆為 0。[新版比對頁](https://travel-map-ba5ce.web.app/#test-4)

- 2026-11-25：第 1 項測試頁與操作步驟已完成。Windows Chrome 用本機 gzip 串流驗證 41,688,360 bytes 檔案及四種儲存方式，離線重新開頁無地圖下載，可讀回並縮放。截短下載和截短已存檔均能辨識。新版等 Hosting 部署核准，iPhone 實機仍未測。第 11 項於第 1 項部署後進行。

- 2026-11-25：第 1 項已依核准發布至 `travel-map-ba5ce` Hosting。正式站首頁、程式及 Service Worker 與本機建置相同，iPhone 冷啟動與兩日重測待實機。[第 1 項](https://travel-map-ba5ce.web.app/#test-1)

- 2026-11-25：第 11 項 Firestore Emulator 1.22.0 共 28 項 Rules 測試全數通過。Windows Chrome 以模擬帳號驗證擁有者邀請、匿名加入、重開及 popup／redirect 連結後 UID 和成員資格不變。另修正頁首版本讀值並加入實際 iOS 版本手填欄位。新版 Hosting 與 Rules 待核准部署，iPhone 實機仍未測。

- 2026-11-25：第 1 項 iPhone 12 Pro（實際 iOS 27.0.1）首次下載與飛航模式冷啟動通過。OPFS `createWritable` 存入完整的 41,688,360 bytes，冷啟動未重新下載。結果為有條件通過，預定 2026-11-27 10:40 台北時間之後重測。[實測紀錄](spike-report.md#1-iphone-離線底圖)

- 2026-11-25：`spikeUsers` 筆記及照片改為僅 Google 登入的本人可寫入，照片 ID 限 0 至 4。31 項 Emulator Rules 測試全數通過。確認 `travel-map-ba5ce` 後依核准發布 Hosting 及 Firestore Rules。第 11 項 iPhone 首次加入、兩天保留及 Google 連結待實測。

## 對話紀錄
| 日期 | 主題 | 結果 |
|---|---|---|
| 2026-11-24 | 可行性評估、規格討論、環境建置 | 規格書 v0.1 → v1.5 定稿；GitHub、Claude 專案、Codex、Firebase、Cloudflare、Windows 開發環境全部就緒 |
