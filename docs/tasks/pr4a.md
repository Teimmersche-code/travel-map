# 任務：PR 4a 交通段基礎（docs/SPEC.md §10.1 PR 4a，SPEC v2.7）

開始前先讀 `AGENTS.md`、`docs/SPEC.md`（§3.1、§5「連線」「方案」「路線儲存」「連線規則」「連線的 Security Rules」、§6、§7.2、§7.3、§7.5、§8.1、§8.2「Firestore 索引豁免」、§10.1「PR 4a 驗收標準」、§12 決策 W–AD）、`docs/STATUS.md`、`docs/spike-report.md` 第 5 項，以及 PR 0 可沿用的程式：`spike/src/transit-test.tsx`（Transitous 查詢、`decodePolyline`、`nextWeekday`、`routeDistance`）。spike 程式只作參考，搬進正式程式時要整理並補測試。

本 PR **不做**（PR 4b）：手動描線、修改步行路線、手動修正時間 / 距離、Google Maps 數值與路線連結、票價欄位、查末班車。這些欄位的 **Rules 驗證在本 PR 一次做完**（§5），但畫面不提供編輯。其他不做：離線底圖與完整離線驗收（PR 5）、照片與「準備離線」（PR 6）、可拖曳的三段式 iPhone 面板（PR 7）。

`src/model/index.ts` 裡舊的 `Leg`、`Segment` 型別（含 `dayId`、`geometry: LineString`、`queryDayType`）是 v2.5 以前的設計，**全部依 SPEC v2.6 §5 重寫**，另新增 `LegOption`。

## 分支與交付
- 分支：`spec-legs`（上面已有 SPEC v2.6 與本任務檔）。`git fetch` 後切換到此分支，`git pull` 再開始。
- 每完成一個階段就 commit、push，並在 STATUS「實作紀錄」新增一則（只改這一節）。
- 完成後 `gh pr create --base main`，**不要合併**。PR 說明依 `AGENTS.md` 格式，「驗收自評」逐條對照 §10.1「PR 4a 驗收標準」電腦 12 項與 iPhone 4 項。
- 模型：階段 B（Rules）用 Astra（高），其餘用 Sol（高）。

## 階段 A：Transitous 實測確認（先做，結果寫進 PR 說明）
在 Windows Chrome（或 Node `fetch`）對正式端點 `https://api.transitous.org/api/v6/plan` 確認下列假設，**任一項不成立就停下來回報**，不要自行改設計：
1. **只查步行**：`transitModes=`（空值）＋`directModes=WALK`＋`maxDirectTime=7200`，結果在 `direct` 陣列。測兩組：米拉貝爾宮 → 城堡（約 1 km）、米拉貝爾宮 → 海爾布倫宮（直線約 5 km）。確認 5 km 那組有步行結果；若伺服器上限（`street_routing_max_direct_seconds`）使 `direct` 為空，記錄實際上限，這組依 SPEC 會變成「直線」，屬可接受結果，但要寫在 PR 說明。
2. **只查大眾運輸**：`directModes=`（空值）＋`transitModes=TRANSIT`＋`time`（平日 10:00 當地時間的 UTC ISO）＋`searchWindow=7200`＋`timetableView=true`。（`directModes` 留空是為了避開 API「比最快直達步行慢的轉乘結果不回傳」的截斷，見 OpenAPI `directModes` 說明。）確認：回傳的行程是否涵蓋 10:00–12:00 整段；不足時 `nextPageCursor` 第二頁能補上。測薩爾斯堡市區一組與慕尼黑 Hbf → 薩爾斯堡 Hbf。
3. 交通分段**沒有 `distance` 欄位**（OpenAPI：`distance` 只有非大眾運輸分段才有），需由解碼後的折線計算。確認實際回應也是如此。
4. 記錄各方式的 `mode` 值實際出現哪些（`SUBURBAN`、`REGIONAL_RAIL`、`SUBWAY`、`TRAM`、`BUS`、`COACH`…），對照 §5「Transitous 的方式對應」。
- 實測只用公開地標座標，查詢次數控制在 20 次以內（Transitous 重度使用門檻為 `/plan` 每 24 小時 720 次，§7.5）。

## 階段 B：資料模型、Security Rules、索引豁免（§5、§6、§8.2）
1. `src/model/index.ts`：依 §5 定義 `Leg`、`LegOption`、`Segment`（`polyline: string`，不再有 `geometry`）。
2. `firestore.rules`：目前 `legs` 是 PR 2 的佔位（成員可任意寫入），改為：
   - `legs`、`legOptions` 只有成員可讀寫，封存行程禁止寫入（與 `days`、`places` 相同）。
   - `legs`：只允許 §5 列出的欄位；文件 ID ＝ `fromPlaceId + '_' + toPlaceId`，且兩端不同；`draftKind` 為三值之一；`draftKind == 'walk'` 時 `draftPolyline` 為 1–20,000 字元字串、`draftDurationMin`、`draftDistanceM` 為非負數，其他時這三個欄位為 null；`draftFetchedAt` 為 timestamp 或 null；`primaryOptionId` 為字串或 null（欄位可不存在）；`updatedBy == request.auth.uid`、`updatedAt == request.time`。
   - `legOptions`：依 §5「連線的 Security Rules」逐項驗證。`segments` 只檢查為 1–16 筆的清單，**不逐段驗證內容**（SPEC v2.7 決策 AD：逐段驗證超過 Rules 每請求 1,000 個運算式的上限；分段內容改由 App 檢查，見階段 C 第 8 點）。`createdAt` 建立時 `== request.time`、更新時不可改變（方案 A／B／C 依此排序）。
   - 不檢查兩端地點或 `legId` 指向的連線是否存在（§5「連線規則」）。
3. `firestore.indexes.json`：`fieldOverrides` 對 `legs.draftPolyline`、`legOptions.segments` 設索引豁免（§8.2）；`firebase.json` 的 `firestore` 加上 `"indexes": "firestore.indexes.json"`。
4. Emulator 測試涵蓋 §5「Emulator 測試涵蓋」全部項目：成員可建立、修改、刪除；非成員與封存行程被拒；多餘欄位、錯誤型別、0 段與 17 段、方案層各長度上限、文件 ID 與兩端不符、`draftKind` 與草稿欄位不一致、`createdAt` 被修改各至少一例被拒；4b 欄位（`manualMode`、`fare`、`googleMapsUrl`、`lastDeparture` 等）的合法值通過、不合法值被拒；**16 段的合法方案（每段欄位填滿、折線接近 20,000 字元）可儲存**，且更新該方案的 `note` 也通過。PR 2、PR 3 的 20 組測試保持通過。

## 階段 C：路線資料處理（純函式，全部要有單元測試）
放在 `src/legs/`（名稱可自訂），不依賴畫面：
1. **折線**：解碼（precision 6／7，沿用 spike）、以 precision 6 重新編碼、簡化（容許值約 5 m，可用 `@turf/simplify` 或自寫 Douglas–Peucker）。每段編碼後 > 20,000 字元時加大容許值重試。測試：編碼→解碼來回一致、超長折線會被壓到上限內。
2. **方式對應**（§5）：各種鐵路（`RAIL`、`HIGHSPEED_RAIL`、`LONG_DISTANCE`、`NIGHT_RAIL`、`REGIONAL_RAIL`、`REGIONAL_FAST_RAIL`、`SUBURBAN`）→ `train`；`SUBWAY`、`METRO` → `metro`；`TRAM` → `tram`；`BUS`、`COACH` → `bus`；`WALK` → `walk`；其他 → `other`。
3. **距離**：大眾運輸分段由解碼折線計算；步行分段用 API 的 `distance`。
4. **分段轉換**：Transitous 的每個 leg → `Segment`：`line` 取 `displayName`，沒有時用 `routeShortName`；`headsign`；`fromName`／`toName` 取站名（起訖為 `START`／`END` 或步行端點時存 null）；`platform` 取 `track`，沒有時用 `scheduledTrack`，都沒有存 null；`stops` ＝ `intermediateStops` 數 ＋ 1（步行為 null）；長度依 §5 截斷（路線名稱 50、方向與站名 200、月台 20）。超過 16 段的行程直接略過。
5. **平日日期**（§7.5）：依行程時區（`trips.timezone`）取得今天的日期，從明天起找最近的週一至週五，回傳該日期與當地 10:00 對應的 UTC 時間。測試：週五查→下週一、週六查→週一、週日查→週一、夏令時間切換週（Europe/Vienna 3 月最後一個週日前後）。
6. **搭法分組**（§7.5「查詢結果」）：
   - 只取出發時間落在查詢時段內的行程（平日白天：當地 10:00–12:00；現在出發：現在起 2 小時）。只有步行的行程不列入。
   - 依序搭乘的路線名稱組合（例：`U4 → 25`）為分組鍵；每組所需時間取各班總時間的**中位數**（四捨五入到分）；依中位數由短到長取前 3 組。
   - 每組以「總時間最接近中位數者中最早出發的一班」作為代表，用它的分段、轉乘次數（大眾運輸分段數 − 1）與總距離。
   - 班距：`departuresInWindow` ＝ 該組在時段內的出發班次數；平日白天顯示「以平日白天班次估算 · 約每 X 分一班」，X ＝ round(120 ÷ 班次數)；1 班時「此時段僅 1 班」。現在出發顯示「依 MM/DD HH:MM 查詢 · 接下來 HH:MM、HH:MM… 出發」（行程時區）。
   - 平日白天以表定時間（`scheduledStartTime`）計算；現在出發以 `startTime`（含即時資訊）顯示。
   - 測試用手寫或從公開地標實際回應裁減的固定資料（fixture），涵蓋：多組排序、中位數、只有 1 班、時段外的班次被排除、超過 3 組只取 3 組。
7. **距離判斷**：兩點直線距離（haversine）> 5 km（常數 `WALK_DRAFT_MAX_KM = 5`）→ 不查步行；重新定位提示的 100 m 門檻也寫成常數。
8. **分段格式檢查**（SPEC v2.7 §5「分段的格式檢查」，決策 AD）：寫成單一共用函式（例：`isValidSegments(segments)`），檢查段數 1–16，以及每段的欄位名稱、`mode` 值、各字串長度、折線 1–20,000 字元、數值非負或 null。單元測試涵蓋每一類不合法各至少一例、16 段合法通過。階段 E 的寫入前與讀取時都使用這個函式。

## 階段 D：Transitous 用戶端（§7.5「Transitous 使用規則」）
1. 單一模組統一送出所有 Transitous 請求：**同時最多一個進行中的請求**；有請求進行中時，所有查詢類按鈕顯示「查詢中」並停用。逾時 15 秒。
2. 只在以下操作呼叫，其他任何地方（載入畫面、切換天數、開啟面板、恢復網路）都**不可**呼叫：
   - 建立連線、建立回程 → 自動查一次步行草稿（每次建立一次）。
   - 按下「查詢大眾運輸」「現在出發」「重新查詢」「查詢」（補查待查詢的草稿）。
3. 每次按下大眾運輸類按鈕最多 2 次 `/plan`（第二次只用 `pageCursor` 補時段）。建立回程且原主要方案為大眾運輸時，步行草稿 1 次＋大眾運輸最多 2 次，依序送出。
4. 正式端點 `https://api.transitous.org/api/v6/plan`；不設定 `referrerPolicy: 'no-referrer'`（Transitous 以 Referer 識別來源）。
5. 離線時不送出：查詢類按鈕顯示為灰色，點擊提示「此功能需要網路」（§8.1）。

## 階段 E：連線與方案的操作（§7.3、§7.5、§8.1）
1. **建立連線**：地點詳情「從這裡出發 →」→ 進入選目的地狀態（畫面提示「選擇目的地」與取消按鈕）→ 點地圖標記或從清單選 → 建立 A→B。可選任何地點，包含候選清單與住宿。連線已存在時直接開啟。
   - 寫入：文件 ID `<fromPlaceId>_<toPlaceId>`，`setDoc(..., { merge: true })`，**不寫 `primaryOptionId`**（§5「連線規則」）。
   - 步行草稿依 §7.5「建立連線」第 2 點：≤ 5 km 查步行（`'walk'`）；> 5 km 或查無步行（`'straight'`，不送請求或請求無結果）；離線或失敗（`'pending'`）。
2. **連線面板**：點地圖上的連線或交通列開啟。內容：起訖地點與方向、步行草稿、全部方案（A／B／C 依 `createdAt`），操作：確認步行、查詢大眾運輸、現在出發、設為主要方案、刪除方案、刪除連線、建立回程、查詢（待查詢時）或重新查詢（草稿）。手動描線按鈕不放（PR 4b）。
3. **確認步行**：草稿為 `'walk'` 時才提供；存成一個步行方案（1 段 `walk`，`timeSource = 'transitous'`）。
4. **大眾運輸查詢**：結果列出最多 3 種搭法（所需時間、轉乘次數、總距離、分段摘要「步行 4 分 → U4 往 Heiligenstadt 12 分 → 步行 3 分」、班距、查詢日期），並**暫時畫在地圖上**比較（未儲存的樣式要和已存方案區分，例如半透明）。選定後存成方案，可依序存多個。查無路線顯示「查無大眾運輸路線」，不新增方案、草稿保留。
5. **主要方案**：連線第一次有方案時，以同一批次把 `primaryOptionId` 設為該方案；可在面板改選。刪除主要方案時，同一批次改為剩下方案中 `createdAt` 最早者，沒有方案時為 null。有任何方案後步行草稿隱藏（資料保留）。
6. **重新查詢**（大眾運輸方案）：以同一查詢依據重查，使用者選定後取代該方案的 `segments`、時間、距離、`queryDate`、`departuresInWindow`、`fetchedAt`；`note` 保留，`createdAt` 不變。
7. **建立回程**：反方向不存在時才顯示；建立 B→A（自動查步行草稿）；原主要方案為大眾運輸時，另以相同查詢依據查一次，結果暫時顯示供選擇，**不自動儲存**。
8. **刪除**：刪除方案、刪除連線都需確認；刪除連線時同一批次刪除其方案。**刪除地點**（PR 3 既有功能）改為同一批次刪除該地點、所有出發與到達的連線，以及這些連線的方案。
9. **天數變更不動連線**：換天、移回候選清單、排入／對調／清除日期、刪除天數，都不讀寫 `legs`、`legOptions`。
10. **重新定位提示**：地點重新定位後，步行草稿或任一方案的起點或終點與該地點相距 > 100 m 時，連線面板與地點詳情交通列顯示「路線可能不準，可重新查詢」（由畫面即時計算，不另存欄位）。
11. **顯示過濾**：任一端地點不存在的連線、所屬連線不存在的方案都不顯示（§5，離線同步先後造成）。**分段格式檢查**（階段 C 第 8 點）：存方案與重新查詢前檢查，不符時不寫入並顯示錯誤；讀取時任一段不符的方案不顯示、不參與主要方案與標籤計算，連線面板列出「N 個方案格式錯誤」並提供刪除（§5，決策 AD）。
12. **離線**（§8.1）：可建立連線與回程（`'pending'`）、選主要方案、刪除方案與連線、改方案備註；查詢類按鈕停用。寫入一律欄位層級更新，不整份覆寫（新建文件除外）。
13. **方案備註**：可編輯 `note`（≤ 5,000 字元）。票價、Google 數值等 4b 欄位不出現在畫面。

## 階段 F：地點詳情「交通」區塊（§7.3）
1. 列出此地點所有出發（→）與到達（←）的連線。
2. 每行：對方地點（天數色點；候選清單為空心灰點；住宿為中性深色點）、主要方案的方式圖示、時間、距離、方案數（例：「3 個方案」）；只有草稿時顯示草稿標籤內容（§7.5「時間標籤」）。
3. 依所需時間由短到長；「直線」「待查詢」排最後。
4. 點一行 → 地圖飛到該連線（涵蓋整條線）、展開全部方案、開啟連線面板。
5. 每行提供「建立回程」（反方向不存在時）。
6. 地點詳情加上「從這裡出發 →」按鈕。
7. 當日清單**不顯示**連線。

## 階段 G：地圖顯示（§7.5「地圖顯示」）
1. **顏色**：火車、地鐵、電車、公車、其他各一固定色，步行灰色，手動方案一色（4b 才會有手動方案，色值先配置）。色值放在 `src/map/style-config.ts`，須與天數調色盤（PR 3 的 12 色）明顯區隔。PR 說明附色票截圖（含天數色並排），供擁有者確認。
2. **線型**：步行草稿、直線、待查詢為虛線；確認的方案為實線（方案中的步行分段為灰色實線）。連線畫在 GeoJSON 圖層，位於地點標記之下。
3. **路線名稱**：大眾運輸分段沿線標 `line`（`symbol-placement: line`），zoom ≥ 14 才顯示（常數，可調整）。
4. **時間標籤**：每條畫出的連線在中段標主要方案的「方式圖示＋時間＋距離」，例「🚌 35 分 · 8.2 km」；大眾運輸取所需時間最長的非步行分段決定圖示。只有草稿：「🚶 約 12 分」；直線：「直線 4.2 km」；待查詢：「待查詢」。所有檢視都顯示，重疊時由 MapLibre 標籤碰撞自動隱藏（不可 `text-allow-overlap`）。
   - **注意**：底圖字型（`/basemap/fonts/` 的 PBF）不含 emoji，emoji 寫在 `text-field` 會顯示空白。方式圖示請以 `map.addImage` 加入的圖片（`icon-image`）搭配文字實作；中文「分」「直線」「待查詢」確認能正常顯示（MapLibre 的 CJK 本機字型）。
5. **主要方案與展開**：平常每條連線只畫主要方案（沒有方案時畫草稿）。點連線（或交通列）→ 展開該連線全部方案，各標 A／B／C 與所需時間，並開啟連線面板；可在面板切換主要方案。關閉面板後收回。
6. **哪些連線要畫**：
   - 只畫兩端地點都顯示在目前檢視中的連線。
   - 單日檢視：當天地點（含當天顯示的住宿）之間的全部連線。
   - 「全部」「候選清單」檢視：只畫**選取中地點**（開啟詳情中的地點）出發或到達的連線；沒有選取時不畫。
   - 「顯示所有路線」開關：只在「全部」「候選清單」檢視出現，開啟時畫出全部連線；**不保存**（只放在記憶體狀態），重開 App 回到關閉。
7. **資料來源標示**：連線面板與大眾運輸查詢結果底部顯示「路線：Transitous」並連結 https://transitous.org/sources/ 、© OpenStreetMap，以及本 App 原始碼連結 https://github.com/Teimmersche-code/travel-map （作為聯絡方式，不放 email）。地圖既有的 OSM attribution 保留。

## 自動測試與 Windows 驗證
- `npm run build`、`npm test`、`npm run test:rules`、`npm run test:worker`（Worker 本 PR 不改，確認照常通過），全部通過。
- Windows Chrome 搭配 Emulator 走過 §10.1 PR 4a 驗收標準電腦第 1–10 項，結果寫在「驗收自評」。
- 第 11 項：開 DevTools Network（篩選 `transitous`）錄一段操作——載入行程、切換天數、開關面板、恢復網路，確認**沒有任何請求**；建立一條連線只有 1 次；按一次查詢大眾運輸 ≤ 2 次。附截圖。
- 測試、fixture、seed 只用公開地標或虛構資料，不可寫入擁有者的實際行程規劃。

## 部署（每次部署前停下來等擁有者核准）
1. 先執行 `firebase use`、`firebase projects:list`，確認專案是 `travel-map-ba5ce`。
2. Rules 必須在 Emulator 測試全部通過後才部署。
3. `firebase deploy --only firestore:rules,firestore:indexes,hosting --project travel-map-ba5ce`。部署後確認索引豁免已出現在 Firebase 主控台（Firestore → 索引 → 單一欄位豁免），附截圖。
4. Worker 不變，不部署。

## 擁有者驗收（寫在 PR 說明，逐步列出）
使用正式環境的「測試行程」（虛構地點：測試A、測試C、兩間飯店、候選清單的米拉貝爾宮），依 §10.1「PR 4a 驗收標準」：
- **電腦 Chrome（正式站）**：第 1–11 項，逐步寫出操作與預期結果；需要的地點可在測試行程新增公開地標（例：薩爾斯堡主教堂、城堡、海爾布倫宮、慕尼黑中央車站）。第 6 項色值由擁有者確認。
- **iPhone 主畫面 App**：4 項。第 4 項飛航模式：建立連線 → 直線虛線標「待查詢」→ 恢復網路 → 確認沒有自動送出查詢 → 點「查詢」補上步行草稿。
- 提醒：歐洲時刻表 2026-12-13 換季，換季前查到的班次僅供參考（§7.5「時刻表限制」），不影響驗收。

## 執行方式
1. 依階段 A → G 進行。階段 A 有任一假設不成立就停下來回報。
2. 只在需要擁有者操作時停下：核准部署、實機與正式站驗收。
3. 每個階段結束都 commit、push，並寫實作紀錄。
4. 規格不清楚時，寫在 PR 說明的「疑問」欄並回報，不自行改設計。
5. 對話被摘要時，先重讀 `AGENTS.md` 與 `docs/tasks/pr4a.md`。
