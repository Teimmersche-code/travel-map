# 專案狀態

## 目前階段
**PR 4a 驗收中，修正 2 已完成待部署**：Codex 修正 2 完成（`1e17557`，App 40/40、Rules 25/25、Worker 20/20），Claude 審查通過（重跑 App 40/40、型別檢查），擁有者核准後只部署 Hosting。修正 1（`00d63d3`）已部署 Hosting（`9a729ae`）。2026-12-01 續測：第 2 項重驗通過；第 3 項城際查詢發現同一班火車因前後接駁不同被拆成多組 → SPEC v3.3（決策 AL），修正指令見 [docs/tasks/pr4a-fix2.md](tasks/pr4a-fix2.md)。以下為修正 1 前的紀錄：2026-12-01 正式站驗收（電腦 Chrome）通過電腦第 1、4、5、7、10 項與第 2、3 項主要部分；驗收中擁有者同意 SPEC v2.8–v3.1（決策 AE–AJ），修正指令見 [docs/tasks/pr4a-fix1.md](tasks/pr4a-fix1.md)，修正後需重驗第 2、3、7、10 項。PR #8 已部署（`178eb7e`，Rules、索引、Hosting），未合併。交通段規格見 SPEC v2.6（決策 W–AC）。PR 3 完成（2026-11-30 合併，PR #6）。PR 2 已於 2026-11-30 合併（PR #4）。PR 0、PR 1 已於 2026-11-28 合併（PR #2、#3）。

- 規格書版本：`docs/SPEC.md` v3.3（2026-12-01：查詢結果依主要乘車段分組、「10–12 時僅 1 班」，決策 AL）；v3.2（2026-12-01：火車名稱無字母時沿用原名、站名照原樣比對，決策 AK）；`docs/SPEC.md` v3.1（2026-12-01：「建立回程」只放在連線面板，決策 AJ）；v3.0（2026-12-01：比步行慢的搭法加註並排後、查無路線提示分段，決策 AH、AI）；v2.9（2026-12-01：火車依車種＋上下車站分組、列出全部搭法，決策 AF、AG）；v2.8（2026-12-01：路線折線預設不簡化，決策 AE）；`docs/SPEC.md` v2.7（2026-12-01：分段的格式檢查改由 App 負責，Rules 只檢查段數，決策 AD）；`docs/SPEC.md` v2.6（2026-12-01：交通段改為屬於兩個地點、資料結構與 Rules、步行草稿、多方案、平日白天＋班距查詢、地圖顯示與篩選、PR 4 拆 4a／4b，決策 W–AC）；`docs/SPEC.md` v2.5（2026-11-30：刪除天數與候選地點標記，決策 V）；v2.4（2026-11-30：離線造成的日期重複，決策 U）；v2.3（2026-11-30：完整網址名稱切分，決策 T）；v2.2（2026-11-30：短網址名稱 / 地址切分，決策 S）；v2.1（2026-11-30：打字建議多取再排序，決策 R）；v2.0（2026-11-30：搜尋結果呈現，決策 P；地圖顯示範圍，決策 Q）；v1.9（2026-11-30：Nominatim 改經 Cloudflare Worker 代理，決策 O）；v1.8（2026-11-28：邀請一人一個、用過即失效，決策 N）；v1.7（2026-11-28：PR 0 結案——authDomain 採 `web.app`、登入以 redirect 為主（§6.3）；建立行程限擁有者 UID 允許名單；PR 2 驗收補登入與 Rules 測試；§6.1 記錄 referrer 允許清單與 App Check 狀態）
- 出發日：2027-04-30
- 時程目標：SPEC §10.2 為 2027-02 底完成 PR 1–7；**擁有者要求盡快推進**（2026-11-28，不改 SPEC，見「最近決策」）
- 工作分支：`spec-legs`（2026-12-01 由 Claude 從 `main` 建立；SPEC v2.6、PR 4a 任務檔與 PR 4a 實作都放在此分支，由 Codex 開 PR 合併，沿用 PR 3 的做法）。PR 4a 任務全文：[docs/tasks/pr4a.md](tasks/pr4a.md)。

## 交接規則（2026-11-26 起）
- **唯一的進度依據是 repo 上的這份檔案**。PR 進行中以上方記載的工作分支為準。Claude 專案知識只同步 `main`，PR 期間可能是舊版，不作為進度依據。
- **Claude 開新對話時**：先用 git 抓取 repo，讀最近修改過 `docs/STATUS.md` 的分支（`git log --all -1 -- docs/STATUS.md`），確認狀態後才回覆。不靠專案知識或舊對話搜尋判斷進度。舊對話只用來查本檔沒記到的討論細節，引用時要註明。
- **寫入分工**：Codex 只寫「實作紀錄」；其他區塊由 Claude 直接 commit 並 push，不經擁有者轉交。詳見 `AGENTS.md`「分支與 STATUS 共同編輯」。
- **收尾時**：Claude 直接 push 本檔，並回報 commit 編號；擁有者不需要轉交 STATUS 給 Codex。

## 下一步（只有一件）
**PR 4a 修正 2**：① ~~交給 Codex~~（完成，`1e17557`）；② ~~Claude 審查~~（通過），擁有者核准 Codex 只部署 Hosting；③ 繼續驗收：第 3 項（城際分組、市區「比步行慢」、現在出發）重驗，第 7、10 項確認，再測第 6、8、9、11 項與 iPhone 1–4。正式環境「測試行程」的時區已改為 `Europe/Vienna`（原為 `Asia/Taipei`），驗收中新增的候選地點與連線保留供續測（見驗收進度）。
- 正式環境留有虛構「測試行程」（擁有者＋「旅伴測試」，後者已以第三個 Google 帳號保存身分），可供 PR 3 實測使用。測試帳號狀態：主帳號＝擁有者；第二帳號＝非成員 Google 身分；第三帳號＝「旅伴測試」；PR 0 的第三帳號舊身分已由擁有者於主控台刪除。

## 進度總覽
| PR | 內容 | 狀態 |
|---|---|---|
| 0 | 技術驗證 | **完成**（2026-11-28 合併） |
| 1 | 專案骨架、PWA、底圖樣式 | **完成**（2026-11-28 合併，PR #3） |
| 2 | 登入、資料模型、Rules、邀請 | **完成**（2026-11-30 合併，PR #4） |
| 3 | 天數與地點 | **完成**（2026-11-30 合併，PR #6） |
| 4a | 交通段基礎 | 已部署，驗收中（修正 1 已部署；等修正 2，決策 AL） |
| 4b | 交通段編修與細節 | 未開始 |
| 5 | 離線 | 未開始 |
| 6 | 照片、準備離線 | 未開始 |
| 7 | 多行程、封存、細節修整 | 未開始 |

### PR 4a 驗收進度（2026-12-01，電腦 Chrome 正式站）
| # | 項目 | 狀態 |
|---|---|---|
| 1 | 建立連線、重複建立開啟既有 | **通過** |
| 2 | 步行草稿、> 5 km 直線、每次建立 1 次請求 | **通過**（米拉貝爾宮→城堡 26 分 · 1.8 km；→慕尼黑中央車站直線 116.7 km、0 次請求）；路線切過彎道 → 決策 AE；**修正 1 後重驗通過**（城堡→米拉貝爾宮重新查詢，街道等級貼著道路；Staatsbrücke 段走 OSM 另畫的西側人行道，底圖只畫車道中心線，看似在水面上，屬資料呈現、不處理） |
| 3 | 大眾運輸查詢、班距、日期、現在出發 | **修正 2 後重驗通過**（12/01）：慕尼黑中央車站→米拉貝爾宮 6 組（EC、RJX、IC、WB×2 上車站不同、RE5），同班車不同接駁收在「其他接駁方式」，RE5「約每 60 分」、其餘「10–12 時僅 1 班」，前 3 組展開；米拉貝爾宮→花園全部標「比步行（4 分）慢」且依時間排序；現在出發「依 12/01 17:40 查詢」（當地時間）列出接下來各班。修正前另已確認市區查詢 `T09:00Z`、Network 每次 1 筆 |
| 4 | 確認步行、多方案、主要方案、刪除改選、重查保留備註 | **通過** |
| 5 | Firestore 分段欄位 | **通過**（擁有者主控台確認 840 段 line／headsign／站名／stops=1／platform=null、polyline 字串、note、queryDate） |
| 6 | 地圖顏色、線型、名稱、標籤、展開、篩選、顯示所有路線、重開回預設 | 收合只畫主要方案、點線展開 A／B／C、放大顯示路線名稱已確認；**色票確認、單日檢視、「顯示所有路線」、重開回預設未測** |
| 7 | 交通區塊方向、色點、排序、點列飛到連線、建立回程 | **通過**；修正 1 後確認（12/02）：交通列已無「建立回程」，連線面板保留 |
| 8 | 天數變更後連線不變、刪除地點連帶刪除 | **通過**（12/02）：城堡移到某天再移回候選清單，交通列三次相同；刪除米拉貝爾宮（所有連線的一端，含兩方向、有方案與備註、草稿、直線）後，其他地點交通區塊清空，Firestore `legs`、`legOptions` 子集合已無文件 |
| 9 | 重新定位 > 100 m 提示 | 未測 |
| 10 | 查無路線 | **通過**（米拉貝爾宮→霍赫格爾峰）；修正 1 後確認（12/02）：顯示分段提示、不新增方案、直線保留 |
| 11 | Network 只在使用者操作時呼叫、來源與聯絡連結 | 目前所有觀察皆符合（開行程、搜尋地點、重複建立、> 5 km 建立皆 0 次）；連線面板有 Transitous／OSM／GitHub 連結；**續測時再整體確認一次** |
| 12 | Rules Emulator、分段檢查單元測試、索引豁免 | **通過**（Codex Rules 25/25；Claude 重跑 App 32/32、型別檢查；索引豁免已部署） |
| iPhone 1–4 | 交通區塊與面板、標籤密度、現在出發、飛航模式建立連線 | 未測 |

續測用資料（測試行程，候選清單）：薩爾斯堡城堡、慕尼黑中央車站、米拉貝爾花園、霍赫格爾峰。第 8 項測試時已刪除米拉貝爾宮，**目前沒有任何連線**；第 6、9 項需先重建米拉貝爾宮與連線（含步行、公車、火車方案）。

### PR 0 各項進度
| # | 項目 | 狀態 |
|---|---|---|
| 1 | iPhone 離線底圖 | **通過**（iPhone 12 Pro、iOS 27.0.1、OPFS createWritable、persist() true）：2026-11-25 首次下載與飛航模式冷啟動通過；2026-11-27 10:50（台北，距存入 2 天又 10 分）飛航模式冷啟動重測，檔案完整 41,688,360 / 41,688,360 bytes、存入時間不變（2026-11-25T02:40:58Z），未重新下載，地圖可顯示與縮放（12.0–16.3）。頁首 Safari UA 版本由 27.0.1 變為 27.2，實際 iOS 仍為 27.0.1，僅記錄 |
| 2 | 主畫面 App 的 Google 登入 | **通過**（2026-11-27 iPhone 12 Pro、iOS 27.0.1 主畫面 App）：authDomain `travel-map-ba5ce.web.app`＋**redirect** 登入成功（測試帳號 B，UID 末四碼 `Tqp1`），冷啟動後仍為同一帳號與 UID。popup 在 `firebaseapp.com` 已於第 11 項連結時驗證可用。`firebaseapp.com`＋redirect 在第 11 項收不到結果（與 App 網域不同）。Windows Chrome＋Auth Emulator 四組皆通過。iPhone 上另三組未測（擁有者同意精簡）。**建議正式版 authDomain 採 `web.app`**（PR 0 收尾確認） |
| 3 | Firestore 離線快取 | **通過**（2026-11-27 iPhone 12 Pro、iOS 27.0.1 主畫面 App，測試帳號 B）：有網路讀取後，飛航模式冷啟動從本機快取讀到備註（hasPendingWrites=false）；離線修改顯示 hasPendingWrites=true，恢復網路後伺服器確認寫入，第二台裝置不到一分鐘自動收到新值。Windows＋Emulator 與 Rules 31 項亦通過 |
| 4 | Planetiler 產生離線檔 | 通過（奧地利＋巴伐利亞以 Osmosis 合併後打包，Freilassing 補齊；薩爾斯堡範圍 10.09 MB） |
| 5 | Transitous 涵蓋範圍 | **通過**（2026-11-26 iPhone 12 Pro、iOS 27.0.1 主畫面 App）：三城市區與兩組城際皆 HTTP 200、CORS 可讀，全部分段含路徑（慕尼黑 5 段、薩爾斯堡 3 段、維也納 7 段、IC 115、RJX），無查不到的組別 |
| 6 | Nominatim 搜尋與地址定位 | **通過**（2026-11-26 iPhone 12 Pro、iOS 27.0.1）：地標名稱命中 4/5（Schloss Mirabell 街道級、Festung Hohensalzburg 門牌、Stephansdom 門牌、Viktualienmarkt 街道級；小型景點 Hallstatt Skywalk 查無），地址 9/9 首筆正確且皆為門牌級；重開 App 後仍命中本機快取。觀察事項列入待確認議題（PR 3） |
| 7 | 照片處理 | **通過**（2026-11-27 iPhone 12 Pro、iOS 27.0.1 主畫面 App，測試帳號 B）：首次因 Safari Canvas 輸出 JPEG 帶 EXIF（僅 0x8769，無 GPS／日期／廠牌）被檢查擋下；Codex 改為編碼後剝除 APP1／APP13 後重測兩條路徑皆通過——照片圖庫（iOS 轉出 `image/jpeg` 2,308,507 bytes，**輸入含 GPS、日期、廠牌型號**）→ 輸出 960×1280、96,431 bytes、無 EXIF、讀回一致並顯示；檔案 `.HEIC`（2,018,981 bytes，輸入含 GPS）→ 輸出 94,532 bytes、無 EXIF、讀回一致。Windows 49 項測試通過 |
| 8 | App Check | **通過**（2026-11-27，強制驗證已開啟）：選用 reCAPTCHA Enterprise。未連結帳單帳戶的專案屬 Essentials 級，免費、每曆月每組織 10,000 次評估，超額回 HTTP 429、不收費（Claude 已對照 Google Cloud 計費文件確認）；估計用量約 60–4,464 次／月。評分式 Web 金鑰（網域 `travel-map-ba5ce.web.app`、`travel-map-ba5ce.firebaseapp.com`，未加 localhost），Firebase 以 reCAPTCHA Enterprise 註冊 `travel-map-web`（TTL 1 小時）。① 強制前指標（最近 7 天，全部在 11/27）：已驗證 42／68（62%）、逾期的用戶端 26（38%，推定為 site key 部署前的舊版與舊分頁）、來源未知 0、無效 0 → 可強制。② 對照組（改用 REST，擁有者同意；原定的本機預覽需在主機登入 Google，擁有者當時無法操作主機）：Claude 以內建瀏覽器建立匿名測試身分（UID 末四碼 `ALP2`），不帶 App Check token 讀取本人的 `spikeUsers/{uid}`：16:11 強制前 HTTP 404（通過 Rules、文件不存在）→ 16:37 擁有者按下強制實行 → 16:37 仍 404 → 16:45 **HTTP 403 `PERMISSION_DENIED`**。身分、Rules、文件皆未變，判定為 App Check 拒絕（Firestore 對兩種拒絕回相同訊息，另以讀他人文件確認 Rules 拒絕亦為 403 同訊息）。③ 強制後正式站（iPhone 主畫面 App，測試帳號 B）：第 3 項備註讀寫、第 7 項照片上傳與讀回、第 11 項成員資格檢查**三項皆成功**。④ token 過期後恢復同步（改為「離線修改後關閉 App，隔 >70 分鐘連網重開」，擁有者無法持續斷網 70 分鐘；App 前景長時間斷網的情境留待 PR 5 離線驗收）：18:05 離線修改備註、hasPendingWrites=true、關閉 App 後恢復網路；19:15 後（擁有者回報，19:48 前）連網重開，停留頁面後轉為「伺服器，hasPendingWrites=false」且為離線時的備註，再冷啟動仍從伺服器讀到新備註 → **通過**。SPEC 第 8 項標準（Spark、不綁卡可啟用；iPhone 主畫面 App 請求能通過驗證）皆符合 |
| 9 | Google Maps 短網址解析 | **有條件通過（擁有者已接受）**（2026-11-26 重測，iPhone 12 Pro、iOS 27.0.1，SPEC v1.6 方案 A）：5 筆 iOS App 短網址皆經 Worker 展開；4 筆以地址定位取得門牌級座標（新天鵝堡、慕尼黑聖母教堂、海爾布倫宮、美泉宮），與 Google 座標距離 99／51／127 m（三筆比對）；Hallstatt 分享內容只有中文名稱「奧地利哈爾施塔特」、無地址，全文搜尋查無，依設計顯示找不到並提示 Safari 繞路。完整網址直接解析通過；紀錄重開後保留。待改善事項列入待確認議題（PR 3） |
| 10 | Photon 打字建議 | **通過**（2026-11-26）：Windows Chrome 以測試頁相同參數查 5 筆部分名稱，皆 HTTP 200、CORS 可讀，4/5 前五名含目標（Mirab 第 1、Hohensal 第 1、Stephans 第 5、Viktual 第 2；Schönbr 未出現，首筆為車站）。iPhone 12 Pro（iOS 27.0.1）主畫面 App 確認可顯示建議並點選定位。觀察事項列入待確認議題（PR 3） |
| 11 | 邀請連結與邀請碼加入 | **通過**：Emulator 31 項通過；iPhone 匿名加入兩天保留通過（2026-11-25 13:46 → 2026-11-27 13:51，UID 末四碼 `Z1z2`）；**popup 連結 Google 通過**（2026-11-27 13:55，測試帳號 A，UID 不變、Firestore 確認仍為成員）。**redirect 連結失敗**（authDomain `firebaseapp.com`）：新匿名身分（末四碼 `Tqp1`，已加入成為第 3 位成員）按下後未出現 Google 登入頁，回到 App 顯示「未收到 Google redirect 連結結果」，仍為匿名。原因未定：可能是 iOS 對跨網域登入資料的隔離，也可能與下述「Google 自動沿用帳號 A」相同。之後以帳號 B 對同一身分做 popup 連結，未出現選帳號畫面即失敗 `auth/credential-already-in-use`：spike 的 `GoogleAuthProvider` 未設 `prompt: 'select_account'`，Google 自動沿用已登入的帳號 A（已綁 `Z1z2`）。修正（`prompt: 'select_account'`）後，帳號 B 以 popup 連結 `Tqp1` 成功（2026-11-27）。之後第 2 項以 `web.app`＋redirect 登入成功，因此 `firebaseapp.com`＋redirect 的失敗較可能是網域隔離 |

## 環境資訊

### GitHub
- Repo：`Teimmersche-code/travel-map`（公開，MIT 授權）
- 已啟用：Secret Protection、Push protection
- `main` 分支保護（ruleset `protect-main`）：禁止刪除、禁止 force push、必須透過 PR 合併（不需核准數）。所有修改（含文件）都要開 PR 再合併
- commit email 使用 GitHub noreply 地址（僅在本 repo 設定）

### Windows 主機
- Repo 路徑：`C:\Users\teimm\Projects\travel-map`
- 已安裝：Git 2.54、Node.js v24、npm 11、Java 21（Temurin）、GitHub CLI 2.105（已登入）、Firebase CLI 15.37（已登入）
- PR 0 期間新增（皆在使用者快取 `%LOCALAPPDATA%\travel-map\`，未加入系統 PATH）：Osmosis 0.49.2、Planetiler 0.10.2、Firestore Emulator 1.22.0，以及奧地利、巴伐利亞 OSM 原始資料與合併後的 PBF
- 注意：Firebase CLI 帳號下還有其他專案（`lineage-mvp`）。部署前必須確認目標是 `travel-map-ba5ce`，並以 `.firebaserc` 固定預設專案

### Codex
- 使用 Codex Windows 桌面版，專案資料夾指向上述 repo 路徑
- 「要求核准」保持開啟
- 模型：PR 0 前段用 GPT-6.2 Astra（高），遇額度上限後改用 GPT-6.2 Sol（高），運作正常。一般工作建議 Sol（高）；PR 5、正式 Security Rules 可考慮 Astra

### Firebase
- 專案 ID：`travel-map-ba5ce`（Spark 方案，未綁卡）
- Google Analytics：未啟用；Gemini in Firebase：未啟用
- 網頁應用程式：`travel-map-web`，已連結 Hosting 網站 `travel-map-ba5ce`
- Authentication：已啟用 Google、匿名
- Google 登入的 OAuth 用戶端（Web client, auto created）：2026-11-27 已加入授權重新導向 URI `https://travel-map-ba5ce.web.app/__/auth/handler`（第 2 項測 `web.app` authDomain 用）；Firebase 已授權網域已確認含 `travel-map-ba5ce.web.app`
- Firestore：Standard 版、`(default)`、位置 `asia-east1`
- **Firestore Rules：全部拒絕**（2026-11-28 00:46:37 部署，PR 0 結案）；`(default)` 資料庫已清空（2026-11-28 09:56:04 複查）。Hosting 為 PR 1 正式版。PR 2 部署正式 Rules
- Hosting：PR 1 正式版（2026-11-28 部署，取代 PR 0 spike 頁面）；`/tiles/` 已無 `.pmtiles`，PR 5 再上傳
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

### App Check（reCAPTCHA Enterprise／Fraud Defense）
- 金鑰顯示名稱 `travel-map-web-appcheck`，公開 site key：`6Lc1RjQuAAAAAIiIL7A-Iy4k0_nC3rjNyCdtXzSD`（可公開提交）
- Google Cloud 專案未連結帳單帳戶（Essentials 級）。主控台頂端的「$300 抵免額免費試用」不要點（需綁卡）
- Firestore 強制驗證：**已開啟**（2026-11-27 16:37 台北，約 8 分鐘內生效）。在主控台 App Check → APIs → Cloud Firestore 可「取消強制實行」改回
- 對照測試建立的匿名測試身分（UID 末四碼 `ALP2`）留在 Firebase Authentication，未加入任何行程、無資料，可於主控台刪除

### Cloudflare
- 沿用擁有者既有帳號（Workers 免費方案，每日 10 萬次請求，與帳號內其他 Workers 共用；本專案用量可忽略）
- 帳號內已有其他專案的 Workers。本專案的安全規則：
  - Worker 名稱固定為 `travel-map-shortlink`
  - 部署前先列出現有 Workers，確認名稱不重複
  - 禁止執行任何刪除指令（`wrangler delete` 等）
  - 不修改其他 Workers 與帳號設定
- Wrangler（4.168.0，經 npx 執行）OAuth 憑證存於 `%APPDATA%\xdg.config\.wrangler\config\default.toml`。Codex 沙箱無法寫入此目錄，**wrangler 指令一律在沙箱外執行**（需擁有者核准），更新後的權杖才能寫回
- 登入 Cloudflare 網站 ≠ `wrangler login`。憑證失效時：在主機旁可自行執行 `npx wrangler login`；不在主機旁時，請 Codex 在沙箱外執行 `npx wrangler login --device --browser=false`，用手機開網址輸入代碼授權
- 2026-11-25 已重新登入（原憑證為 2026-08-12，refresh token 已失效）

### 實機測試
- 測試裝置：iPhone 12 Pro，iOS 27.2.1（2026-11-30 PR 3 驗收時記錄；PR 0 時為 27.0.1）
- 主畫面 App 必須在「加入主畫面」時開啟「打開為網頁 App」，測試前確認頁首 `standalone=true`
- 新版 Safari 的 UA 中 OS 版本為固定值（顯示 18.7），實際版本以「設定 → 一般 → 關於本機」為準
- 公開 repo 與報告中只記錄機型與 iOS 版本，不記錄序號等裝置識別資訊；UID 只記錄末四碼
- **第 11 項重測完成前**（2026-11-27 13:46 之後），iPhone 上不可：刪除「地圖驗證」主畫面 App、清除 Safari 網站資料、在 App 內登出或登入 Google。一般開關 App 不受影響
- 第 11 項第 5 步需要兩個擁有者以外的 Google 帳號（popup、redirect 各一個），可用擁有者的備用帳號。2026-11-27 擁有者已確認備妥兩個未在本專案登入過的帳號（帳號資訊不記錄於 repo）

## 待確認議題
（依處理時機標示）
- **PR 6 之後、PR 7 之前：版面整體整理**（2026-12-01 PR 4a 驗收時擁有者提出）：iPhone 與電腦版面都很亂、不友善，擁有者同意等功能齊備後統一處理，不在各 PR 零星修改。Claude 建議：PR 6 完成後先開一次「版面設計」對話，針對主要畫面（地圖＋面板、地點詳情、連線面板、查詢結果）做設計稿，擁有者確認後再由 PR 7（已含 iPhone 底部面板與細節修整）實作。驗收期間發現的具體版面問題先記在這裡。時機待擁有者確認。
- **PR 4a 驗收後討論：行程時區預設為裝置時區**（2026-12-01 驗收第 5 步發現）：新增行程時「行程時區」預設帶入裝置時區，「測試行程」因此存成 `Asia/Taipei`，大眾運輸查詢送出 `time=…T02:00Z`（台北 10:00＝薩爾斯堡凌晨 3:00），改為 `Europe/Vienna` 後正確（`T09:00Z`）。程式照 SPEC 以行程時區計算，非 bug；但正式規劃奧地利行程時容易踩到，且查詢結果畫面看不出用了哪個時區。可能做法（待擁有者決定）：新增行程時不預設、改為必選；依第一個地點位置提示正確時區；行程時區與裝置時區不同時不提示、相同時提醒確認；查詢結果標示「依 Europe/Vienna 10:00」。
- **PR 4a 驗收後討論：已有方案時能否再「確認步行」**：SPEC §7.5 未寫明。Codex 的做法是連線上有任何方案後不再提供「確認步行」（草稿隱藏），因此先存大眾運輸方案就無法再加步行方案。
- **PR 4 期間：歐洲時刻表 2026-12-13 換季**：換季前查到的班次僅供參考（SPEC §7.5「時刻表限制」）。
- **Claude 專案指示的 Transitous 規則**（擁有者決定是否修改）：專案指示仍寫「只在使用者按下查詢時呼叫」；SPEC v2.6 §7.5 與 AGENTS.md 已改為「只在使用者操作時呼叫（含建立連線時自動查一次步行草稿）」。
- **SPEC §9 需支援多來源打包**：薩爾斯堡緊鄰德國，慕尼黑在巴伐利亞，正式流程必須合併多個 Geofabrik 區域。Planetiler 0.10.2 只接受單一輸入檔，spike 以 Osmosis 合併（4 分 10 秒）。需決定正式流程採用的合併工具（Osmosis 處於輕度維護），並修訂 §9.1 的 `-Source` 參數。
- **Hosting 不支援 Range 請求**：`.pmtiles` 回應帶 `Content-Encoding`（gzip / br），Range 請求回 HTTP 200。整檔下載不受影響，但 SPEC §13「OpenFreeMap 中斷時改用自建檔放到 Hosting 作線上來源」的備援方案無法直接使用。
- **PR 6：照片 EXIF 必須在編碼後剝除**（第 7 項 iPhone 觀察）：iOS Safari 的 `canvas.toBlob('image/jpeg')` 輸出仍帶 EXIF 區段，不能只靠 Canvas 重新編碼去除中繼資料。
- **PR 6：照片的主要輸入其實是 JPEG**（第 7 項 iPhone 觀察）：從照片圖庫選取時，iOS 會自動把 HEIC 轉成 JPEG 交給網頁；只有從「檔案」選取才會收到 HEIC。兩條路徑都要支援與驗收，且 iOS 轉出的 JPEG 可能帶有定位等 EXIF，同樣必須剝除。
- 照片大小上限統一為 900,000 bytes（Rules 與壓縮程式一致），第 7 項執行時確認；PR 6 前需在 SPEC 中把「900 KB」改為明確的位元組數。

## 最近決策
- 2026-12-01：**SPEC v3.3：查詢結果依主要乘車段分組（決策 AL，擁有者同意 Claude 建議的 B）**。修正 1 後重驗第 3 項（慕尼黑中央車站→米拉貝爾宮）：10 種搭法只有 5 種火車，EC 依下車後搭公車 5／步行拆兩組、WB 依上車前 U5／步行與下車後公車 6／步行拆四組；EC、RJX、IC、WB 約兩小時一班，2 小時時段內每組都「僅 1 班」。定案：以所需時間最長的非步行分段為主要乘車段分組，組內顯示最快的代表搭法，「其他接駁方式」可展開、各自儲存；班距以主要乘車段班次數計算；「此時段僅 1 班」改「10–12 時僅 1 班」。資料結構不變。未採用：A 維持整趟組合分組；加長查詢時段（多送請求，超過每次最多 2 次）。
- 2026-12-01：**PR 4a 驗收中的規格修改 SPEC v2.8–v3.1（決策 AE–AJ，擁有者同意）**。
  - AE：路線折線預設不簡化，單段 > 20,000 字元才簡化（容許值 1 m 起）。原 5 m 簡化在街道等級切過彎道、偏離底圖道路，資料累積後畫面雜亂。Transitous 步行路線與 Google 的差距（1.8 km vs 1.2 km）是終點不同（Google 只到登山纜車站），非誤差。
  - AF：火車搭法以「車種＋上車站＋下車站」分組（EC 115、EC 117 → EC），公車等仍比對路線名稱。擁有者：要知道「這站有幾種火車可到目的地、各自多久一班」，再配合時刻表掌握時間。未採用：只比對上下車站（看不出車種，影響票種與票價）。
  - AG：列出全部搭法，前 3 種展開、其餘收合（原上限 3 種會捨棄可與 Google 比對的搭法；Transitous 只回傳較佳路線、最多 2 頁，數量有限）。擁有者：先這樣試試看。
  - AH：所需時間 ≥ 步行草稿的搭法加註「比步行（N 分）慢」並排後（App 查大眾運輸時不查步行，Transitous 原本的過濾不作用，經 MOTIS OpenAPI 確認；米拉貝爾宮→花園出現公車 8 分 vs 步行 4 分）。
  - AI：查無路線時提示把車站、纜車站或登山口新增為地點分段建立連線；上下車前後步行上限維持預設各 15 分（MOTIS OpenAPI：`maxPreTransitTime`／`maxPostTransitTime` 預設 900 秒）。未採用：調高到 30 分。
  - AJ：「建立回程」只放在連線面板（行程多為線性，每列都有回程按鈕多餘）。
  - AK（SPEC v3.2，修正 1 實測後）：Codex 實測 S-Bahn S3 在資料中只寫「3」、站名有 Hbf／Hauptbahnhof 兩種寫法（依資料來源，同車種一致）。決定：無字母時沿用原名分組與顯示、站名照原樣比對。擁有者：資料就長這樣就照用，歐洲各地寫法千奇百怪，逐一修補沒效率，必要時自己備註。
  - 另：版面整體整理擁有者同意延到功能齊備後統一處理（見待確認議題，時機待確認）。
- 2026-12-01：**SPEC v2.7：分段的格式檢查改由 App 負責（決策 AD，擁有者同意）**。Codex 階段 B 實測：Firestore Rules 每個請求最多評估 1,000 個運算式（官方限制，Claude 已查證），逐段驗證分段欄位到第 3 段即超限，簡化為每段 10 項型別檢查仍在第 7 段超限，§5 原要求的 16 段逐欄驗證無法實現。改為 Rules 只檢查 `segments` 為 1–16 筆、方案層欄位照常驗證；每段內容由 App 以共用函式在寫入前與讀取時檢查，格式錯誤的方案不顯示，連線面板列出「N 個方案格式錯誤」並可刪除。擁有者確認風險只限程式 bug 或舊版 App 寫入，靠部署前審查與確保更新到最新版控制，存取控制不受影響。未採用：每段存成獨立文件（Codex 建議；讀取量數倍、離線可能只同步部分分段、資料結構與刪除流程都要改）、每段只驗關鍵欄位（不一定塞得進上限）。
- 2026-12-01：**SPEC v2.6 定稿並 push**（擁有者同意全文）。12/1 兩筆交通段定案與附帶事項寫入決策 W–AC；AGENTS.md 的 Transitous 規則同步修訂。Claude 補上、擁有者一併同意的細節：方案各存一份文件（`legOptions`）；連線文件 ID 固定 `<fromPlaceId>_<toPlaceId>`；「平日」為明天起最近的週一至週五（行程時區）、不判斷國定假日；搭法最多 3 種、所需時間取中位數、每次按下最多 2 次請求且同時只 1 個；「其他」方式（渡輪、纜車）另一色；建立回程時若原主要方案為大眾運輸則一併查一次（不自動存）；離線可刪除方案／連線、選主要方案、描線；手動方案可選標籤圖示；4a 的 Rules 一次涵蓋 4b 欄位。
- 2026-12-01：**交通段 5 項細節定案（SPEC 尚未修改，v2.6 時一併寫入）**。依據：Claude 以內建瀏覽器實測 Transitous `/api/v6/plan`（2026-12-07 平日 10:00，慕尼黑、維也納、薩爾斯堡市區與城際共 10 組）；MOTIS OpenAPI 確認 `time` 選填（省略時為現在）、`mode` 必填、`routeColor` 選填。
  1. **查詢條件**（擁有者選 B）：規劃時**不提供時間設定**，按下即查；App 固定查「今天以後最近一個平日、當地時間 10:00–12:00」，結果標示「以平日白天班次估算 · 約每 X 分一班」（同一組搭乘路線在該時段的出發次數換算平均間隔；只有 1 班時標「此時段僅 1 班」）。旅途中另有「**現在出發**」以當下時間查詢。取代 SPEC §7.5「時刻表限制」原有的日別／出發時間選擇、`queryDayType` 與日別不符提示。理由：規劃時行程未定，使用者不知道搭車時間；直接用「現在」查會因台奧時差查到深夜班次。未採用：A（不顯示班距）；Claude 先前提的「預設平日 10:00、可改日別與時間」「依天數日期決定日別」。
  2. **地圖顯示**：
     - **顏色只依交通工具**（擁有者決定不用官方路線色）：火車、地鐵、電車、公車各一固定色，步行灰色，手動方案一色；色值實作時配置、驗收時確認，避開地點標記的天數顏色。實測官方色涵蓋不一：慕尼黑幾乎全有；維也納只有地鐵；薩爾斯堡公車、ÖBB／WESTbahn 火車皆無；MÁV 為近白色 `fefefe`。線型照大方向：草稿虛線、確認方案實線。
     - **每段標路線名稱**（例「U4」「25」「RJX」），放大到一定程度才顯示。
     - **多方案**（擁有者選 B）：每條連線平常只畫一個**主要方案**（預設最先確認者，可改）；點連線展開全部方案並標 A／B／C 與所需時間，可切換主要方案。未採用：A 全部畫出、點選加亮。
     - **篩選**：只畫兩端都顯示在目前檢視的連線；某一天的檢視畫出當天地點（含住宿）間的全部連線；「全部」「候選清單」檢視預設只畫**選取中的地點**的連線，未選取時不畫；開關「顯示所有路線」可暫時全畫，重開 App 回到預設。
     - **時間標籤**：每條畫出的連線在中段標主要方案的「方式圖示＋時間＋距離」（距離照原 SPEC 保留；例「🚌 35 分 · 8.2 km」）；草稿「🚶 約 12 分」、直線「直線 4.2 km」、待查詢「待查詢」；所有檢視皆顯示，重疊時由 MapLibre 自動隱藏。
  3. **清單呈現**：連線**只放在地點詳情**的「交通」區塊，當日清單不顯示連線。區塊列出：對方地點（天數色點，候選為空心灰點）、主要方案方式／時間／距離、方案數，依所需時間由短到長；點一行 → 地圖飛到該連線並展開方案。**連線有方向**（A→B 與 B→A 為不同連線），兩端詳情都列出並以箭頭標示（→／←）；連線提供「**建立回程**」一鍵建立反方向連線並查詢。不另開全行程路線清單（「待查詢清單」視需要於 PR 7 再議）。
  4. **階段 3 細節**：**乘車資訊自動存**（每段路線名稱、方向 `headsign`、上下車站、站數、月台若有；實測各段皆有方向與上車站，月台僅部分有——公車站位、維也納地鐵、慕尼黑電車有，ÖBB 火車多半無）；**票價**為方案上的手動短文字欄位（實測 31 個方案皆無票價資料）；**查末班車**按鈕（需網路）查同方向晚間同搭法的最後一班，存「末班 22:47（依平日班次）」，回程末班在回程連線上查；**時刻表**不另存（規劃看班距，旅途用「現在出發」或 Google Maps 連結）；票種、購票方式、注意事項寫備註。
  5. **PR 4 拆為 4a、4b**（擁有者同意）：**4a 交通段基礎**＝資料結構、Rules 欄位驗證、索引豁免、「從這裡出發 →」建立連線、步行草稿（>5 km 直線、離線「待查詢」）、大眾運輸查詢（平日白天、班距、現在出發）、多方案與主要方案、乘車資訊自動存、地圖顯示（預設色、線型、路線名稱、標籤、篩選）、地點詳情「交通」區塊（方向箭頭、建立回程）、刪除地點連帶刪除連線、重新定位 100 m 提示、Transitous 聯絡方式與資料來源標示。**4b 編修與細節**＝手動描線、步行路線修改、手動修正時間／距離、Google 數值與 Google Maps 連結、票價欄位、查末班車。順序 4a → 4b → 5 → 6 → 7；目前進度遠快於 §10.2（PR 0–3 已於 11/28–11/30 合併），拆分不影響 2 月底目標；若落後，4b 描線類功能與 PR 7 同列優先刪減，離線功能不刪。
  - **PR 4 驗收方式**（擁有者詢問後確認）：大部分項目在電腦 Chrome 開正式站測（桌機版面）；iPhone 主畫面 App 只確認下方面板「交通」區塊操作、小螢幕標籤密度、「現在出發」、飛航模式建立連線後補查。驗收清單分「電腦／iPhone」兩段，寫入 SPEC PR 4a 驗收標準。
- 2026-12-01：**交通段大方向定案（SPEC 尚未修改，v2.6 時一併寫入）**。起因：撰寫 PR 4 指令時，擁有者釐清使用情境——本 App 常用於「景點、行程、路線都還沒有日期」的規劃，例如以巴黎為中心找二三十個一日遊景點，比較相對位置、距離與交通方式並和旅伴討論，連哪些景點排在同一天都未定。規劃分三個階段：零散景點（位置、距離）→ 初步組合（交通方式、時間、路線、途經節點，多條路線同時比較）→ 接近定案（票價、時刻表、乘車資訊、末班車）。出門前會用 AI、Google Maps 交叉查詢，旅途中臨時確認才主要依賴 Transitous。定案內容：
  1. **路線存法**（擁有者選 A）：Firestore Standard 版的陣列不能直接包含陣列，SPEC §5 的 GeoJSON `LineString` 無法寫入。改存編碼折線字串（Transitous 回傳的格式，PR 0 已有解碼程式），各分段各存一段，不重複存整段路線。未採用：B 座標物件清單（約大 5 倍，每個點都會建索引）。
  2. **交通段（連線）只屬於「兩個地點」、不屬於天數**：任兩個地點都能連，包含候選清單的地點；地點換天、移回候選清單、刪除天數都不影響連線，只有刪除地點時一併刪除。重新定位時保留連線，路線起點或終點與地點相距超過 100 m 時提示「路線可能不準，可重新查詢」。原本 Claude 建議的「地點離開那天時刪除交通段」作廢。
  3. **建立方式**：由使用者挑兩點（地點的「從這裡出發 →」→ 選目的地）。未採用：清單相鄰地點之間的按鈕（依賴清單順序，順序一調整就對不上）、App 自動在相鄰地點之間建立連線（難以控制、畫面更亂）。
  4. **步行草稿**：連線建立後，App 自動向 Transitous 查一次步行路線，以虛線顯示，距離為實際步行距離（API 對非大眾運輸路段回傳沿路徑的公尺數）；兩地太遠時（暫定直線超過 5 km）不查，改畫直線虛線並標「直線」；離線建立時畫直線虛線、標「待查詢」，連網後點一下補查（不自動批次查詢）。
  5. **方案**：點路線本身就能確認或變更方案（確認步行、改查大眾運輸、手動）。確認的方案以實線顯示，**同一條連線可同時保留多個方案**（例：紅線轉綠線、黃線直達都保留，旅途中看狀況選）；有任何方案確認後，步行草稿自動隱藏。大眾運輸的查詢結果先暫時畫在地圖上比較，再選定存下；時間可改填 Google 數值（SPEC 原有流程）。
  6. **Transitous 查不到時的手動方案**：在地圖上點選描線（依序點出轉折點，可復原，可標記某點為站點並寫上站名），存成與 Transitous 路線相同的編碼折線格式，標示「手動」。只點起訖兩點就等於直線。描線的折角等呈現細節留到實作時討論。
  7. **步行錯估**（臨時封路、階梯或高低落差、實際不能通行的路，Transitous 依 OSM 資料計算、無即時資訊）：可手動修正時間或距離（標示「手動修正」）；可「修改路線」，以 Transitous 路線為底進入描線模式調整轉折點，距離依新路線重算（標示「手動修改」）；備註寫注意事項。Transitous 的 `via` 參數只接受車站代碼、最多 2 個，不能用來指定步行繞道的經過點。API 另有「無障礙」步行模式（避開階梯），屬新功能，暫不列入。
  - 其他：取消 Claude 提議的「量距離」工具（擁有者認為直線距離對實際旅遊意義不大，且階段 1、2 可合併為直接針對兩個地點規劃路線）；原列的「國定假日日別」議題併入查詢條件一起處理。
- 2026-11-30：**PR #6 合併，PR 3 完成**（擁有者同意由 Claude 合併，merge commit `43785ef`）。Sacher 的預計時間「19:18」為擁有者誤觸 iOS 時間欄，非程式問題。
- 2026-11-30：**PR 3 驗收通過**。修正 1（`91c1826`）Claude 程式審查通過：以隱形元素量測 `env(safe-area-inset-top)`，只加上安全區域與地圖容器實際重疊的高度，無重疊時為 0；其他邊距、`maxZoom: 15`、動畫與飛到單點不變；新增單元測試 2 組（Claude 重跑通過）。擁有者核准只部署 Hosting 後，iPhone 主畫面 App 複驗：「全部」最上方的候選灰點與住宿房屋、「5/7 測試A」的 Sacher 房屋皆完整顯示在狀態列下方 ✅。SPEC §10.1 PR 3 驗收標準全部符合，可合併 PR #6。
- 2026-11-30：**PR 3 iPhone 實機驗收：7 步全部通過，另開修正 1**（iPhone 12 Pro、iOS 27.2.1 主畫面 App，正式站 `e398b1d`）。① 天數：排入已占用日期出現「對調／取消」，未排→已排、已排↔已排對調與移回未排日期皆正確 ✅。② 四種新增：名稱搜尋（Photon 打字建議出現且附署名；正式搜尋有繁中第二行，確認畫面來源「名稱搜尋」不標精度；微調後「（已微調）」並重新反查地址）、用地址建立（查無時出現，`Getreidegasse 9` →「地址定位 · 門牌」）、App 分享短網址（米拉貝爾宮 →「Google Maps 網址（地址定位）· 門牌」＋偏差提示，名稱只預填中文）、Safari 完整網址（Hohensalzburg →「Google Maps 網址」，無提示，名稱取逗號前）皆通過 ✅。③ 名稱預填「薩爾茨堡大教堂 Salzburger Dom」✅（簡轉繁為逐字轉換，非台灣慣用譯名「薩爾斯堡」，符合規格，僅記錄）。④ 住宿：入住日置頂、換飯店日退房最上入住最下、退房日顯示、未排日期不顯示，房屋標記 ✅。⑤ 依天數上色與數字一致、切換天數重設視角、點清單飛到標記並開詳情、點標記捲到清單項目（§3.1 只要求捲動；詳情亦已開啟）、刪除天數對話框寫明地點數、候選灰色無數字標記 ✅。⑥ 飛航模式：新增天數／地點、重新定位、刪除地點呈灰並提示「此功能需要網路」，離線編輯備註顯示「有 1 筆未同步變更」，恢復網路後同步 ✅（觀察：兩個按鈕的提示分別出現在面板兩處，不影響功能）。⑦ 底圖：Pegasusbrunnen z17 顯示、縮小即隱藏；Stephansdom 約 z14.3 仍可見（z15 以上皆顯示）✅。**底圖樣式待確認議題結案**：擁有者以實際地點使用後認為「目前用起來還行」，維持現狀。**🔧 修正 1（擁有者選 A，PR 3 內修）**：自動縮放（`fitBounds`）時最上方標記落在 iPhone 狀態列下方、被系統霧化遮住（「全部」的橘色點、5/7 的 Sacher）。原因：`src/map/TripMarkers.tsx` 上方邊距固定 `min(46, 高度/6)`，未加入 `safe-area-inset-top`，而地圖延伸到狀態列底下。屬 §4「縮放到涵蓋所有地點」未完全達成，不改 SPEC。未採用：B 留到 PR 7（PR 4 加路線後更明顯）。給 Codex 的指令：「PR 3 修正 1：`src/map/TripMarkers.tsx` 的 `fitBounds` 上方邊距要加上地圖容器頂端被安全區域（`env(safe-area-inset-top)`）覆蓋的高度。請以實際量測取得數值（例如暫時插入以 `padding-top: env(safe-area-inset-top)` 設定的隱形元素並讀取計算後高度，或比較地圖容器與安全區域的位置），不要寫死數字；地圖容器沒有延伸到狀態列底下時（例如寬螢幕版面）不要加。其他邊距、`maxZoom: 15`、動畫與飛到單點的行為都不變。補一個單元測試涵蓋邊距計算（有／無安全區域）。完成後跑正式建置與既有 App 測試，只在『實作紀錄』記錄結果；確認 Firebase 目標為 `travel-map-ba5ce` 後，等擁有者核准再只部署 Hosting（Rules 不變）。」
- 2026-11-30：**PR 3（PR #6，最新 `2de5d4f`）部署前審查通過**，可核准 Rules＋Hosting 部署。檢查：`src/` 無直連 Nominatim（只經 Worker）；打字建議只用 Photon（≥3 字、停頓 300 ms、同時一個請求、排除 `highway`）；名稱搜尋不標精度、地址定位才標；短網址每次貼上最多 2 次 Nominatim；名稱預填「中文名 當地名」；地點寫入一律 `updateDoc` 欄位層級並附 `serverTimestamp()`；刪除天數以交易把地點移到候選清單（需網路）；日期衝突以批次寫入（離線可用）；地圖以 `fitBounds`（最大 z15）。Photon 排名：Stephans 第 5→第 1、Viktual 第 2→第 1、Hohensal 第 3→第 2；Mirab 與 Schönbr 仍未進前 5（Photon 自身結果已與 PR 0 不同，決策 R 已預期無法保證，以「按搜尋」引導）。小水體名稱以字詞辨識，少數無相關字詞者仍可能在 z17 前出現（Codex 已在 PR 說明，驗收時看實際影響）。附記：Worker 網址含 Cloudflare 帳號子網域，已隨正式站公開、非密鑰。
- 2026-11-30：**PR 3 任務檔的三個補充細節，擁有者同意**：① 刪除天數時地點移到候選清單；② 候選清單地點以灰色無數字標記、只在「全部」與「候選清單」檢視顯示（①② 寫入 SPEC v2.5 決策 V）；③ iPhone 先用兩段式（收合／展開）下方面板，三段式拖曳面板依 SPEC 留到 PR 7（暫時做法，不改 SPEC）。
- 2026-11-30：**離線造成的日期重複改為事後提示**（擁有者選 D；SPEC v2.4 決策 U）：Codex 在階段 C 前提出 §7.8「日期唯一」與 §8.1「離線可排期」衝突（Rules 無法檢查跨文件唯一，兩台離線裝置可各自排入同一日期）。定案：一般操作依本機資料檢查；同步後重複時允許存在，天數列標示 ⚠️ 並提供「移回未排日期」「改日期」。未採用：A 日期登記文件（改資料結構與 Rules，離線對調易出錯）、B 日期操作限連網（違反 §8.1）、C 暫停。
- 2026-11-30：**PR 3 階段 A、B Claude 審查通過**。A（`d585f31`）：Worker 測試 20/20（Claude 重跑），節流先預約時段、醒來後依實際送出時間再確認間隔；`keep_vars = true` 保留主控台的停用開關。已部署並以正式站 Origin 查 `Salzburger Dom` 回 HTTP 200（Domplatz 1A）→ **Nominatim 未封鎖 Cloudflare，決策 O 的風險解除**。B（`a74c9b7`）：days、places 欄位驗證符合 §5，含日曆日期有效性、住宿 `dayId == null` 且退房不早於入住、`updatedAt == request.time`；Emulator 20 組通過；正式 Rules 尚未部署（與 Hosting 一起，待擁有者核准）。小建議（不阻擋）：Worker 的 `q` 無長度上限、`stayMinutes` 無上限。
- 2026-11-30：**底圖樣式兩點先修**（擁有者選 A）：① 維也納 z15 顯示 Stephansdom（調整主教堂類 rank 門檻或 minzoom，不多出一般教堂）；② 小水體名稱延後到 z17。只改 `src/map/style-config.ts`，屬 §4.1 範圍內的調整，不改 SPEC。整體樣式於 PR 3 驗收時檢視。未採用：B 先不修、驗收時一起看。
- 2026-11-30：**PR 3 任務檔完成**（`docs/tasks/pr3.md`）：階段 A Worker 的 Nominatim 代理（部署後先實測 Cloudflare 是否被封鎖）→ B Rules 欄位驗證 → C 天數 → D 新增地點 → E 清單／詳情／編輯 → F 地圖與樣式微調。
- 2026-11-30：**完整網址的名稱切分**（擁有者同意；SPEC v2.3 決策 T）：`/place/` 段以第一個逗號切分，前段預填名稱、後段作為確認畫面的地址（不另查 Nominatim）；必要時再套用中英交界規則。已向擁有者說明：以 Google Maps 網址新增時名稱只有中文，不自動加當地名稱（只有名稱搜尋會預填「中文名 當地名」）。
- 2026-11-30：**短網址名稱 / 地址切分定案**（擁有者同意；SPEC v2.2 決策 S）：以中文與拉丁字母交界切分，無交界時以德文街名字尾判斷；無地址地點（例：「奧地利哈爾施塔特」）去除國名後以原文、再以簡體搜尋，每次貼上仍最多 2 次 Nominatim 請求；PR 0 實例寫成自動測試；地址點與 Google 座標的 50–130 m 差距以「微調位置」處理。前提：擁有者 iPhone 的 Google Maps 維持中文（未採用改英文）。
- 2026-11-30：**打字建議多取再排序**（擁有者選 A；SPEC v2.1 決策 R）：Photon 每次取 10 筆、請求中排除街道，App 依類型重排（景點→車站→其他→廣場與區域）後顯示前 5 筆；清單最後一行「沒看到？按搜尋看完整結果」改走 Nominatim。請求次數不變。改善程度無法保證（目標不在前 10 筆時無效），PR 3 以 PR 0 第 10 項的 5 組部分名稱比較前後排名。未採用：B 只加提示、C 只顯示景點（車站找不到）。
- 2026-11-30：**地圖顯示範圍規則**（擁有者同意；SPEC v2.0 決策 Q）：擁有者詢問「目前地圖畫面」如何決定時，Claude 發現 SPEC 未規定開啟位置（PR 1 骨架固定在薩爾斯堡 z15）。定案：不使用手機定位；有地點時縮放到涵蓋目前天數的所有地點（含住宿），切換天數時重新縮放；沒有地點時顯示世界全圖；使用者拖動後以其畫面為準直到切換天數；新增或點選地點時飛到該點。
- 2026-11-30：**搜尋結果呈現定案**（SPEC v2.0 決策 P）：擁有者要求同時顯示當地語言與繁體中文（只顯示當地語言無法與中文母語旅伴溝通，只顯示中文無法對照當地路牌）。做法：Nominatim 固定 `accept-language=de,en`＋`namedetails=1`，中文名依 `name:zh-Hant`→`zh-TW`→`zh` 取並簡轉繁；清單兩行顯示；建立時名稱預填「中文名 當地名」，存單一 `name` 欄位（擁有者選 A，不新增欄位）。Nominatim 偏向目前地圖畫面（`viewbox`＋`bounded=0`，不排除畫面外）；座標 20 m 內合併、同一 OSM 物件只列一次、最多 5 筆；精度標示與警告只用於地址定位，名稱搜尋只顯示類型。限制：小景點常無中文名稱，需自行補上。
- 2026-11-30：**Nominatim 改經 Cloudflare Worker 代理**（擁有者選 B；SPEC v1.9 決策 O）。Claude 重新查證 OSMF 政策：每秒 1 次以整個 App 計；另要求 App 能依 OSMF 要求隨時切換服務、且不需更新軟體；建議架設代理並快取。做法：沿用 `travel-map-shortlink` Worker 新增 `search`、`reverse` 路由；Durable Object 統一節流（間隔 1.1 秒、排隊逾 5 秒回忙碌）；共用快取 30 天；每日上限 1,000 次；Worker 環境變數控制啟用與上游端點；前端不可退回直連。Durable Object 已確認可用於 Workers 免費方案（超額只會失敗、不收費）。風險：Nominatim 可能封鎖 Cloudflare IP，PR 3 第一步實測。未採用：A 維持直連（無法保證合計、停用需重新部署）、C 直連加遠端開關（仍無法保證合計）。
- 2026-11-30：**PR #4 合併，PR 2 完成**。GitHub 帳號事件：2026-11-28 GitHub 偵測可疑登入、強制重設密碼並標記帳號（flagged），Claude 與 Codex 的授權全數失效（git 403／401），收尾 commit 暫存於專案文件；擁有者重設密碼、啟用 2FA、檢查安全紀錄與主機掃描後，以申訴工單 #5071926 申請，11/30 恢復。預防：登入 GitHub 時避免 VPN 跨國節點、保存 2FA 恢復碼、主機定期完整掃描、token 採單一 repo 且有期限的 fine-grained token；之後 push 失敗時，Claude 一律先把變更存入專案文件，避免進度卡在單一對話。
- 2026-11-29：**PR 2 驗收通過**。SPEC §10.1 PR 2 標準逐項：Rules Emulator 15 組 ✅（含決策 N 各項）；非成員無法讀取 ✅（Rules＋iPhone Safari 以非成員開行程網址）；旅伴以邀請加入 ✅（iPhone 主畫面 App 匿名加入，名單「邀請碼・今天」）；iPhone `web.app` 三種登入 ✅——redirect（擁有者）、popup（第二帳號，出現選帳號頁）、匿名以 redirect 連結 Google 後保留成員資格（第三帳號，名單改為「Google」），皆冷啟動後保持。PR 0 遺留議題 `select_account` 與剪貼簿錯誤訊息位置已於 PR 2 處理，自待確認議題移除。測試中觀察：Google 帳號一旦在本 App 登入或連結就會綁定一個身分，旅伴換用已綁定的帳號會出現「已綁定其他身分」（正確行為）。
- 2026-11-29：**PR 2 iPhone 第 4 步改判通過，「修正 2」調查取消**：失敗原因是測試時貼了另一條較早的邀請連結（行程 ID 與「測試行程」不同），非程式問題；用行程設定「顯示連結」複製正確連結後，匿名旅伴加入成功。
- 2026-11-28：**PR 2 iPhone 實測第 4 步失敗，暫停實測**：正式環境匿名旅伴以有效邀請加入被拒（`permission-denied`），擁有者端確認成員仍 1 人、邀請仍在；同畫面第二次按仍失敗，排除匿名登入時間差。交 Codex 調查（修正 2），先確認生效 Rules 版本，再於 Windows 正式環境重現，必要時以正式資料結構在 Emulator 執行 App 的 `joinTrip` 並看 Rules 覆蓋報告。
- 2026-11-28：**PR 2 修正 1 的 Rules 複審通過**（commit `8d41f6a`）：`validInvite` 加上 `!existsAfter`、加入者只能在同一批次刪除自己使用的邀請、邀請 `createdAt` 容許快 5 分鐘；Emulator 15 組通過，含不帶邀請碼、未刪邀請、重用、被移除者重新加入、同碼與異碼並行。Codex 未對舊版 Rules 執行重現測試（任務檔第 1 步），新測試已直接涵蓋該攻擊路徑，Claude 接受此差異。可核准部署。
- 2026-11-28：**PR 2 Rules 審查：部署暫停，邀請改為一人一個、用過即失效**（擁有者選 B；SPEC v1.8 決策 N）。發現：加入時 Rules 只檢查 `next.lastJoinCode`，加入者不寫此欄位即沿用上一位旅伴的有效邀請碼，不需要知道邀請碼就能加入（被移除者、拿過舊連結或看過行程網址的人皆可）。修法：加入與刪除邀請在同一批次，Rules 以 `existsAfter` 確認邀請已刪除。未採用：A 邀請可重複使用、另記每位成員的邀請碼（被移除者在有效期內仍可回來，轉傳的連結人人可用）。另修小問題：邀請 `createdAt` 容許比伺服器快 5 分鐘（手機時鐘誤差）。其餘 Rules 項目審查通過。Claude 環境無法下載 Firestore Emulator，本次為靜態審查；Codex 先寫重現測試確認漏洞。
- 2026-11-28：**PR 1 驗收通過**（PR #3）：iPhone 加入主畫面成功、首次開啟約 1–2 秒（§11 目標 < 3 秒）；6 張截圖對照 §4.1 逐項符合；Service Worker 預先快取 20 筆、2.35 MB（Brotli 傳輸 0.76 MB），線上圖磚不進快取；三方署名顯示。**樣式由擁有者先接受現狀**，PR 3 有實際地點後再檢視（見待確認議題）；SPEC §10.1「確認樣式後才進入 PR 2」以此視為滿足。PR 1 部署已取代 PR 0 spike 頁面，Hosting 上的 `/tiles/*.pmtiles` 已移除（三個網址回 404）。
- 2026-11-28：**成員名單的「最後上線時間」改為自動記錄**（擁有者選 A）：trips 新增 `memberLastSeen: { [uid]: timestamp }`（§5 原無此欄位），成員有網路時開啟行程，距上次超過 24 小時才寫一次；Rules 只允許改自己那筆且值須為伺服器時間。用途：旅伴換手機重新加入時，辨識可移除的舊身分。未採用：只記加入日期（無法分辨舊身分是否仍在使用）。依擁有者指示不另改 SPEC，記於本檔與 `docs/tasks/pr2.md`。
- 2026-11-28：**匿名身分升級為 Google 後，`memberAuth` 改為 `'google'`**（擁有者選 A）。Rules 只允許成員把自己的值由 `'code'` 改為 `'google'`，且須為 Google 登入；附 Emulator 測試。未採用：維持 `'code'`（名單與實際登入方式不符）。
- 2026-11-28：**擁有者要求大幅提速，不改 SPEC**。SPEC §10.1、§10.2 維持原樣（PR 不合併，樣式確認後才進入 PR 2）。提速做法：等待擁有者實測或確認時，Claude 先備妥下一個 PR 的指令；各 PR 的待確認議題提前討論定案；能在 Windows 自動測的交給 Codex，iPhone 實測集中一次。
- 2026-11-28：PR 1 分支 `pr1-skeleton`。Codex 指令改為由 Claude 直接寫入 `docs/tasks/pr1.md` 並 push，擁有者只需貼一句短指令給 Codex。PR 1 字型改為只預先快取拉丁文字區段（spike 預先快取全部 768 個字型檔、約 104.6 MB，會耗盡 Hosting 每日傳輸額度）。
- 2026-11-28：**Browser API key 已設 HTTP referrer 限制**（SPEC §6.1 第一道防線；擁有者 2026-11-28 00:25 前設定）：只允許 `https://travel-map-ba5ce.web.app/*`、`https://travel-map-ba5ce.firebaseapp.com/*`、`http://localhost:5173/*`，API 限制未改。Claude 驗證：從 `https://example.com` 呼叫回 HTTP 403 `API_KEY_HTTP_REFERRER_BLOCKED`；從正式站呼叫被接受（以無效 token 測試回 400 `INVALID_ID_TOKEN`，未建立任何資料）。
- 2026-11-27：**PR 0 結束時 Firestore Rules 改回全部拒絕**，到 PR 2 再部署正式 Rules（PR 1 不使用 Firestore）。擁有者要求**測試資料由 AI 全部刪除**：Codex 先列出 `travel-map-ba5ce` `(default)` 資料庫的所有集合與文件數（皆為 PR 0 虛構測試資料與測試照片），擁有者核准後刪除，並確認為空。Firebase Authentication 的測試身分不在此範圍。
- 2026-11-27：**「新增行程」限擁有者本人的 Google 帳號**（落實 SPEC §2「不對外開放」，避免陌生 Google 帳號建立行程、占用 Firestore 免費額度）。範圍只有「建立新的空行程」一個動作；成員在行程內的檢視、編輯地點／天數／交通段、照片、準備離線、改名皆不受影響；邀請、移除成員、封存、刪除行程本來就限擁有者。Rules 以擁有者 UID 允許名單實作（不使用 email，公開 repo 不含個人資料），日後可加入其他 UID。PR 2 實作並附 Emulator 測試。已寫入 SPEC v1.7（決策 M，§6）。
- 2026-11-27：**正式版 authDomain 採 `travel-map-ba5ce.web.app`**（與 App 網址相同），登入以 redirect 為主（PR 0 第 2 項 iPhone 實測通過；`firebaseapp.com`＋redirect 在第 11 項收不到結果）。主畫面 App 與邀請連結一律使用 `web.app` 網址。`web.app`＋popup 與匿名連結 Google 的 redirect 流程列入 PR 2 驗收。擁有者操作不受影響。已寫入 SPEC v1.7（決策 L，§6.3）。
- 2026-11-26：第 10 項的建議品質改由 Codex 在 Windows 測試，擁有者只在 iPhone 做簡單確認（SPEC 第 10 項未要求實機；減少擁有者測試負擔）。
- 2026-11-26：擁有者接受第 9 項有條件通過；無地址地點與多字街名切分的改善留到 PR 3。
- 2026-11-26：第 9 項採方案 A（SPEC v1.6 決策 J）：iPhone App 分享的短網址展開後只有名稱與地址，取地址以 Nominatim 定位；不再嘗試從 Worker 取得 Google 座標（Google 封鎖 Cloudflare，換主機長期不可靠）。未採用：B 換主機再轉址（可能再被封鎖）、C 只收 Safari 繞路的完整網址（每點多 3–4 步）。
- 2026-11-26：位置確認畫面加入「微調位置」（決策 K）：準星固定於中央、拖動地圖；圖釘與已存標記仍不可拖曳。擁有者提出地址定位精度較低時需要修正手段，採準星式而非恢復拖曳圖釘（避免誤觸、手指遮擋）。
- 2026-11-26：SPEC 在 PR 期間也由 Claude 直接 push 到工作分支（不再由擁有者 commit），PR 合併時一併進 `main`。
- 2026-11-26：交接流程修正。原因：專案知識只同步 `main`，PR 0 期間一直是舊版；STATUS 由 Claude 撰寫、擁有者轉交 Codex 寫入，曾因指令不清而沒有寫進 repo；Claude 開新對話時先搜尋舊對話，誤判進度。改為：repo 為唯一依據，Claude 開場直接讀 repo，STATUS 除「實作紀錄」外由 Claude 直接 push。對話切分頻率維持不變（擁有者考量長對話的 token 效率與回覆品質）。
- 2026-11-26：第 9 項 Worker 改為「轉址目的地已是完整 Maps 網址即回傳，不再請求」。原因：Google 對 Cloudflare 出口 IP 讀取 `www.google.com/maps` 回傳 `/sorry/` 封鎖頁；`maps.app.goo.gl` 轉址本身未被封鎖。不需改規格。
- 2026-11-26：接受短網址解析的長期風險（本 App 為長期多次使用，`maps.app.goo.gl` 未來也可能封鎖 Cloudflare）。設計原則：失效時明確顯示；可改走 Safari 繞路（Google Maps App 分享 →「以 Safari 開啟」→ 網頁版再分享，擁有者已在 iPhone 確認可取得含 `!3d!4d` 的完整網址）或名稱／地址搜尋；解析服務保持可替換（其他免費主機或 iPhone 捷徑「展開 URL」）。目前不加入捷徑測試。
- 2026-11-25：第 6 項維持瀏覽器直連 Nominatim 與本機節流（單一裝置測試即符合政策）；跨裝置節流列為 PR 3 前的規格議題。
- 2026-11-25：PR 0 測試順序調整（方案 A）：iPhone 上只有一個主畫面 App，在其中登入 Google 會取代第 11 項的匿名身分，使兩天重測失效。因此第 2、3、7 項的 iPhone 實測移到 11/27 第 11 項重測之後；11/27 前先做不需登入的第 5、6、9、10 項。擁有者要求推進速度不放慢，第 2、3、7 項的實作與主機驗證照常先進行。
- 2026-11-25：第 11 項由擁有者一人分飾兩角：擁有者用 Windows Chrome，旅伴用 iPhone 主畫面 App（匿名身分）。
- 2026-11-25：spike 的 `spikeUsers` 測試區收緊為僅 Google 帳號本人可寫入、照片 ID 限 0–4，避免匿名身分灌入資料。
- 2026-11-25：停用 spike 中從 Hosting 遠端逐段讀取 `.pmtiles` 的模式，只保留整檔下載後本機讀取，避免 Range 不支援時耗盡 Hosting 每日傳輸額度。
- 2026-11-25：Codex 遇額度上限後，改用 GPT-6.2 Sol（高）繼續 PR 0。
- 2026-11-24：第 4 項不接受「只記錄德國側缺圖」，改為在 PR 0 先驗證奧地利＋巴伐利亞合併打包（已通過）；spike 以 Osmosis 0.49.2 合併。
- 2026-11-24：Firestore 位置選定 `asia-east1`（規劃期多在台灣，旅途中由離線快取補足）。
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

- 2026-11-25：第 11 項在 iPhone 12 Pro（實際 iOS 27.0.1）以主畫面 App 匿名加入，同日冷啟動後 Firestore 仍確認為同一位成員。有條件通過，待 2026-11-27 13:46 台北時間之後重測，再做 popup／redirect 連結 Google。為保留匿名身分，調整為先測第 5、6、9、10 項，第 2、3、7 項的 iPhone Google 登入等第 11 項重測完成後再做。[實測紀錄](spike-report.md#11-邀請碼加入)

- 2026-11-25：完成第 5、6、9、10 項測試頁與操作步驟。Windows Chrome 完成本機操作、路徑繪製、節流、快取與 Worker handler 驗證。Transitous、Nominatim、Photon 的少量正式查詢確認 CORS 可讀，短網址六項單元測試通過。第 6 項維持擁有者單一裝置直連，跨裝置節流留待 PR 3 前討論。待一次核准 Hosting 與 `travel-map-shortlink` Worker 部署，四項 iPhone 實測仍未測。[技術驗證報告](spike-report.md)

- 2026-11-25：依擁有者核准發布第 5、6、9、10 項。Firebase Hosting 在確認 `travel-map-ba5ce` 後發布，四頁可開啟，Service Worker 的 783 筆預快取中有 0 筆 PMTiles。擁有者重新授權 Wrangler 後，確認既有 3 個 Workers 無同名，發布 `travel-map-shortlink`。Worker 允許 Hosting 來源，拒絕其他來源及非 Google 網址。慕尼黑奧林匹克公園和維也納博物館的公開短網址在線上 Worker 均回傳 HTTP 502，同兩筆在 Windows 的相同處理程式皆能完成 302 → 200，使用模擬上游回應的本機 Workers 執行環境也能成功解析。第 9 項雲端實際轉址未通過，根因待查，iPhone 尚未測。[Hosting](https://travel-map-ba5ce.web.app/) · [Worker](https://travel-map-shortlink.viatharos.workers.dev/)

- 2026-11-25：第 9 項用 Wrangler Tail 各測一筆公開地標短網址。慕尼黑奧林匹克公園為 `maps.app.goo.gl` → 302 `www.google.com/maps/place/…` → 302 `www.google.com/sorry/index`。維也納博物館為 `maps.app.goo.gl` → 302 `www.google.at/maps/place/…` → 302 `www.google.com/sorry/index`。兩筆皆因封鎖頁不在允許範圍而觸發 `Invalid redirect target`，Worker 回 HTTP 502。依擁有者指示保留原解析邏輯，移除暫時診斷後已重新部署，六項既有單元測試全部通過。第 9 項雲端實際轉址未通過，iPhone 尚未測。

- 2026-11-26：第 9 項修正 Worker，遇到通過驗證的 Google Maps 完整網址時直接回傳。八項單元測試全數通過，`/sorry/` 目標仍回 HTTP 502。確認帳號內只有一個同名 Worker 後更新 `travel-map-shortlink`。Windows Chrome 從正式頁面用兩筆公開地標短網址皆取得 HTTP 200，顯示名稱及 `!3d…!4d…` 座標，另驗證 `@lat,lng` 備用解析。五筆 iPhone 短網址仍待實測。[第 9 項報告](spike-report.md#9-google-maps-短網址)

- 2026-11-26：第 2 項完成 popup、redirect 與兩個 `authDomain` 的切換。Windows Chrome 搭配 Auth Emulator 跑通四種組合及關頁重開後的 UID 比對。正式 Google 與 iPhone 主畫面仍待實測。[第 2 項報告](spike-report.md#2-主畫面-google-登入)

- 2026-11-26：第 3 項完成 IndexedDB 持久快取與備註欄位更新。Windows Chrome 搭配 Emulator 確認離線關頁重開能讀取、離線更新進入待同步，回線後第二個獨立情境收到新值。31 項 Rules 測試全數通過，iPhone 飛航模式仍待實測。[第 3 項報告](spike-report.md#3-firestore-離線快取)

- 2026-11-26：第 7 項完成照片 JPEG 壓縮、EXIF 檢查及 Firestore Bytes 讀回。Windows Chrome 將含合成 EXIF 的 JPEG 從 2,476,868 bytes 壓至 253,928 bytes，讀回內容一致、重新載入後可顯示。iPhone 選取及解碼原生 HEIC 仍待實測。[第 7 項報告](spike-report.md#7-照片處理)

- 2026-11-26：依擁有者核准將第 2、3、7 項發布到 `travel-map-ba5ce` 的 Firebase Hosting。正式站首頁、程式、Service Worker 與地圖清單和本機建置逐位元組一致。783 筆預快取中有 0 筆 PMTiles。iPhone 上的 Google 登入仍等第 11 項匿名重測與 Google 連結完成後再做。[操作手冊](../spike/README.md)

- 2026-11-26：第 9 項依 SPEC v1.6 決策 J 完成 `q` 座標、Nominatim 地址與全文備援、Google 座標距離比對和本機紀錄。Windows Chrome 驗證跨分頁共用節流與快取、重開及清除紀錄，海爾布倫宮實際地址取得門牌級結果，13 項單元測試全數通過。已依核准發布至 Firebase Hosting 並比對正式站資源，iPhone 重測待填。[第 9 項報告](spike-report.md#9-google-maps-短網址)

- 2026-11-26：第 10 項在 Windows Chrome 依指定中心依序各查一次 Photon，共五筆，最短間隔 2.074 秒。全部 HTTP 200 且可跨來源讀取。四筆建議含目標地標，`Schönbr` 未回傳美泉宮。已記錄各筆排名、名稱及類型，iPhone 待擁有者簡單確認。[第 10 項報告](spike-report.md#10-photon-打字建議)

- 2026-11-27：第 8 項完成第一階段。官方文件確認無帳單帳戶可用 reCAPTCHA Enterprise Essentials，組織每月 10,000 次免費評估，超額回 429。已加上空 site key 略過的初始化與收尾操作步驟，Windows 建置、Chrome 開關驗證與 13 項既有單元測試通過。另依擁有者確認補寫第 5、6 項 iPhone 通過及第 9 項有條件通過的結果。本次未部署，實際金鑰與強制驗證待收尾。[技術驗證報告](spike-report.md)

- 2026-11-27：第 8 項已在 spike 設定擁有者提供的 reCAPTCHA Enterprise 公開 site key。Windows 建置通過並確認產物含金鑰，13 項短網址單元測試及 31 項 Firestore Emulator Rules 測試全數通過。等擁有者通知第 11 項匿名重測完成後，再申請 Hosting 部署核准。

- 2026-11-27：第 11 項匿名重測完成後，依擁有者核准將含第 8 項公開 site key 的版本發布到 `travel-map-ba5ce` Firebase Hosting。正式站首頁、程式、Service Worker、地圖清單與已驗證的本機建置逐位元組一致，預快取無 PMTiles。這次僅發布 Hosting，Firestore 強制驗證維持關閉，App Check 實際請求與指標待觀察。

- 2026-11-27：依 iPhone 實測，在第 2、11 項的所有 Google 登入與連結流程加上 `prompt=select_account`，讓使用者可選擇測試帳號。Windows 建置、13 項短網址測試及 31 項 Firestore Emulator Rules 測試全數通過。已依核准僅發布 Firebase Hosting，正式站程式及 Service Worker 與本機建置一致。Firestore 強制驗證仍關閉，iPhone 選帳號待確認。

- 2026-11-27：第 7 項補上輸入 JPEG／HEIC 與剝除前的 Canvas JPEG 的 EXIF 欄位診斷。編碼後先移除 APP1、APP13，保留 APP0、ICC 色彩描述與影像資料，再檢查大小及上傳。Windows 建置、5 項照片單元測試、13 項短網址、31 項 Firestore Emulator Rules 與 Chrome 模擬皆通過。已依核准僅發布 Hosting 並核對正式資源，Firestore 強制驗證仍關閉，iPhone 兩種選檔路徑待重測。[第 7 項報告](spike-report.md#7-照片處理)

- 2026-11-28：PR 0 結案清理完成。確認 App Check site key 與 `pr0-spike` 一致、工作樹乾淨、5173 無監聽且無 Vite 程序。依本檔進度表更新 11 項驗證結果、正式版登入網域與後續議題。全部拒絕的 Firestore Rules 通過 3 組 Emulator 測試，於台北時間 00:46:37 成功編譯並部署到 `travel-map-ba5ce`。`(default)` 盤點共 4 個集合、4 份虛構測試文件，含測試照片。經擁有者核准後於 09:53:57 刪除，09:56:04 以同一方法複查為 0 個集合、0 份文件。[PR 0 結案報告](spike-report.md#pr-0-結案)

- 2026-11-28：PR 1 階段 A 完成。正式程式骨架設於 repo 根目錄，開發與預覽固定使用 5173，新增開發及部署說明。根目錄建置與兩項骨架測試通過。

- 2026-11-28：PR 1 階段 B 完成。以 Positron 建立可更換向量來源的樣式，集中 §4.1 圖層參數，改用本站字型與 sprite，加入全螢幕地圖、薩爾斯堡預設視角、網址縮放定位及三方署名。本機資產準備、建置與 MapLibre 樣式規格檢查通過。

- 2026-11-28：PR 1 階段 C 完成。加入繁體中文獨立視窗 manifest、iOS 主畫面圖示與自動更新。正式建置預快取 20 筆（2,353,600 bytes），含 9 筆拉丁字型及 4 筆 sprite。其餘本站字型由 CacheFirst 快取，上限 32 筆。建置與產出清單檢查通過。

- 2026-11-28：PR 1 階段 D 的部署前驗證完成。根目錄建置和六項測試通過。Chrome 擷取薩爾斯堡與維也納各 z13、z15、z17 的六張截圖，並驗證舊 Workbox 快取清理、離線外殼、三方署名及圖磚直連。最終建置的預快取為 20 筆（2,353,691 bytes）。Firebase CLI 已核對專案為 `travel-map-ba5ce`，等擁有者核准部署。[六張截圖](screenshots/pr1/)

- 2026-11-28：PR 1 階段 D 完成。依擁有者核准將 `8ae8ed6` 的建置發布至 `travel-map-ba5ce` Firebase Hosting。首頁、SPA 回退頁、Service Worker 與 20 筆預快取資產與本機建置一致，三個 PR 0 PMTiles 網址皆回傳 404。預快取原始大小 2,353,691 bytes，Hosting 實測 Brotli 回應本文合計 764,160 bytes。Chrome 已驗證正式底圖與 Service Worker，iPhone 實測及樣式確認待擁有者驗收。[正式站](https://travel-map-ba5ce.web.app/)

- 2026-11-28：PR 2 階段 A 完成。正式站使用同站 `web.app` Auth 網域、reCAPTCHA Enterprise 自動刷新、IndexedDB 登入持久化與 Firestore 多分頁持久快取。本機開發與預覽使用 `demo-travel-map` 的 Auth／Firestore Emulator。正式建置及既有六項測試通過。

- 2026-11-28：PR 2 階段 B 已接上 Google redirect 登入、備用 popup、匿名連結 Google、成員加入方式同步及設定頁登出警告。Windows Chrome 使用本機 Auth Emulator，兩種登入都能在關頁重開後保留模擬帳號並登出。正式建置與六項既有測試通過；匿名連結後的名單同步仍待階段 C、D 整合驗證，iPhone 三項登入流程待實測。

- 2026-11-28：PR 2 階段 C 完成。已依 §5 定義全部資料型別，正式 Rules 限擁有者（UID 末四碼 `FcO2`）以 Google 建立行程。Firestore Emulator 的 11 組測試全數通過，含非成員讀取、成員編輯、封存子集合、七天邀請、並行加入的三人上限、移除、最後上線與 Google 升級。建置通過。

- 2026-11-28：PR 2 階段 D 完成部署前驗證。新增行程列表、行程設定、邀請與成員管理。最終建置、六項既有測試、11 組 Firestore Emulator 測試通過。Windows Chrome 以獨立身分驗證建立／編輯／刪除、分享與撤銷、剪貼簿失敗後手動加入、Google 加入、匿名 redirect 升級後兩個行程同步並重開、移除後禁止讀取，以及最近一次上線距今超過 24 小時才更新。刪除後已核對行程及邀請均不存在。Firebase CLI 確認目標為 `travel-map-ba5ce`；正式部署待擁有者核准，iPhone 實機待驗收。

- 2026-11-28：PR 2 修正 1 已依 SPEC v1.8 決策 N 將加入行程與消耗單次邀請改為同一批次，邀請建立時間可容許手機快 5 分鐘。修正前驗證到合法加入後邀請仍存在，舊版省略邀請碼的越權情境僅經靜態審查。修正後建置、6 項一般測試與 15 組 Rules Emulator 測試通過。Windows Chrome 三個獨立身分確認 A 加入後邀請從清單消失、B 重用被拒、移除 A 後 A 重用也被拒，兩人都收到索取新邀請的提示。待 Claude 複審 Rules，尚未部署。

- 2026-11-28：PR 2 已依擁有者核准發布至 `travel-map-ba5ce` 的 Firestore Rules 與 Hosting。部署分支版本為 `5d4df84`，與 Claude 複審通過的 `8d41f6a` 僅有進度文件差異。發布前建置、6 項一般測試與 15 組 Rules Emulator 測試全部通過。Firebase CLI 確認 Rules 編譯及發布成功、Hosting 新版生效。正式站首頁、帳號設定與邀請入口、Service Worker、Workbox 及 22 筆預快取資產皆與本機建置逐位元組相符。待擁有者依 [PR #4](https://github.com/Teimmersche-code/travel-map/pull/4) 完成 iPhone 五步實測。[正式站](https://travel-map-ba5ce.web.app/)

- 2026-11-30：PR 3 階段 A 已完成本機實作。正式 `worker/` 沿用短網址解析，新增 Nominatim 搜尋與反查、全域 SQLite Durable Object 節流、30 天快取、UTC 每日上限與遠端設定。Worker 測試 20/20、App 測試 6/6 與正式建置通過。本機 workerd 以模擬上游驗證 RPC 與 SQLite，4 個請求共送出 2 次，其餘共用結果。待擁有者核准部署前檢查與 Worker 部署，再以正式站 Origin 查詢 `Salzburger Dom`；該項通過後才進入階段 B。

- 2026-11-30：PR 3 階段 A 已通過。核對帳號內 4 個 Workers 與既有目標後，依擁有者核准在 `worker/` 以 Wrangler 4.168.0 部署 `d585f31` 至 `travel-map-shortlink`，版本 ID 為 `27d00fc4-7d79-4937-98a3-6f8dd1b1c74b`。部署後帶正式站 Origin 經 Worker 查詢一次 `Salzburger Dom`，HTTP 200、CORS 允許正式站，傳回 Domplatz 1A 的同名地標（47.7978459, 13.0466232）。

- 2026-11-30：PR 3 階段 B 已完成本機驗證。Rules 檢查天數、地點、住宿日期、連結及最後更新者／伺服器時間。長度上限為天數標題 100、地點名稱 200、備註 5,000、營業時間 1,000、票價 500、連結標籤 100、網址 2,048，最多 20 筆連結。Emulator 的 20 組測試全數通過（含 PR 2 的 15 組與逐一驗證 20 個連結位置）。正式 Rules 待 PR 3 部署。日期占用由 App 處理。

- 2026-11-30：PR 3 階段 C 完成天數建立、編輯、日期排入／對調／清除及刪除。刪除前確認受影響地點數，並在同一 Firestore 批次移到候選清單。依決策 U 保留同步後的重複日期，各項標示 ⚠️ 並提供改期或移回未排日期。12 色調色盤依現用顏色自動挑選。正式建置與 7 項 App 測試通過。

- 2026-11-30：PR 3 階段 D 完成地點新增、Photon 建議、Worker 正式搜尋與反查、Google Maps 網址判讀、地址與座標備援，以及共用位置確認、準星微調與表單。簡繁轉換延後載入（gzip 518.80 kB）。正式建置、11 項 App 測試與 20 項 Worker 測試通過。

- 2026-11-30：PR 3 階段 E 完成依天數分組的地點清單、跨日住宿與換飯店排序、地點詳情、欄位層級編輯／移動／重新定位／刪除，以及拖曳排序與上移／下移。iPhone 下方面板可收合或展開。正式建置與 13 項 App 測試通過。

- 2026-11-30：PR 3 階段 F 完成代表色與順序標記、住宿房屋、候選灰色無數字標記、地圖視角及清單連動。Chrome 實測兩城主教堂於 z15 顯示，噴泉／小水池延至 z17，另存 8 張對照與 1 張色票。Photon 五組新舊流程皆 HTTP 200。Chrome 搭配 Emulator 通過四種新增、位置微調、日期警示、排序、離線編輯同步、刪除天數移動地點及標記連動。正式建置、App 13 項、Worker 20 項、Rules Emulator 20 項通過。Firebase 目標確認為 `travel-map-ba5ce`，Rules 與 Hosting 等候擁有者核准。

- 2026-11-30：PR 3 依擁有者核准，已將 `pr3-places` 的 `e398b1d` 部署至 `travel-map-ba5ce` 的 Firestore Rules 與 Hosting。該版與 `2de5d4f` 的差異為 STATUS。部署前正式建置、App 13 項、Worker 20 項與 Rules Emulator 20 項全數通過。Firebase 確認 Rules 編譯與發布成功、Hosting 新版已生效。正式站六個入口、25 個預快取項目、Service Worker、Workbox 與按需載入的簡繁轉換資產逐位元組符合本機建置。iPhone 主畫面 App 與飛航模式實測待擁有者依 [PR #6](https://github.com/Teimmersche-code/travel-map/pull/6) 的七步驗收。[正式站](https://travel-map-ba5ce.web.app/)

- 2026-11-30：PR 3 修正 1 調整多個地點自動縮放的上方邊距。以 `env(safe-area-inset-top)` 量測上方安全區域，只將與地圖容器實際重疊的高度加到原邊距。其他邊距、最高 zoom 15、動畫與前往單一地點的行為沿用原設定。正式建置與 15 項 App 測試通過。Windows Chrome 以模擬安全區域確認四種重疊情形的 `fitBounds` 邊距與標記位置。已核對 Firebase 專案及 Hosting 站點皆為 `travel-map-ba5ce`，待擁有者核准僅部署 Hosting，之後在 iPhone 主畫面 App 複驗。

- 2026-12-01：PR 4a 階段 A 通過。Windows Node `fetch` 對 Transitous 正式 `/api/v6/plan` 依序查詢 4 次，皆 HTTP 200。只查步行（`transitModes=`、`directModes=WALK`、`maxDirectTime=7200`）時，米拉貝爾宮至城堡、至海爾布倫宮各在 `direct` 回傳 1 條 WALK，分別為 1,846 m／1,548 秒與 5,553 m／4,619 秒，`itineraries` 皆為空。只查大眾運輸（`directModes=`、`transitModes=TRANSIT`、`time=2026-12-02T09:00:00Z`、`searchWindow=7200`、`timetableView=true`）時，薩爾斯堡中央車站至海爾布倫宮第一頁 14 筆，其中當地 10:00–12:00 內 13 筆，下一筆 12:02；慕尼黑中央車站至薩爾斯堡中央車站第一頁 7 筆，時段內 6 筆，下一筆 12:06。兩組皆涵蓋完整時段，有下一頁游標，無須補頁。步行分段有 `distance`；全部乘車分段都沒有該欄位，都附有非空的 precision 6 折線，可解碼計算距離。實見 WALK → walk、BUS → bus、SUBWAY → metro、REGIONAL_RAIL／LONG_DISTANCE／HIGHSPEED_RAIL → train。其他方式在這四次查詢中未出現。

- 2026-12-01：PR 4a 階段 B 完成，並完成階段 C 第 8 點。依 SPEC v2.7 決策 AD 更新連線與方案資料模型、成員及封存寫入規則，並設定 `legs.draftPolyline`、`legOptions.segments` 兩項索引豁免。Rules 驗證方案欄位及 1–16 筆的分段清單。Firestore Emulator 25/25 組通過（含原有 20 組）：0 段與 17 段在建立及更新時皆被拒；16 段欄位填滿、每段折線 20,000 字元的方案可儲存，單獨修改備註後讀回的分段內容一致。App 共用函式 `isValidSegments` 已涵蓋每段的欄位、方式、字串長度及數值檢查；App 測試 19/19（含 4 組分段格式測試）、Worker 測試 20/20、正式建置皆通過。方案讀寫流程將在階段 E 接入此函式。尚未部署，待擁有者切換模型後續做階段 C 其餘項目。

- 2026-12-01：PR 4a 階段 C 完成。已實作 precision 6／7 折線解碼、precision 6 編碼與 20,000 字元上限、交通方式與分段轉換、距離計算、行程時區平日查詢與搭法分組。單元測試確認長折線、夏令時間、時段過濾、中位數、代表班次及最多三組。App 24/24，TypeScript 檢查通過。

- 2026-12-01：PR 4a 階段 D 完成。Transitous 用戶端集中使用正式端點、15 秒逾時、跨分頁及回程步行／乘車串接的查詢鎖，並在離線時阻擋請求。測試確認同時最多一筆、最多補一頁、遠距離略過步行、失敗保留待查詢。App 27/27，TypeScript 檢查通過。查詢按鈕與狀態由階段 E 接入。

- 2026-12-01：PR 4a 階段 E 完成。接上目的地選擇、步行草稿、查詢／重查、主要方案、回程及方案備註。連線與方案支援離線寫入，刪除地點會批次刪除關聯連線及方案。依決策 AD 驗證儲存及讀取中的分段，面板可清除格式錯誤的方案；重新定位偏差會提示。App 27/27 與正式建置通過。地圖暫繪及點線開啟待階段 G。

- 2026-12-01：PR 4a 階段 F 完成。地點詳情新增交通區塊，依所需時間列出出發和到達、對方色點、主要方案或草稿、方向與回程操作。點交通列可框住整條線並開啟連線面板，跨目前篩選時切換至全部。重新定位門檻、主要方案備援與框選路徑測試通過。App 29/29，TypeScript 檢查通過。

- 2026-12-01：PR 4a 階段 G 完成。地圖加入交通工具色、虛線草稿、實線方案、暫繪查詢結果、路線名稱、時間與方式圖示、A／B／C 展開及各檢視篩選。Windows Chrome 搭配 Auth／Firestore Emulator 和固定 Transitous 回應完成操作驗證，含回程、格式錯誤方案、換天和刪除天數、刪除地點、重新定位提示與離線補查。DevTools Network 確認被動操作 0 次、建立近距離連線 1 次、乘車查詢含補頁 2 次。地圖、網路與色票截圖在 `docs/screenshots/pr4a/`。App 32/32、Rules Emulator 25/25、Worker 20/20、正式建置通過。Firebase CLI 已確認目標為 `travel-map-ba5ce`，等待擁有者核准部署 Rules、索引與 Hosting。

- 2026-12-01：PR 4a 依擁有者核准將 `spec-legs` 的 `2fea3aa` 部署至 `travel-map-ba5ce` 的 Firestore Rules、索引及 Hosting。部署前正式建置與 25 組 Rules Emulator 測試通過。正式站首頁與 Service Worker 均回傳 HTTP 200，Service Worker 內容與本機建置一致。Firebase CLI 及主控台均確認預設資料庫的 `legs.draftPolyline` 與 `legOptions.segments` 已豁免單欄索引。主控台畫面可見兩列，匯出的截圖只完整保留 `legOptions.segments` 一列。正式站操作與 iPhone 實機待擁有者驗收。[主控台截圖](screenshots/pr4a/firestore-index-exemptions.png)

- 2026-12-01：PR 4a 修正 1 依 SPEC v3.2 決策 AE–AK 完成。步行折線先完整以 precision 6 編碼，單段超過 20,000 字元才從 1 m 起簡化。火車按車種及原始上下車站名分組，純數字原名保留，代表班次照原名顯示。列出全部搭法，前 3 種展開並暫繪，達到步行時間者加註並排後。查無路線增加分段提示，建立回程移至連線面板。Windows Chrome 搭配 Emulator 驗證五種搭法切換 3／5 條預覽、兩種查詢模式、儲存／取代、查無提示與建立回程。以一筆公開地標步行回應確認 235 點完整儲存並擷取街道級畫面。App 35/35、Rules Emulator 25/25、Worker 20/20、型別檢查與正式建置通過。Firebase CLI 已確認 Hosting 目標為 `travel-map-ba5ce`，待擁有者核准部署。[街道級截圖](screenshots/pr4a/fix1-walking-street.png)

- 2026-12-01：PR 4a 修正 1 依擁有者核准，將 `spec-legs` 的 `9a729ae` 僅部署 Firebase Hosting 至 `travel-map-ba5ce`。此版本與審查通過的 `00d63d3` 只有 STATUS 文件差異。部署前正式建置及 35 組 App 測試通過。部署後正式站六個入口、26 筆預快取項目、Service Worker、Workbox 與按需載入的簡繁轉換資產均逐位元組符合本機建置，合計核對 34 個不同網址。待擁有者複驗第 2、3、7、10 項。[正式站](https://travel-map-ba5ce.web.app/) · [PR #8](https://github.com/Teimmersche-code/travel-map/pull/8)

- 2026-12-01：PR 4a 修正 2 依 SPEC v3.3 決策 AL 完成。大眾運輸依主要乘車段分組，組內可展開其他接駁方式，地圖同步暫繪，儲存任一搭法沿用整組去重班次。正式 Transitous 端點查詢慕尼黑中央車站至薩爾斯堡米拉貝爾宮，1 次請求回傳 5 組，各組 1 種搭法，RE 組 2 班、其餘各 1 班。Windows Chrome 搭配 Emulator 驗證兩層展開與收合、地圖暫繪、單班文字、現在出發時間，以及儲存與取代其他接駁搭法。App 40/40、Rules Emulator 25/25、Worker 20/20、型別檢查與正式建置通過。已核對 Firebase 專案及 Hosting 站點皆為 `travel-map-ba5ce`，待擁有者核准部署 Hosting。[接駁暫繪截圖](screenshots/pr4a/fix2-connections.png) · [PR #8](https://github.com/Teimmersche-code/travel-map/pull/8)

- 2026-12-01：PR 4a 修正 2 依擁有者核准，將 `spec-legs` 的 `d9de992` 僅部署 Firebase Hosting 至 `travel-map-ba5ce`。發布版本與審查通過的 `1e17557` 只有 STATUS 文件差異。部署前正式建置與 40 組 App 測試通過。部署後逐位元組核對正式站 35 個網址，含六個 App 入口、26 筆預快取資產、Service Worker、Workbox 與按需載入的簡繁轉換資產，皆與本機建置一致。正式站登入後的功能續由擁有者驗收。[正式站](https://travel-map-ba5ce.web.app/) · [PR #8](https://github.com/Teimmersche-code/travel-map/pull/8)

## 對話紀錄
| 日期 | 主題 | 結果 |
|---|---|---|
| 2026-11-24 | 可行性評估、規格討論、環境建置 | 規格書 v0.1 → v1.5 定稿；GitHub、Claude 專案、Codex、Firebase、Cloudflare、Windows 開發環境全部就緒 |
| 2026-11-24～25 | PR 0 指令撰寫與執行（第 1、4、11 項） | PR 0 指令定稿；第 4 項跨國合併通過；第 1 項首次與冷啟動通過；第 11 項 Rules 收緊後部署；發現 SPEC §9 多來源、§13 Range 備援兩項規格議題 |
| 2026-11-25 | PR 0 實機測試：第 11 項 | iPhone 首次匿名加入與當天冷啟動通過；測試順序改為方案 A（11/27 前做 5、6、9、10，2、3、7 的 iPhone 實測移到第 11 項重測後）；Nominatim 跨裝置節流列為 PR 3 前規格議題 |
| 2026-11-25～26 | PR 0：第 5、6、9、10 項部署與第 9 項修正 | Hosting、Worker 部署；Wrangler 憑證問題排除（舊憑證失效、沙箱外執行）；第 9 項 Google 封鎖 Cloudflare 讀取地圖頁，Worker 修正後 Windows 通過；接受短網址長期風險 |
| 2026-11-26～27 | PR 0：第 1、2、3、5、6、7、9、10、11 項實機測試；交接流程修正 | 交接改為 repo 唯一依據、Claude 直接 push STATUS／SPEC；SPEC v1.6（短網址地址定位、微調位置）；第 9 項有條件通過、其餘通過；發現 iOS 分享網址格式、Google 自動沿用帳號（需 select_account）、Canvas JPEG 帶 EXIF、照片圖庫轉 JPEG 且含 GPS；App Check 金鑰建立並部署（未強制） |
| 2026-11-27～28 | PR 0 收尾：第 8 項強制驗證與結案議題 | 第 8 項通過：強制前指標無異常 → 匿名身分 REST 對照 404→403 → 強制後正式站三項讀寫成功 → 離線修改關 App 隔 >70 分鐘重開同步成功；決定 authDomain 採 `web.app`、新增行程限擁有者、PR 0 後 Rules 改回全部拒絕並由 AI 刪除測試資料；API key referrer 限制已設定並驗證。PR 0 的 11 項驗證全部完成 |
| 2026-11-28 | PR 1 指令與驗收（含提速） | 擁有者要求提速、不改 SPEC；PR 1 任務檔改由 Claude 直接寫入 repo；PR 2 議題提前定案（`memberAuth` 升級改 `'google'`、新增 `memberLastSeen`）並備妥 PR 2 指令；PR 1 當天完成部署與驗收，樣式待 PR 3 再檢視 |
| 2026-11-28～29 | PR 2 驗收（部署前審 Rules、iPhone 實測） | Rules 審查發現可不帶邀請碼加入 → SPEC v1.8 邀請一人一個、用過即失效（決策 N）→ Codex 修正 1、Claude 複審通過、部署；iPhone 五步實測全部通過（第 4 步首次失敗為貼錯舊邀請連結，非程式問題）；PR 2 驗收通過；GitHub 帳號遭標記（強制重設密碼後），11/30 恢復後合併 PR #4 |
| 2026-11-30 | PR 3 前待確認議題、PR 3 指令、階段 A／B 審查 | SPEC v1.9–v2.5（決策 O–V）：Nominatim 經 Worker 統一節流、搜尋結果當地名＋繁中、地圖顯示範圍、打字建議重排、短網址與完整網址名稱切分、離線日期重複事後提示、刪除天數地點移到候選；底圖兩點先修；建 `pr3-places` 與任務檔；Codex 階段 A 部署後 Nominatim 未封鎖 Cloudflare，A、B 審查通過 |
| 2026-11-30 | PR 3 iPhone 實機驗收 | 7 步全部通過（iOS 27.2.1）；底圖樣式議題結案（維持現狀）；發現自動縮放上方邊距未含狀態列，擁有者選 A 在 PR 3 內修（修正 1）；修正 1 審查與複驗通過，PR 3 驗收完成 |
| 2026-11-30～12-01 | PR 4 指令 → 交通段規格調整 | 列 PR 4 前議題時發現 SPEC §5 路線格式無法寫入 Firestore（陣列內不能有陣列），改存編碼折線；擁有者釐清「規劃時多數地點與路線沒有日期」的使用情境，交通段改為屬於兩個地點、不屬於天數；定案建立方式、步行草稿（虛線）、多個確認方案（實線）、手動描線、步行錯估的修正方式；剩餘 5 項細節留到下一個對話，之後改 SPEC v2.6 再寫 PR 4 指令 |
| 2026-12-01 | 交通段規格（續）：5 項細節 | Claude 以內建瀏覽器實測 Transitous（10 組路線：官方路線色、票價、方向、月台涵蓋）；定案：規劃查詢免設時間（平日白天＋班距）與「現在出發」、顏色只依交通工具、主要方案、路線篩選、時間距離標籤、連線只在地點詳情且有方向（建立回程）、乘車資訊自動存／票價手動／查末班車、PR 4 拆 4a／4b；PR 4 大部分可在電腦測。下一步：新對話改 SPEC v2.6 |
| 2026-12-01 | SPEC v2.6 改版 | 交通段定案寫入 SPEC v2.6（決策 W–AC：§5 連線與方案資料結構與 Rules、§7.3 交通區塊、§7.5 全面改寫、§8.1、§8.2 索引豁免、§10 PR 4a／4b 與 4a 驗收標準）；AGENTS.md Transitous 規則同步修訂；擁有者同意 9 項補充細節。下一步：PR 4a 任務檔 |
| 2026-12-01 | PR 4a 任務檔與實作 | 任務檔 `docs/tasks/pr4a.md` 定稿；階段 A Transitous 實測通過；階段 B 遇 Rules 每請求 1,000 運算式上限 → SPEC v2.7 分段內容改由 App 檢查（決策 AD）；Claude 審 Rules 通過；Codex 以 Astra（A、B）／Sol（C–G）完成全部階段，待部署與驗收 |
| 2026-12-01 | PR 4a 驗收（電腦正式站，前半） | 程式審查 🔧 0；正式站通過電腦第 1、4、5、7、10、12 項與第 2、3 項主要部分；發現測試行程時區為 `Asia/Taipei`（改 `Europe/Vienna`）；SPEC v2.8–v3.1（決策 AE–AJ：路線不簡化、火車依車種＋上下車站分組、列出全部搭法、比步行慢加註、查無提示分段、回程按鈕只在連線面板）；修正指令 `docs/tasks/pr4a-fix1.md`；版面整理延到 PR 7 前；本對話無 repo 寫入權限（附加 repo 被權限檢查擋下） |
| 2026-12-01 | PR 4a 修正 1（同一對話延續） | Codex 實測 S-Bahn 名稱只有「3」、站名 Hbf／Hauptbahnhof 兩種寫法 → SPEC v3.2 決策 AK（無字母沿用原名、站名照原樣，不逐一修補各地資料）；Codex 完成修正 1（`00d63d3`），Claude 審查 polyline／分組／排序／收合／查無提示／回程按鈕皆符合 SPEC v3.2 |
