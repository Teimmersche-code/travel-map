# 任務：PR 7b 設計試作——天數切換列體驗版（🎨 17）

擁有者的行程常在 8–9 天以上，目前天數列（橫向捲動的膠囊，顯示完整日期與標題）一個畫面只放得下約兩天，在細長的橫列上反覆橫滑「很不順」（STATUS 🎨 17）。討論後方向傾向 **H：三格分段切換**，但擁有者認為這題「很吃操作手感」，要在 iPhone 上**實際操作**後再定案。本任務做一個**可在 iPhone 上操作的體驗頁**，部署到 Firebase Hosting **預覽頻道**（臨時網址），**不改正式畫面、不動正式站**。

在 `pr7b-layout` 分支進行。開始前讀 `AGENTS.md`，`git pull` 後讀 `docs/design.md` §1（原則、配色、字級、§1.9 日期寫法）、§2.2（行程主畫面，含地圖標記），以及 STATUS 🎨 17。STATUS 只寫「實作紀錄」。

## 範圍與限制
- **不可修改** `src/`、`index.html`、`firestore.rules`、`firebase.json`、`.firebaserc`、`package.json` 與任何正式程式；不新增套件；`npm run build` 結果不可改變。
- 新增的檔案只放在：`design-trials/dayrow.html`（＋同資料夾的 `dayrow.ts`、`dayrow.css`）、`design-trials/deploy/`（試作專用部署設定，見下）、`scripts/design-trial-dayrow.mjs`、`docs/screenshots/design-trials/`。建置輸出資料夾（例 `dist-trial/`）加入 `.gitignore`，不 commit。
- 可唯讀 import `maplibre-gl`、`src/map/style-config.ts`、`src/ui/theme.css`、`src/days/schedule.ts` 的 `dayColors`；可沿用 `design-trials/markers.ts` 的新標記畫法（決策 BL）。不需要 Firebase SDK、Emulator、登入。
- 底圖用正式 App 相同的線上 OpenFreeMap 樣式，只在開啟頁面時載入（AGENTS.md「OpenFreeMap」）。
- 資料一律虛構：地點名稱虛構，座標放在 Salzburg 一帶（與標記試作相同區域）。
- 配色只用 design §1.2 與既有天數色；不用深綠。
- 體驗頁**不可註冊 Service Worker**、不寫 localStorage 以外的儲存。

## 頁面結構（模擬行程主畫面）
- 全螢幕地圖＋頂部浮動列（照 design §2.2：返回箭頭〔無作用〕、行程名稱「試作行程」與日期兩行、右側鉛筆／打勾切換檢視／編輯模式）＋底部面板。
- 底部面板：拖曳把手，三段高度約 122／371／577 px（可拖曳；做不到順暢拖曳時，點把手循環切換也可，於實作紀錄說明）。面板頂端是**天數切換列**（本次試作重點），下方是地點清單（編號、名稱、時間）。
- 選取不同天數時：地圖只顯示該天標記並自動縮放到該天範圍（保留面板與頂部列邊距）；「全部」顯示所有天數地點＋候選；「候選」只顯示候選。清單同步切換。
- 頁面角落放一個**不起眼的小切換器**（例：右上第二排小圓鈕，點開選單），可切換：版本（現狀／①／H）、字級（標準／大）。目前選擇存在 localStorage，重新整理後保留。切換器不可擋住天數列與頂部列。

## 虛構資料
- 行程 5/8（五）～ 5/16（六），共 **9 個已排日期的天數**，另有 **2 個未排日期的天數**，**6 個候選**（涵蓋六種分類）。
- 每天 2–5 個地點；其中 1 天 0 個地點（看空的一天，清單顯示「這天還沒有地點」）。
- 天數標題長短混合，至少一個很長（例「薩爾斯堡老城與要塞完整半日散步」）測截斷；未排日期兩天例「湖區一日遊」「下雨備案：博物館」。
- 天數色依 `dayColors` 順序。

## 三個版本（天數切換列）

### 現狀（對照用）
照目前 `src/days/Days.tsx` 與 `src/trips/workspace.css` 的 `.day-tabs` 樣式重現：「全部」→ 已排日期（「5/8（五）標題」）→ 未排日期（只顯示標題、虛線外框）→「候選清單」，橫向捲動。編輯模式最後有「＋ 天數」（無作用）。

### ① 短標記＋總覽
- 天數列最左邊固定一個「總覽」圖示按鈕（線條清單圖示，44 × 44 點按範圍，**不隨捲動**），右側為可橫向捲動的膠囊：「全部」→ 已排日期只顯示「● 5/8」→ 未排日期「● 標題前 4 字…」（虛線外框）→「候選清單」。
- 選取的膠囊自動捲到看得見的位置。
- 清單上方加一行當天完整標題「5/8（五）標題」與「N 個地點」。
- 點「總覽」圖示 → 總覽窗格（見下）。

### H 三格分段切換（主要試作對象）
- 一條撐滿面板寬度、**不捲動**的分段按鈕，三格：「全部」｜中間格｜「候選」。「全部」「候選」固定窄寬，中間格占其餘寬度；高度約 36 px；選中的格墨黑底白字。
- 中間格顯示**目前或上次看的那一天**：天數色圓點＋「5/8（五）標題」，過長以「…」截斷；未排日期的天數為圓點＋標題，中間格外框改虛線。
- 中間格**未選中**時：只顯示文字；點一下 → 切到它顯示的那一天。
- 中間格**選中**時：兩側出現 ‹ ›（各 44 px 點按範圍），點 ‹ › 換前一天、後一天；順序為已排日期依日期 → 未排日期依排序；第一天隱藏 ‹、最後一天隱藏 ›，不循環。點中間文字 → 總覽窗格。
- 預設選「全部」；中間格初始顯示第一個天數。
- 換天時中間格文字的切換可加極短的淡入（≤ 150 ms），不要滑動動畫拖慢連按。

### 總覽窗格（① 與 H 共用）
- 從底部升起的窗格（蓋在面板上方，半透明遮罩，點遮罩或下拉關閉）。
- 分組「已排日期」「未排日期」，每行：天數色圓點、日期「5/8（五）」、標題（一行截斷）、右側地點數量；目前選中的那天淡灰底。每行高度 ≥ 44 px。
- 點一行 → 切到那天並關閉窗格（H 版同時讓中間格選中）。
- **編輯模式**時最後多一行「＋ 新增天數」（點了顯示「試作頁不支援」短提示）。
- 九天以上時窗格可捲動，最高不超過畫面約 75%。

## iPhone 操作手感要求
- 所有可點元素點按範圍 ≥ 44 × 44；按下要有即時回饋（底色變化），不可有 300 ms 延遲（`touch-action: manipulation`）。
- 不可觸發雙擊縮放、文字選取、長按系統選單（天數列與窗格內）。
- 支援安全區（`env(safe-area-inset-*)`），面板底部不被 Home 指示條蓋住。
- 字級「大」時依 design §1.3 放大；H 中間格要在 iPhone SE 寬度（375 px）仍可讀出日期與至少 2–3 個標題字。

## 部署到預覽頻道
- 用獨立的 Vite 設定（例 `design-trials/deploy/vite.config.ts`，或指令列參數）只建置 `design-trials/dayrow.html` 及其資源，輸出到 `dist-trial/`；入口檔在輸出中命名為 `index.html`，讓預覽網址根目錄直接開啟體驗頁。**不包含** `public/tiles/` 等正式資源。
- 在 `design-trials/deploy/` 放試作專用的 `firebase.json`（`hosting.site` 同正式站 `travel-map-ba5ce`，`public` 指向 `dist-trial`，只需這兩項，不加 headers、rewrites）。從該資料夾執行：
  `firebase hosting:channel:deploy dayrow-trial --expires 7d --project travel-map-ba5ce`
  （若 CLI 支援 `--config` 指定設定檔亦可，擇一並於實作紀錄說明。）
- **禁止**執行 `firebase deploy` 或任何部署到 live 頻道的指令。部署後執行 `firebase hosting:channel:list --project travel-map-ba5ce`，確認 live 頻道版本未變（目前為 `a0edc9acc6827f1f`），結果寫入實作紀錄。
- 開啟預覽網址確認頁面可用、主控台無錯誤。

## 截圖（`scripts/design-trial-dayrow.mjs`，數量從簡）
`playwright-core`（`chromium.launch({ channel: 'chrome' })`）＋程式內啟動 Vite 開發伺服器，390 × 844、`deviceScaleFactor: 3`，等底圖載入完成再截。輸出到 `docs/screenshots/design-trials/`：
1. `dayrow-current.png`：現狀，選第 1 天，面板半開
2. `dayrow-1.png`：①，選第 1 天
3. `dayrow-h-all.png`：H，選「全部」
4. `dayrow-h-day.png`：H，選第 5 天（中間格兩側有 ‹ ›）
5. `dayrow-h-overview.png`：H，總覽窗格打開（編輯模式，看得到「＋ 新增天數」）
6. `dayrow-h-large-se.png`：H，字級「大」、寬 375 px，選標題最長的那天

## 完成時
commit 並 push 到 `pr7b-layout`；STATUS「實作紀錄」新增一項（預覽網址與到期時間、建置與部署做法、live 頻道核對結果、截圖清單、iPhone SE 大字級時中間格可顯示的字數）；回覆**預覽網址**與 commit 編號，並用兩三句話說明你在手感上做的取捨（例：面板拖曳的做法、切換回饋）。
