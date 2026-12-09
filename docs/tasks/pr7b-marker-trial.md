# 任務：PR 7b 設計試作——地圖標記重做（🎨 3、🎨 22）

擁有者認為地圖標記「太粗糙、尺寸也不對」，且「全部」檢視縮小時住宿圖示被候選標記蓋住（STATUS 🎨 3、🎨 22）。方向已與擁有者確認（見下），本任務在**真實底圖**上做一個試作頁與截圖，供擁有者判斷尺寸與質感；**不改正式畫面**。

在 `pr7b-layout` 分支進行。開始前讀 `AGENTS.md`，`git pull` 後讀 `docs/design.md` §1（原則、配色、字級）、§2.2（行程主畫面），以及 STATUS 🎨 3、🎨 22。STATUS 只寫「實作紀錄」。

## 範圍與限制
- **不可修改** `src/`、`index.html`、`firestore.rules`、`package.json` 與任何正式程式；不新增套件；不部署。
- 新增的檔案只放在：`design-trials/markers.html`（＋同資料夾的 `markers.ts` 等）、`scripts/design-trial-markers.mjs`、`docs/screenshots/design-trials/`。`npm run build` 結果不可改變。
- 試作頁透過 Vite 開發伺服器開啟（`/design-trials/markers.html`），可 **import**（唯讀使用）`maplibre-gl` 與 `src/map/style-config.ts`，讓底圖與正式 App 一致；可引用 `src/ui/theme.css` 取得配色與字級變數。不需要 Firebase、Emulator。
- 底圖用正式 App 相同的線上 OpenFreeMap 樣式，只在開啟頁面與截圖時載入，不預先下載、不批次抓圖磚（AGENTS.md「OpenFreeMap」）。
- 標記用 MapLibre `Marker`（HTML 元素），與正式程式相同的做法，方便之後直接搬進 `src/map/TripMarkers.tsx`。
- 資料一律虛構：地點名稱虛構，座標放在 Salzburg 舊城一帶（與現有截圖相同區域）。
- 配色只用 design §1.2 與既有天數色；**不用深綠**；不用陰影以外的特效（可有極淡的投影讓標記離開底圖）。

## 方向（擁有者已同意）
所有標記為**同一個系列**：
1. **天數地點**：天數色實心圓＋白色編號，**比現在小**（現在直徑約 30 px，請試約 22–24 px），白邊變細（約 1.5–2 px）。
2. **住宿**：同系列的**墨黑圓角方塊**（尺寸與天數地點相當），內放沙杏色（`--sand`）線條房子圖示；取代現在的黑色房子剪影。
3. **候選地點**（尚未排進天數，**與天數地點同等重要**，不可做得較小或較淡）：**與天數地點同尺寸**，白底＋墨黑**虛線外框**，圓內放**分類線條圖示**——景點、餐廳、咖啡廳、購物、車站、其他（分類同 design §2.8 分類標籤列）。候選中的住宿：用住宿方塊，但改為白底＋墨黑虛線外框＋墨黑線條房子。圖示自行以行內 SVG 繪製，線條粗細與尺寸一致。
4. **選取中**：放大（約 1.3 倍）並在下方加**尖角**（像圖釘），一眼看出點了哪個；天數地點、住宿、候選都要有選取狀態。
5. **地圖縮得很小時**（zoom 約 12 以下）標記再縮一級（約 0.8 倍）；編號仍可讀。
6. **可點範圍**維持 44 × 44 px（看不見的點擊區），不因標記變小而難點。
7. **疊放順序**（由上到下）：選取中 → 住宿 → 天數地點與候選（同一層，依緯度排列，**南邊的蓋在北邊上面**）。
8. 標記尺寸跟著字級縮放（design §1.3：標準／大），底圖地名不變。

## 試作頁內容
- 一張全螢幕地圖，畫面放約 14 個地點：第 1 天（藍）5 個、第 2 天（另一天數色）4 個、住宿 1 間、候選 6 個（涵蓋六種分類）。其中**刻意安排一處密集區**：住宿旁 80 m 內有 2 個候選與 2 個天數地點，用來看重疊與疊放順序。
- 以 URL 參數控制截圖情境：zoom、中心點、選取哪個地點、字級（`standard` / `large`）、是否顯示「現在的標記」（照抄 `src/app.css` 的 `.trip-marker` 樣式，作為對照）。

## 截圖（`scripts/design-trial-markers.mjs`）
以 `playwright-core`（`chromium.launch({ channel: 'chrome' })`）＋程式內啟動的 Vite 開發伺服器，寬 390 × 高 844、`deviceScaleFactor: 3`，等底圖載入完成（`map.loaded()` 且 idle）再截圖。輸出到 `docs/screenshots/design-trials/`：
1. `marker-old-z14.png`：現在的標記，zoom 14（對照）
2. `marker-new-z14.png`：新標記，zoom 14，無選取
3. `marker-new-z12.png`：新標記，zoom 12（縮小，看縮一級與密集區疊放）
4. `marker-new-z16.png`：新標記，zoom 16，放大到密集區
5. `marker-new-selected.png`：zoom 14，分別選取一個天數地點（可另截候選、住宿選取的特寫，合成一張或多張皆可，檔名自訂並在實作紀錄列出）
6. `marker-new-z14-large.png`：新標記，「大」字級
7. `marker-icons.png`：六種候選分類圖示＋住宿＋天數地點（含選取狀態）的放大排列表（白底即可，不需底圖），方便看圖示細節

## 完成時
commit 並 push 到 `pr7b-layout`；STATUS「實作紀錄」新增一項（標記實際尺寸、縮小門檻、疊放順序的做法、截圖清單、腳本結果）；回覆截圖路徑與 commit 編號，並用兩三句話說明你在尺寸與圖示上做的取捨。
