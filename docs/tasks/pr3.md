# 任務：PR 3 天數與地點（docs/SPEC.md §10.1 PR 3，SPEC v2.4）

開始前先讀 `AGENTS.md`、`docs/SPEC.md`（§3.1、§5、§6、§7.2、§7.3、§7.4、§7.8、§8.1、§11、§12 決策 J、K、O–U）、`docs/STATUS.md`、`docs/spike-report.md` 第 6、9、10 項，以及 PR 0 可沿用的程式：`spike/worker/`（短網址 Worker 與 8 項單元測試）、`spike/src/google-maps.ts`、`spike/src/nominatim-search.ts`、`spike/src/search-support.ts`、`spike/src/photon-test.tsx`。spike 程式只作參考，搬進正式程式時要整理並補測試。

本 PR **不做**：交通段與「從這裡出發 →」（PR 4）、離線底圖切換與完整的離線驗收（PR 5）、照片與「準備離線」（PR 6）、可拖曳的三段式 iPhone 底部面板、封存、匯出 / 匯入（PR 7）。

## 分支與交付
- 分支：`pr3-places`（Claude 已從 `main` 建立，上面已有 SPEC v1.9–v2.3 的變更）。`git fetch` 後切換到此分支，`git pull` 再開始。
- 開始前請擁有者在 Windows 執行 `gh auth login`（2026-11-28 GitHub 帳號事件後，Codex 本機憑證已失效）。
- 每完成一個階段就 commit、push，並在 STATUS「實作紀錄」新增一則（只改這一節）。
- 完成後 `gh pr create --base main`，**不要合併**。
- 模型：階段 A（Worker、Durable Object）與階段 B（Rules）用 Astra（高），其餘用 Sol（高）。

## 階段 A：Worker 的 Nominatim 代理（決策 O，§7.4「外部服務使用規則」）
1. 把 `spike/worker/` 整理成正式的 `worker/`（Worker 名稱維持 `travel-map-shortlink`）。短網址的既有行為與 8 項單元測試全部保留。
2. 新增路由 `/nominatim/search` 與 `/nominatim/reverse`：
   - 參數允許清單。search：`q`、`limit`（≤ 10）、`viewbox`、`bounded`、`accept-language`、`addressdetails`、`namedetails`。reverse：`lat`、`lon`、`zoom`、`accept-language`、`addressdetails`、`namedetails`。不在清單內的參數一律拒絕（HTTP 400），`format` 由 Worker 固定為 `jsonv2`。其他路徑一律回 404。
   - Origin 檢查沿用短網址的允許清單（正式站與本機開發）。
3. Durable Object（SQLite 後端，`wrangler.toml` 用 `new_sqlite_classes`；Workers 免費方案可用）作為**全域唯一**的協調者，所有 Nominatim 請求都經過同一個物件實例（固定名稱）：
   - **節流**：保存「下一個可送出時間」。收到請求時先分配時段再 `await`，相鄰兩次出站請求間隔 ≥ 1,100 ms。需等待超過 5 秒的請求，直接回 HTTP 429 `{ "error": "busy" }`。
   - **快取**：以正規化後的參數為鍵（參數排序、`q` 去頭尾空白、連續空白合併為一個、轉小寫）存在 DO 的 SQLite，保留 30 天。快取命中不送出請求，也不占用節流時段。只快取 HTTP 200 的回應。
   - **每日上限**：依 UTC 日期計數出站請求，超過 1,000 次回 HTTP 429 `{ "error": "daily_limit" }`。
   - 上游回 429、5xx 或逾時（10 秒）時，回 HTTP 503 `{ "error": "upstream" }`，不重試。
4. 出站請求帶 `User-Agent: travel-map/<版本> (+https://github.com/Teimmersche-code/travel-map)` 與 `Referer: https://travel-map-ba5ce.web.app/`。不可放任何 email。
5. 環境變數：`NOMINATIM_ENABLED`（`"true"` / `"false"`，預設 `"true"`）與 `NOMINATIM_BASE_URL`（預設 `https://nominatim.openstreetmap.org`）。停用時回 HTTP 503 `{ "error": "disabled" }`。在 `worker/README.md` 用中文寫明：如何在 Cloudflare 主控台修改這兩個變數，且修改後不需要重新部署 App。
6. 單元測試（SPEC §10.1 PR 3 驗收，全部要通過）：
   - 多個並行請求送出的間隔皆 ≥ 1 秒
   - 快取命中不送出請求
   - 排隊逾時回忙碌
   - 每日上限
   - 停用開關，以及更換上游端點
   - 非允許的路由、參數與 Origin 被拒
   - 出站請求的 User-Agent 與 Referer 正確
   - 短網址的原有測試照常通過
7. **部署後立刻做一次實測（決策 O 的風險確認）**：
   - 部署前先列出帳號內現有的 Workers，確認名稱。wrangler 在沙箱外執行，需擁有者核准；不可執行任何刪除指令；不可修改其他 Workers 或帳號設定。
   - 部署後從正式站 Origin 經 Worker 查一次 `Salzburger Dom`。
   - **若 Nominatim 回 403、封鎖頁，或連續失敗：停下來回報，不可改回瀏覽器直連，也不可繼續後面的階段。**

## 階段 B：Security Rules（days、places 欄位驗證）
1. `days`：`date` 為 `YYYY-MM-DD` 或 null；`title` 長度 ≤ 100；`color` 為 `#RRGGBB`；`order` 為數字。不可有 §5 以外的欄位。
2. `places`：依 §5 驗證型別、長度與列舉值。範圍：`lat` −90～90、`lng` −180～180；`category` 為 7 種之一；`dayId` 為字串或 null；`links` ≤ 20 筆、每筆的 `url` 以 `https://` 或 `http://` 開頭。長度上限由你決定（例：`name` ≤ 200、`note` ≤ 5,000），寫在 PR 說明。另外檢查：
   - `updatedBy == request.auth.uid`、`updatedAt == request.time`
   - `checkInDate`、`checkOutDate` 只有 `lodging` 可以不是 null
3. 封存行程禁止寫入的既有規則保留。
4. Emulator 測試：合法的建立與更新通過；每類不合法的欄位各至少一例被拒；非成員不可寫；PR 2 的 15 組測試保持通過。
5. 「一個日期只對應一個天數」無法用 Rules 檢查，由 App 以交易（transaction）或批次寫入處理，寫在 PR 說明。

## 階段 C：天數（§7.8）
1. 新增天數（日期可留空）、修改標題與顏色、刪除天數（需確認）。
   - 顏色預設由調色盤自動指派。調色盤要 10 色以上、彼此容易分辨，在 PR 說明附色票截圖。
2. 天數切換列：「全部」→ 已排日期（依日期排序，顯示「3/11（三）」＋標題）→ 未排日期（依 `order` 排序，虛線外框）→ 候選清單。行程沒有日期時，不顯示日期相關欄位。
3. 排入日期、對調日期、移回未排日期，依 §7.8「操作」實作。排入的日期已有其他天數時，提供「對調」與「取消」。日期限定在行程期間內；行程沒有日期時可選任一天。
4. **刪除天數時，該天的地點移到候選清單**，確認對話框寫明「N 個地點會移到候選清單」。
5. **離線造成的日期重複（SPEC v2.4 決策 U，§7.8）**：排入、對調前依本機資料檢查是否已被占用；同步後同一日期有兩個天數時，天數切換列標示 ⚠️，點選後提示並提供「移回未排日期」「改日期」。不新增資料結構與 Rules 檢查。補單元測試（偵測重複的邏輯）。

## 階段 D：新增地點（§7.4）
1. **單一輸入框**，自動判斷輸入內容：完整網址（決策 T）、短網址（決策 J、S）、名稱或地址文字。收合區提供「其他方式：輸入座標」。
2. **打字建議（決策 R）**：輸入 3 個字元以上、停頓 300 ms 才送出；Photon 取 10 筆，請求中以 `osm_tag` 排除 `highway`；App 依 §7.4 的類型順序重排後顯示前 5 筆。清單最後固定一行「沒看到？按搜尋看完整結果」。
   - 同一字串本機快取；同時只有一個進行中的請求，新請求送出前取消舊的。
   - Photon 失敗時不顯示建議，其他功能照常。
3. **正式搜尋（決策 O、P）**：
   - 前端只呼叫 Worker，**`src/` 內不可出現 `nominatim.openstreetmap.org`**。同時只有一個進行中的請求；同一查詢使用本機快取。
   - 參數固定 `accept-language=de,en`、`namedetails=1`、`addressdetails=1`。地圖不是世界全圖時，帶 `viewbox`（目前畫面範圍）與 `bounded=0`。
   - 結果清單：第一行當地名稱，第二行繁體中文名稱，再加上類型（中文對照表）與地址摘要。
   - 中文名稱依序取 `name:zh-Hant`、`name:zh-TW`、`name:zh`，以 OpenCC `s2twp`（或同等的簡轉繁，台灣用字）轉換。轉換程式用動態 import，只在搜尋時載入；在 PR 說明記錄它增加的下載大小。
   - 座標相距 20 m 以內的結果合併為一筆；同一 OSM 物件只列一次；最多 5 筆。
   - 名稱搜尋的結果**不顯示精度、不顯示警告**。
   - Worker 回 `busy`、`daily_limit`、`upstream`、`disabled` 時，各顯示中文說明，並提示改用 Google Maps 網址或座標。**不可改為直接呼叫 Nominatim。**
4. **短網址（決策 J、S）**：經 Worker 展開後，依 §7.4「短網址展開後的處理」執行。
   - 名稱與地址的切分：中英交界優先，其次德文街名字尾。
   - 沒有地址的地點：先去除國名，以原文搜尋一次，再以簡體搜尋一次。
   - 每次貼上最多 2 次 Nominatim 請求。
   - 把 PR 0 第 9 項的實例與各分支情況寫成單元測試。實例可用 `spike-report.md` 已記載的公開地標：「海爾布倫宮 Fürstenweg 37, 5020 Salzburg, 奧地利」、「美泉宮 Schönbrunner Schloßstraße 47」、「奧地利哈爾施塔特」。
5. **完整網址（決策 T）**：座標取用的優先順序不變（`!3d!4d` 優先，其次 `@`，並提示精度）。`/place/` 段以第一個逗號切分，前段是名稱、後段是確認畫面顯示的地址。需要時再套用中英交界規則。寫單元測試。
6. **搜尋不到時**：依 §7.4「搜尋不到時」，顯示建議、「用地址建立」（顯示門牌 / 街道 / 區域精度與警告）、貼網址的提示。
7. **位置確認（§7.4，決策 K）**：
   - 地圖放大到 zoom 17 顯示圖釘，並顯示地址與定位來源。
   - 「在 Google Maps 開啟」：用座標組 URL，例如 `https://www.google.com/maps/search/?api=1&query=<lat>,<lng>`。這只是開啟網址，不是呼叫 API。
   - 三個按鈕：確認位置、微調位置、重新選擇。
   - 微調：準星固定在畫面中央，拖動地圖；完成後經 Worker reverse 查一次地址，定位來源加註「（已微調）」。
   - 圖釘與所有已存在的標記都不可拖曳。
   - 地址定位精度為街道或區域、或來源是「Google Maps 網址（地址定位）」時，顯示偏差提示。
8. **表單**：
   - 名稱預填規則：名稱搜尋為「中文名 當地名」，沒有中文名時只填當地名；Google Maps 網址只填名稱段。
   - 其他欄位：分類、天數或候選清單、預計時間、停留時間、營業時間、票價、備註、連結。
   - 分類選 `lodging` 時，改為填入住日期與退房日期，不顯示天數與順序（§5 住宿規則）。
9. **離線時停用**：搜尋、新增、重新定位、刪除地點與天數、新增天數，按鈕顯示為灰色，點擊時提示「此功能需要網路」（§7.4、§8.1）。完整的離線驗收在 PR 5。
10. 畫面上顯示 OSM attribution；打字建議清單附 Photon（komoot）與 OSM 的標示。

## 階段 E：地點清單、詳情、編輯（§7.2、§7.3）
1. **當日清單**：
   - 住宿依 §5 規則置頂；換飯店日，退房在最上、入住在最下。
   - 景點依 `order` 排列，可調整順序：拖曳把手要和清單捲動分開，並提供不拖曳的替代操作，例如「上移」「下移」。
   - 「全部」檢視依天數分組。
2. **詳情面板**：
   - 顯示 §7.3 的所有欄位，照片列除外。
   - 按鈕：「在 Google Maps 開啟」、編輯、移到其他天、移到候選清單、重新定位、刪除（需確認）。
   - 重新定位：用同一個輸入框與同一個確認步驟。
3. **iPhone 版面**：本 PR 先用簡單的下方面板，可在「收合」與「展開」兩段之間切換。可拖曳的三段式面板在 PR 7 實作。iPad 與桌機用左右分欄（§7.2）。
4. **寫入方式**：一律用欄位層級的 `updateDoc`，不整份覆寫（§8.1）。調整順序只更新受影響地點的 `order`。

## 階段 F：地圖
1. **標記**：
   - 一般地點：圓形，填入該天的代表色，內含當日順序數字。
   - 住宿：房屋形狀、中性深色，依 §5 在入住期間每天顯示。
   - 候選清單的地點：灰色、無數字，只在「全部」與「候選清單」檢視中顯示。
2. **地圖顯示範圍（決策 Q，§7.2）**：
   - 有地點時，縮放到涵蓋目前選擇的所有地點（含住宿），並保留邊距，避免被天數列和面板遮住；只有一個地點時用 zoom 15。
   - 沒有地點時顯示世界全圖。
   - 使用者拖動後以其畫面為準，直到切換天數。
   - 拿掉 PR 1 固定在薩爾斯堡的初始位置。
3. **清單與地圖連動**：點清單項目，地圖飛到該點並開啟詳情；點標記，清單捲到該項（§3.1 第 6 項）。
4. **底圖樣式微調（擁有者 2026-11-30 同意，只改 `src/map/style-config.ts`）**：
   - ① 維也納 z15 要看得到 Stephansdom，與薩爾斯堡 z15 的 Salzburger Dom 一致：調整主教堂一類大型地標的 rank 門檻或 minzoom，不可因此多出一般教堂。
   - ② 小水體名稱（噴泉、小水池，例：Pegasusbrunnen、Amphibienteich）延後到 z17 才顯示；河流與大型湖泊的名稱不變。
   - 在 PR 說明附修改前後的截圖：薩爾斯堡、維也納市中心，z15 與 z17 各一張。

## 自動測試與 Windows 驗證
- `npm run build`、`npm test`、`npm run test:rules`，以及 Worker 的測試，全部通過。
- **打字建議排名比較（決策 R）**：用 PR 0 第 10 項的 5 組部分名稱（`Mirab`、`Hohensal`、`Stephans`、`Viktual`、`Schönbr`），在 Windows Chrome 比較修改前後目標景點的排名，列成表格放進 PR 說明。
- 測試與 seed 只能使用公開地標或虛構資料，不可寫入擁有者的實際行程規劃。

## 部署（每次部署前停下來等擁有者核准）
1. Worker：見階段 A 第 7 點。
2. Firestore Rules 與 Hosting：
   - 先執行 `firebase use`、`firebase projects:list`，確認專案是 `travel-map-ba5ce`。
   - 再執行 `firebase deploy --only firestore:rules,hosting --project travel-map-ba5ce`。
   - Rules 必須在 Emulator 測試全部通過後才部署。

## iPhone 實機（寫在 PR 說明，逐步列出；擁有者一次測完）
使用正式環境的「測試行程」，在主畫面 App 中測試：
1. 新增天數：一個已排日期、一個未排日期。測試排入日期、對調日期、移回未排日期。
2. 用四種方式各新增一個地點：
   - 名稱搜尋
   - 用地址建立
   - Google Maps App 分享的短網址
   - Safari 繞路取得的完整網址

   每次都經過位置確認，其中至少一次使用「微調位置」。
3. 名稱搜尋的結果顯示當地名稱＋繁體中文；建立時名稱預填正確。
4. 新增一間住宿（含入住、退房日期），確認入住期間每天都顯示。
5. 標記依天數上色、順序數字正確；清單與地圖互相連動；切換天數時地圖重新縮放。
6. 飛航模式下，搜尋與新增的按鈕顯示為灰色並出現提示。
7. 以實際地點檢視底圖樣式（待確認議題「底圖樣式再檢視」）。

## 執行方式
1. 依階段 A → F 進行。階段 A 部署後的實測沒有通過，就停下來。
2. 只在需要擁有者操作時停下：核准部署、iPhone 實測。
3. 每個階段結束都 commit、push，並寫實作紀錄。
4. 規格不清楚時，寫在 PR 說明的「疑問」欄並回報，不自行改設計。
5. 對話被摘要時，先重讀 `AGENTS.md` 與 `docs/tasks/pr3.md`。
