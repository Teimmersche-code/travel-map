# 任務：PR 7b 修正 3（🔧 8–32，分四階段）

修正 2 部署後（正式站 Hosting `a0edc9acc6827f1f`），擁有者與 Claude 逐項討論完 🎨／📐，SPEC 已改到 **v6.6**（之後補 v6.7–v6.9，各階段開頭已註明）、`docs/design.md` 同步更新。本修正把 STATUS「PR 7b 驗收進度」的 **🔧 8–32（共 25 項）** 一次做完。仍在 `pr7b-layout` 分支、PR #13 上進行。

本修正**分四階段（A → B → C → D）**，**每個階段完成就停下**，等 Claude 審查、擁有者回覆「繼續」才做下一階段。全部完成並經 Claude 最終審查後，擁有者核准才部署（Worker → Rules → Hosting）。

## 開始前
- 先讀 `AGENTS.md`；`git pull` 後讀 `docs/STATUS.md` 的「PR 7b 驗收進度」🔧 8–32（每項的摘要與對應章節）、「最近決策」12/09–12/14 各則。
- **依據順序**：SPEC v6.6 與 `docs/design.md` 為準；STATUS 🔧 各項是摘要。兩者有出入時照 SPEC／design 做，並在實作紀錄寫出差異。規格寫不清楚或做不到時**停下回報**，不要自行決定設計。
- design 中標示「**離線地圖 PR 實作**」的段落（§2.1 離線提醒、§2.11「離線」組的新版、§2.13 準備離線、§2.15「離線地圖（手機與主機）」）**一律不做**；離線兩頁維持 design §2.14（PR 7b 版）。`docs/tasks/pr7b.md` 第 7 項引用的 §2.13、§2.14 已改為 §2.14。
- STATUS 只寫「實作紀錄」一節（每階段新增一則）。
- 只能在 iPhone 實機確認的項目（標 📱），Chrome 模擬通過不代表實機通過，實作紀錄不可寫成「已確認」。

## 共通規則（四階段都適用）
- 功能、資料欄位、外部服務的呼叫時機與頻率，**只照本任務與 SPEC 列出的變更改**，其他不變。
- 每階段都要保持：`npm run build`、`npm test`、`npm run test:worker` 通過；`scripts/pr7b-fix2-checks.mjs` 的「所有面板與頁面不可橫向捲動」檢查（320、375、390 px）持續通過，新做的畫面與表單加進檢查。
- 階段 A 建立的共用元件與規則（表單六規則、未儲存的表單、日期寫法、用語「天」），**B–D 新做或重做的畫面一律直接使用**，不另寫一套。
- 截圖存 `docs/screenshots/pr7b/fix3-<階段>-*.png`（iPhone 390 × 844、deviceScaleFactor 3；需要時加 320 px 寬與電腦 1280 × 800）。可擴充 `scripts/screenshots-pr7b.mjs` 或另開 `scripts/pr7b-fix3-screenshots.mjs`。
- 不新增套件（`package.json` 依賴不變）。
- 每階段結束：commit、push 到 `pr7b-layout`，實作紀錄新增一則（逐項寫：做法、與摘要不同之處、測試與截圖檔名、📱 項目），然後**停下**，回報「階段 X 完成」。

---

## 階段 A：共用基礎（外觀、用語、共用元件）
| 🔧 | 項目 | 依據 |
|---|---|---|
| 8 | 日期／時間框文字上下置中、靠左（全 App `DateTimeField`）📱 | STATUS 🔧 8 |
| 14 | 全 App 表單與按鈕依六條共用規則 | design §1.7 |
| 22 | 未儲存的表單：有修改時離開先問「要放棄未儲存的內容嗎？」 | SPEC §7.9（決策 BQ）、design §1.7 |
| 9 | 行程列表票券卡、全 App 日期「M/D（週）」與「～」 | SPEC 決策 BK、design §1.9、§2.1 |
| 12 | 地圖頁狀態列漸層只蓋到狀態列底部 📱 | design §1「地圖頁狀態列漸層」 |
| 16 | 診斷圖示只留在行程主畫面；帳號設定開關下方「查看診斷內容」 | design §1.6、§2.15 |
| 24 | 介面用語「天數」→「天」、「候選清單」→「候選」 | SPEC §7.9「介面用語」 |
| 27 | 「預計時間」→「抵達時間」、停留「例：90」＋「分鐘」、「僅供參考」、詳情寫法 | SPEC §7.3（決策 BT）、design §2.3、§2.8 |

補充：
- **🔧 8**：修正 2 為控制寬度設了 `appearance: none` 與固定高度，iOS 原生日期值區塊因此靠上（推定，請先確認）。修正後寬度不可回到修正 2 之前的重疊與超出畫面。
- **🔧 14**：先把 design §1.7 六條做成共用元件或共用 class（分組白卡、頂部純文字按鈕、「＋ 新增」白卡最後一列、✕ 小灰圓、警告行、主要／破壞性按鈕），再逐一套用：新增／編輯行程、地點、住宿、連線、方案、邀請碼窗格、頂部列、底部升起窗格、帳號設定、行程設定。警告行文案縮短時，實作紀錄列出**改前／改後**對照。天的表單（B）、搜尋畫面（C）、編輯個人資料（D）之後重做時直接用這些元件。
- **🔧 22**：以「開啟時的內容」比對；自動帶入的預設值不算修改。適用全 App 表單，包含 B 的新增／編輯一天、D 的編輯個人資料與當地時區挑選（若屬表單）。下滑關閉時回彈、不關閉。加單元測試（有修改／沒修改／只有預設值三種）。
- **🔧 9**：日期格式寫成一個共用函式，全 App 顯示日期處都改用（列表、行程設定、主畫面頂部、匯入確認、天數列與總覽、連線查詢結果等）；加單元測試（同年、跨年、未定）。票券卡以 `design-trials/tickets.html` 的 A2 為基礎。
- **🔧 24**：只改介面文字，資料名稱（Day、程式變數、Firestore 欄位）不變。

截圖：行程列表（票券卡兩種：有／無國家）、新增行程（含日期框）、地點表單一般與住宿、未儲存詢問窗、地圖頁頂端、帳號設定診斷開關開與關、地點詳情（抵達與停留）。

**完成後停下，回報「階段 A 完成」。**

---

## 階段 B：行程主畫面與天
**先修階段 A 審查的 🔧（12/14，Claude 審查 `02ff13c`）**：
- **A-1 多行文字列對齊**：「備註」等多行文字列（`textarea` 在 `.ui-field-row` 內）目前標籤垂直置中於三行高的輸入框、輸入框又有左內距，看起來標籤掉在下方、提示文字飄在右上（`fix3-a-place-form-390.png`、`fix3-a-lodging-form-390.png`）。改為標籤與輸入框第一行文字**頂端對齊**，輸入框左內距與單行欄位一致（design §1.7「標籤左、值右」）。全 App 的多行文字列一起套用（地點、住宿、連線方案等）；補一張修正後的地點表單截圖。

| 🔧 | 項目 | 依據 |
|---|---|---|
| 19 | 頂部列兩行固定高、名稱＋「›」進行程設定、右側單一圖示、移除「⋯」 | SPEC §7.2（決策 BO）、design §1、§2.2、§2.11 |
| 20 | 天數列 H 三格分段切換、總覽窗格、沒有天時的顯示 | SPEC §7.2、§7.8（決策 BP）、design §2.2 |
| 21 | 新增／編輯一天：底部升起窗格、小月曆、日期不受行程起訖限制 | SPEC §7.8、design §2.2「新增 / 編輯一天」 |
| 23 | 空白引導五種情況：一句話＋最多一個按鈕 | design §4.1 |
| 15 | 地圖標記重做 | SPEC 決策 BL、design §2.2「地圖標記」 |

補充：
- **🔧 20**：可沿用體驗版 `27a1805` 的 H 版程式（`design-trials/dayrow.*`），但要接上真實資料與現有面板，並照 design 的試用回饋：把手與三格間空白縮小、三格上下約 10 px；總覽窗格手勢——內容放得下時拖清單區即拖動整個窗格（放手回彈或超過門檻關閉）、可捲動時捲到頂再下拉改拖窗格、手指移動即取消列的按下底色。離線造成的日期重複（決策 U）⚠ 改標在中間格與總覽列，提示改「編輯這天」按鈕。📱 iPhone 與 iPad 手勢。
- **🔧 21**：選到已被使用的日期時，另一天改未定或兩天互換（依 SPEC），**兩天同一個批次寫入**；加單元測試（預設日期規則三種、互換、改未定）。
- **🔧 15**：以 `design-trials/markers.html` 為基礎搬進 `src/map/TripMarkers.tsx`／`app.css`，另加兩項：候選虛線變細、段長、段數少；候選與候選住宿**選取時**外框與尖角改實線。
- 行程沒有天、有天兩種情況，檢視與編輯兩種模式，以及已封存，都要截圖。

截圖：頂部列三種狀態（檢視、編輯、已封存）與長名稱截斷；三格「全部／某天／候選」；總覽窗格（檢視、編輯含「⋯」）；沒有天的兩種（沒地點、有地點）×兩種模式；新增一天窗格與月曆（含已用日期說明）；空白引導五種；標記（一般、候選、住宿、選取）；字級「大」＋320 px 的三格與頂部列。

**完成後停下，回報「階段 B 完成」。**

---

## 階段 C：新增地點與搜尋（含 Worker 變更，不部署）
**先修階段 B 審查的 🔧（12/14，Claude 審查 `fecde58`）**：
- **B-1 離線時仍可從頂部列進入行程設定**：目前離線時點行程名稱只提示需要網路，結果離線時從行程到不了「離線地圖」（修正 3 之前「⋯ → 離線地圖」離線可用）。行程設定頁本身可離線開啟、需要網路的行各自變灰（design §2.11「離線時」、§2.14），SPEC §8.1「行程設定 ❌」指設定的修改，不是進入頁面。改為檢視與已封存時，名稱整塊**離線照常連到行程設定**（拿掉離線分支）。以正式建置＋Service Worker 在 Chrome 離線狀態驗證：行程主畫面 → 點名稱 → 行程設定 → 「離線地圖」可開。若離線無法開啟設定頁，停下回報。
- **B-2 總覽窗格的輕微晃動吞掉點按**：`BottomSheet` 的 `dragContent` 路徑（`moveDrag` 帶 `scroll` 時）沒有移動門檻，手指移動 1 px 就判為拖曳，`suppressClick` 吃掉之後的 click；iPhone 點按常有幾 px 晃動，會變成點了沒反應。改為與標題列相同的門檻（約 7 px、以垂直為主）才判為拖曳；判定為拖曳後才取消列的按下底色、擷取指標、吞掉 click。加檢查：在總覽列上移動 3 px 後放開，仍選到那天並關閉窗格；移動超過門檻後放開，不選取。
- **B-3 總覽列長標題置中**：長標題換成三行且置中（`fix3-b-overview-edit-390.png`、`fix3-b-delete-day-390.png`），與日期、地點數對不齊。標題改**靠左對齊**（多行時每行都靠左），其他不變。
- **B-4 編輯模式空白引導的灰字**：design §4.1 編輯模式是「另加灰字」，目前與前一句併成一句長句並加了句號（`fix3-b-no-days-no-places-edit-390.png`）。改為兩行灰字，文案照 §4.1、不加句號：「可以搜尋名稱、地址，或貼上 Google Maps 網址」「地點可以先放候選，之後再排進某一天」；檢視模式那一句也拿掉句號。
- **B-5 白卡內文字欄的黑色焦點框**：全域 `:focus-visible`（2 px 墨黑外框）也套在白卡列的輸入欄，新增一天自動對焦時標題欄出現方形黑框（`fix3-b-new-day-390.png`），iPhone 點任何表單的文字欄也會出現。design §1.7 白卡為 iPhone 設定式、不出現粗黑框：`.ui-field-row` 內的 `input`、`textarea`、`select` 聚焦時不畫外框（有游標即可）；按鈕、連結、日期列等其他元素的 `:focus-visible` 不變。
- 補截圖：總覽（長標題）、編輯模式空行程、新增一天（標題欄已聚焦），檔名 `fix3-c-bfix-*.png`。B-1 到 B-5 在實作紀錄列在階段 C 那一則的最前面。

| 🔧 | 項目 | 依據 |
|---|---|---|
| 11 | 新增地點輸入畫面 iOS 式搜尋列 📱 | design §2.6 |
| 29 | 搜尋結果與位置確認合併為同一畫面、結果列兩行、合併重複 | SPEC §7.4（決策 BV、BW）、design §2.6、§2.7、§3 |
| 13 | 微調位置畫面面板與按鈕 | design §2.7 |
| 25 | 搜尋找不到、Google Maps 網址失敗畫面 | SPEC §7.4「搜尋不到時」（決策 BR）、design §2.6 |
| 26 | 搜尋改當地語言、點選後補中文（Wikidata → MyMemory）、`q` 兩段式、去除國名 | SPEC §7.4、§2（決策 BS） |
| 28 | 搜尋範圍依行程國家、「搜尋所有國家」 | SPEC §7.4「國家範圍」（決策 BU）、design §2.6 |

建議順序：26、28 的資料層（請求參數、解析、測試）→ 29 畫面 → 11、13、25。

補充：
- **Worker**（`worker/query.mjs`）：Nominatim 允許清單加 `extratags`（🔧 26）、`countrycodes`（🔧 28）；`countrycodes` 檢查格式（逗號分隔的兩字母代碼、最多 10 個），不合格式拒絕；快取鍵含新參數。補 Worker 測試。**本階段不部署 Worker**：本機以 `wrangler dev` 或 route 模擬測試。注意舊 Worker 會拒絕新參數，所以部署順序必須是 Worker 先於 Hosting（見「部署」）。
- **App 請求**：拿掉 `accept-language=de,en`；加 `extratags=1`；當地名稱取 `namedetails.name`。本機快取鍵含國家範圍。
- **Photon 實測**（公開服務，不經 Worker）：實際送出 `lang=default` 與 `countrycode` 各一次確認是否被接受、結果是否符合預期。不被接受時：`lang` 改不帶、`countrycode` 改不限制，並在實作紀錄與 PR 說明回報實測結果（請求網址與回應摘要，不含真實行程資料）。
- **Wikidata、MyMemory**（AGENTS.md「外部服務規則」）：**只在按「確認位置」進入地點表單、且選定那筆沒有 OSM 中文名稱時**各呼叫最多 1 次，依序 Wikidata → MyMemory，各逾時 3 秒、本機快取；搜尋清單、預選第 1 筆、選中列都**不呼叫**。Wikidata 帶 `Api-User-Agent`；MyMemory 只送地點名稱、匿名。來源語言依國碼對應該國主要語言，對照表由你擬定並列在實作紀錄。來自機器翻譯時名稱欄下方灰字「中文為機器翻譯」。兩者失敗時只填當地名、不提示。加測試：有 OSM 中文名時兩者都不呼叫；Wikidata 成功時不呼叫 MyMemory；逾時與失敗。
- **🔧 26 `q` 兩段式**：每次貼上仍**最多 2 次** Nominatim 請求；城鎮定位來源標「Google Maps 網址（城鎮定位）」並顯示磚紅 ⚠。`withoutCountry` 改 `Intl.DisplayNames`（zh-Hant-TW）＋別稱，剪掉後剩不到 3 字不剪。測試涵蓋非德語國家的切分、城鎮定位、國名去除（「西班牙廣場」「英國花園」不剪）。
- **🔧 29 類型對照表**：照本檔最後的「附錄：類型對照表」實作，正式搜尋與打字建議共用；查找順序 `key=value` → `value` → 大類 → 「地點」。加單元測試（覆蓋每一層各一例）。
- **🔧 29 合併重複**：名稱、類型、城市都相同且相距 300 m 內合併（正式搜尋與打字建議都套用），取代現行 `distinctResults` 的 20 m 規則；同一 OSM 物件仍視為重複（SPEC v6.7 決策 CB 已取消 20 m 規則，12/14 擁有者同意）。測試加一例：相距 10 m、名稱不同的兩筆都保留。
- **🔧 7 的行為**（返回保留結果、不重查、地圖範圍）改由同一畫面自然滿足；既有測試與 route 計數檢查**沿用並通過**。微調「完成」回到同一畫面、只改選中那筆。
- 電腦版：清單在側欄、圖釘在大地圖（design §3）。
- Nominatim 每秒最多 1 次、attribution 照舊。

截圖：輸入畫面（空白、打字建議）；合併畫面（多筆預設全部、選中第 3 筆、只有一筆入口）；結果列（有中文、沒有中文、名稱過長）；範圍說明與「搜尋所有國家」；找不到（有／無國家範圍）；網址失敗三種；城鎮定位 ⚠；地點表單「中文為機器翻譯」；微調（新增與重新定位）；電腦版合併畫面。

**完成後停下，回報「階段 C 完成」。**

---

## 階段 D：列表、設定、帳號與成員（含 Rules 變更，不部署）
**先修階段 C 審查的 🔧（12/14，Claude 審查 `40c43cc`）**：
- **C-1 網址失敗畫面的小標間距**：「取得含座標的網址（最準確）」小標與下方三步之間空白約一行半（`fix3-c-url-no-match-390.png`、`fix3-c-url-short-390.png`、`fix3-c-url-empty-390.png`）。改為一般段落間距（小標與清單之間不超過內文一行），三種失敗畫面一起套用，其他不變。補一張修正後截圖 `fix3-d-cfix-url-390.png`，在實作紀錄列在階段 D 那一則的最前面。


**階段 D 前半審查（12/14，Claude 審查 `8fef62c`）**：C-1、🔧 10、🔧 17 ✅。續做前先修：
- **D-1 列表底部「⋯」**：現在只有三個點、沒有外框。改為圓形按鈕，外框與尺寸同右上角頭像按鈕（design §2.1「右側圓形「⋯」按鈕」），點擊範圍至少 44 × 44 px；選單行為不變。補截圖 `fix3-d-list-more-390.png`（擁有者、旅伴各一）。
- **D-2 邀請說明小字**：「每個邀請連結只供一人使用…」現在已封存行程也會顯示。改為只在顯示邀請清單時顯示（擁有者、行程未封存），其他不變。
- **🔧 18「離線地圖」一行**：照 SPEC v6.9 決策 CD、design §2.15——離線地圖 PR 之前，右側只顯示「約 N MB」，**不顯示「›」、整列不能點**（不是按鈕），副標「在行程設定的離線地圖刪除」。🔧 18 其他內容照原規格。

| 🔧 | 項目 | 依據 |
|---|---|---|
| 10 | 行程列表底部固定操作列（「新增行程」＋「⋯」往上展開），頭像最右上 | design §2.1 |
| 17 | 未使用的邀請清單、已到期自動刪除 | SPEC §6.2（決策 BM）、design §2.11 |
| 18 | 備用登入連結、字級範例、手機上的資料三類、雲端用量 | SPEC §7.1（決策 BN）、design §1.7、§2.15 |
| 30 | 當地時區（名稱、與台灣時差、自動帶入、挑選畫面、查詢結果寫法） | SPEC §7.1、§7.5（決策 BX）、design §2.5、§2.11 |
| 31 | 成員個人資料（`memberAvatars`、12 人像＋6 底色、編輯個人資料、Rules） | SPEC §5、§6、§6.2、§7.9（決策 BY）、design §1.2、§2.1、§2.11、§2.15 |
| 32 | 我有邀請碼：直接開窗格、「貼上」小按鈕（**試行**） | SPEC §6.2、§7.9（決策 CA）、design §2.0 |

補充：
- **🔧 31 Rules**：依 SPEC §6，新增「成員在行程未封存時只改自己的 `memberNames`／`memberAvatars` 項目」；建立行程與加入行程可一併寫入自己的頭像項目；移除成員時一併移除其頭像項目；舊行程沒有 `memberAvatars` 欄位視同空對照。**補 Rules Emulator 測試**（至少：改自己名稱、改自己頭像、兩者一起、改他人被拒、名稱 0 字與 61 字被拒、代號格式錯誤被拒、已封存被拒、同時改其他欄位被拒、舊行程無欄位可新增、加入時帶頭像、移除成員連帶移除），`npm run test:rules` 全部通過。**本階段不部署 Rules。**
- **🔧 31 批次寫入**：所有未封存行程一個批次，全部成功或全部失敗；需要網路，離線時依 SPEC 提示。JSON 匯入不含成員（SPEC §7.1），匯入建立的行程照「建立行程」帶入我的名字與頭像。
- **🔧 31 圖示**：12 個人像 SVG 照 App 圖示規格（墨黑線條、臉部填白，髮型與配件見 SPEC §7.9），6 個柔和底色；代號 `pNN-cN`。未挑者依 uid 雜湊自動配，底色避開同行程成員。不再使用 Google 大頭貼與名稱首字。人與天的區分照 design §1.2（**試行**）。截一張 12 × 6 的總覽圖供擁有者看整組風格。
- **🔧 30**：資料欄位與 Rules 不變。`Intl.Locale` 國家時區清單、`Intl.supportedValuesOf('timeZone')` 不支援時照 SPEC 退回；夏令時間切換補註、時差相同／非整數的寫法加單元測試。
- **🔧 17**：已到期邀請的自動刪除只在擁有者有網路、開啟行程設定時執行，失敗不提示；Rules 不變。
- **🔧 32**：不讀剪貼簿就開窗格（不跳 iOS 泡泡）；只有按「貼上」才 `navigator.clipboard.readText()`。📱 泡泡行為只能實機確認。
- **清理**：合併前不留設計試作檔——刪除 `design-trials/` 整個資料夾、`scripts/design-trial-*.mjs`、`.gitignore` 中只為試作加的項目；`docs/screenshots/design-trials/` 保留作紀錄。確認建置與測試不再引用被刪的檔案。

截圖：行程列表底部操作列（擁有者、不能建立行程的帳號、「⋯」展開）；行程設定（擁有者含邀請清單與說明、旅伴、已封存）；登入畫面與帳號設定的備用登入連結（字級「大」＋320 px 一行確認）；手機上的資料三類、雲端用量（未計算、已計算、≥ 80%）；當地時區（行程卡、挑選畫面、美國多時區提示）；連線查詢結果的時區寫法；編輯個人資料窗格；成員清單頭像；人像總覽圖；我有邀請碼（三種提示）。

**完成後停下，回報「階段 D 完成」。**

---

## 交付（四階段都通過 Claude 審查後）
- **先修 🔧 D-3（12/15，Claude 審查 `9dbf0d3`）**：帳號設定雲端用量結果列的百分比改為整數（四捨五入，例「約 900 MB／1 GiB（84%）」，design §2.15「（N%）」）；80% 提示的判斷用未四捨五入的值，其他不變。更新 `fix3-d-account-usage-calculated-390.png`、`fix3-d-account-usage-warning-390.png`。
- 全部重跑：`npm run build`、`npm test`、`npm run test:worker`、`npm run test:rules`、`scripts/pr7b-fix2-checks.mjs`。
- PR #13 說明補上修正 3（照 AGENTS.md 格式），「疑問」欄列出 Photon 實測結果與任何與 SPEC 不一致之處。**不要合併。**
- **停下**，等 Claude 最終確認與擁有者核准部署。

## 部署（擁有者核准後，順序固定）
1. **Worker**：wrangler 指令在沙箱外執行（需擁有者核准）；先列出現有 Workers 確認名稱 `travel-map-shortlink`；禁止任何刪除指令。部署後以 `extratags`、`countrycodes` 各打一次確認回 200、格式錯誤的 `countrycodes` 被拒。
2. **Firestore Rules**：`firebase use`、`firebase projects:list` 確認是 `travel-map-ba5ce` 後只部署 Rules，回報規則集 ID。
3. **Hosting**：保留 `/tiles/` 上的 salzburg、berchtesgaden，部署後確認兩檔長度與 SHA-256 與部署前一致，回報 Hosting 版本。
- 實作紀錄新增一則部署結果。
- 模型（12/14 擁有者同意 Claude 的分配）：階段 A、B、D 用 **6.2 Sol（高）**；階段 C 用 **6.2 Astra（高）**；都不開 Persistent mode。某階段審查出現大問題時，該階段可換 Astra 重做。

## 擁有者續測（iPhone 主畫面 App，部署後；Codex 在 PR 說明寫成逐步清單）
1. 新增行程、新增一天、地點表單：日期與時間文字上下置中；左右滑不會動。
2. 主畫面：頂部列兩行、長名稱截斷、點名稱進行程設定；三格切換與總覽窗格手勢（iPhone 與 iPad）；新增一天的月曆與日期互換；空白引導。
3. 地圖標記與狀態列漸層清楚。
4. 新增地點：搜尋列與鍵盤上方說明；搜尋一個多筆結果的名稱，在同一畫面點選、看全部、微調、確認；沒有中文名的地點進表單後名稱有中文；行程有國家時的範圍說明與「搜尋所有國家」；貼一個非德語國家的 Google Maps 網址。
5. 行程列表底部操作列；行程設定邀請清單；帳號設定三類資料與雲端用量；當地時區顯示。
6. 編輯個人資料：挑人像與底色、改名，回列表與成員清單確認三處一致；另一台裝置（旅伴）看到更新。
7. 我有邀請碼：邀請頁「複製邀請碼」→ 主畫面 App「我有邀請碼」→ 按「貼上」與長按輸入框各試一次（決定小按鈕去留）。
8. 有空時說明 🎨 6「卡卡的」是哪些操作。

---

## 附錄：類型對照表（🔧 29，決策 BW）
正式搜尋（Nominatim `category`／`type`）與打字建議（Photon `osm_key`／`osm_value`）共用。查找順序：① `key=value` 精確對照 → ② 只看 `value` → ③ 大類（`key`）→ ④「地點」。

**① `key=value` 精確對照（優先於 ②）**
| key=value | 中文 |
|---|---|
| aerialway=station | 纜車站 |
| office=diplomatic | 大使館 |
| historic=building | 歷史建築 |
| building=house | 建築 |
| place=house | 門牌 |
| amenity=fountain | 噴泉 |
| natural=water | 水域 |
| landuse=forest | 森林 |
| landuse=cemetery | 墓園 |

**② `value` 對照**
| 分類 | value → 中文 |
|---|---|
| 景點與文化 | attraction 景點、museum 博物館、gallery 美術館、artwork 藝術品、viewpoint 觀景台、zoo 動物園、aquarium 水族館、theme_park 主題樂園、information 遊客資訊、picnic_site 野餐區、theatre 劇院、cinema 電影院、arts_centre 藝術中心、concert_hall 音樂廳、library 圖書館、casino 賭場 |
| 古蹟 | castle 城堡、palace 宮殿、monument 紀念碑、memorial 紀念物、ruins 遺跡、archaeological_site 考古遺址、city_gate 城門、citywalls 城牆、fort 要塞、manor 莊園、monastery 修道院、wayside_shrine 路旁神龕、battlefield 古戰場、tomb 陵墓 |
| 宗教 | place_of_worship 宗教場所、church 教堂、cathedral 主教座堂、chapel 小教堂、mosque 清真寺、temple 寺廟、shrine 神社、synagogue 猶太會堂 |
| 住宿 | hotel 飯店、hostel 青年旅館、guest_house 民宿、apartment 公寓式住宿、motel 汽車旅館、chalet 度假小屋、alpine_hut 山屋、camp_site 露營地、caravan_site 露營車營地 |
| 餐飲 | restaurant 餐廳、cafe 咖啡廳、fast_food 速食、bar 酒吧、pub 酒館、biergarten 啤酒花園、ice_cream 冰淇淋店、food_court 美食街、bakery 麵包店 |
| 購物 | supermarket 超市、convenience 便利商店、marketplace 市場、department_store 百貨公司、mall 購物中心、clothes 服飾店、gift 禮品店、books 書店、chocolate 巧克力店、confectionery 糖果店、wine 葡萄酒專賣店、alcohol 酒類專賣店、deli 熟食店、outdoor 戶外用品店、chemist 藥妝店、ticket 售票處、travel_agency 旅行社、laundry 洗衣店 |
| 交通 | station 車站、halt 車站、tram_stop 電車站、subway_entrance 地鐵入口、platform 乘車處、bus_stop 公車站、bus_station 公車總站、funicular 纜索鐵路、aerodrome 機場、terminal 航廈、ferry_terminal 渡輪碼頭、taxi 計程車招呼站、car_rental 租車、bicycle_rental 自行車租借、parking 停車場、fuel 加油站、charging_station 充電站 |
| 公共設施 | university 大學、college 學院、school 學校、hospital 醫院、clinic 診所、doctors 診所、pharmacy 藥局、police 警察局、post_office 郵局、townhall 市政廳、courthouse 法院、bank 銀行、atm 提款機、toilets 廁所、drinking_water 飲水處、shelter 避難亭 |
| 休閒 | park 公園、garden 花園、playground 遊樂場、stadium 體育場、sports_centre 運動中心、swimming_pool 游泳池、water_park 水上樂園、nature_reserve 自然保護區、beach_resort 海灘度假區、marina 遊艇港、golf_course 高爾夫球場、ice_rink 溜冰場 |
| 自然 | peak 山峰、volcano 火山、beach 海灘、bay 海灣、cave_entrance 洞穴、cliff 懸崖、glacier 冰河、spring 泉水、waterfall 瀑布、wood 樹林、valley 山谷、island 島、cape 岬角、river 河流、canal 運河、dam 水壩 |
| 人造設施 | tower 塔、lighthouse 燈塔、bridge 橋、pier 棧橋、windmill 風車、watermill 水車、observatory 天文台 |
| 地名與道路 | city 城市、town 城鎮、village 村落、hamlet 小村、suburb 市郊、quarter 城區、neighbourhood 街區、square 廣場、locality 地方、administrative 行政區、pedestrian 步行街、footway 步道、path 小徑、cycleway 自行車道、trailhead 登山口、residential 道路、living_street 道路、service 道路、primary 道路、secondary 道路、tertiary 道路、unclassified 道路 |

**③ 大類（`key`）**
historic 古蹟、natural 自然景觀、building 建築、shop 商店、leisure 休閒設施、amenity 設施、tourism 旅遊景點、railway 鐵路設施、public_transport 大眾運輸、aeroway 機場設施、aerialway 纜車設施、highway 道路、place 地名、boundary 行政區、waterway 水道、man_made 人造設施、landuse 區域、office 辦公室、craft 工坊、bridge 橋

**④** 以上都查不到：「地點」。

擁有者使用中回報類型不對或太籠統時，再補進此表（決策 BW）。
