# 任務：PR 7a 多行程與資料管理（docs/SPEC.md §10.1 PR 7a，SPEC v5.1）

開始前先讀 `AGENTS.md`、`docs/SPEC.md`（§3.1 第 9 項、§5〔`trips` 欄位、「刪除的連帶處理」〕、§6、§6.1、§7.1 全節、§7.6、§7.7、§8、§8.1、§8.2、§10.1 PR 7a、§12 決策 BB、BD、BE、BF）、`docs/STATUS.md`（目前階段），以及現有程式：`src/trips/TripList.tsx`、`src/trips/TripScreen.tsx`（`TripSettings`）、`src/trips/TripWorkspace.tsx`、`src/trips/data.ts`、`src/firebase/cascade.ts`（`deleteTripCascade`）、`src/firebase/delete-size.ts`、`src/firebase/client.ts`、`src/firebase/operations.ts`、`src/firebase/write-notices.ts`、`src/firebase/diagnostics.ts`、`src/photos/`（`process.ts`、`cache.ts`、`data.ts`、`PlacePhotos.tsx`）、`src/legs/segments.ts`、`src/offline/`（`OfflineMaps.tsx`、`catalog.ts`、`regions.ts`、`edit-regions.ts`、`storage.ts`）、`src/Account.tsx`、`src/main.tsx`、`firestore.rules`、`test/rules/`。

本 PR **不做**（留給 PR 7b 版面整理）：iPhone 底部面板、細節修整、整體版面與配色、「待確認議題」中的版面問題（重新定位不再反查地址、帳號設定頁顯示登入帳號等）。本 PR 新增的畫面先做**功能完整的簡單版面**，沿用現有樣式，之後由 7b 依設計稿統一調整。

## 分支與交付
- 分支：`pr7a-trips`（Claude 已從 `main` 建立；上面已有 SPEC v5.1、STATUS 與本任務檔）。`git fetch` 後切換到此分支，`git pull` 再開始。
- 每完成一個階段就 commit、push，並在 STATUS「實作紀錄」新增一則（只改這一節）。
- 完成後 `gh pr create --base main`，**不要合併**。PR 說明依 `AGENTS.md` 格式，「驗收自評」逐條對照下方「驗收標準」。
- 模型：Sol（高）。
- 新增套件只限 zip 讀寫（建議 `fflate`，固定版本號）。其他功能不新增套件。

## 共通規則
- 本 PR 的所有新操作（封存、取消封存、刪除已封存行程、釋放照片空間、從 zip 還原、JSON 匯出、JSON 匯入、清除手機快取、計算用量）**都需要網路**。離線時按鈕為灰色，點擊提示「此功能需要網路」（§8.1，沿用現有 `offlineHint`）。
- 所有寫入經過既有的 `observeResult`／寫入提示機制（PR 5 決策 AO）。
- 進行中的長時間作業（刪除、釋放、還原、匯入）顯示進度；失敗時提示原因，並可再按一次從剩下的部分繼續。
- 測試、fixture 只用虛構資料；不提交任何真實行程、匯出檔或照片（`.gitignore` 已排除 `*.export.json`，另加入 `*.photos.zip`）。

## 階段 A：封存與取消封存（§6、§7.1「行程封存」）
1. **Rules**：行程文件新增「擁有者封存／取消封存」的更新條件，加在 `editMemberTrip`：
   - 呼叫者為擁有者；一次只改 `status`、`archivedAt`、`updatedAt`；`updatedAt == request.time`。
   - 封存：`active` → `archived`，`archivedAt == request.time`。
   - 取消封存：`archived` → `active`，`archivedAt == null`。
   - `photosPurged` 不變（由階段 C 的規則處理）。
2. **行程設定**（擁有者、行程為一般狀態）：「封存行程」按鈕。確認文字：「封存後行程變為唯讀，所有成員都無法修改，並移到列表底部的「已封存」。照片照常保留。之後可取消封存。」
3. **已封存的行程**（所有成員）：
   - 行程畫面頂端顯示「已封存（唯讀）」。
   - 隱藏或停用所有寫入操作：新增／編輯／刪除地點與天數、重新定位、建立連線、所有查詢與方案操作（查詢結果無法儲存，一併停用）、手動描線與修改路線、照片的加入／刪除／說明／順序、離線地圖清單編輯、邀請、移除成員、編輯行程。地圖、清單、詳情、連線面板、照片全螢幕檢視照常可看。
   - 行程設定（擁有者）：顯示「取消封存」「釋放照片空間」（階段 C）「刪除行程」（階段 B）。
4. **不主動讀取**：App 不對已封存的行程建立子集合監聽，只有使用者點開該行程時才讀取（行程列表照常讀取行程文件本身）。
5. **§7.7 離線地圖**：離線地圖管理畫面中，只被已封存行程使用的檔案標示「可刪除」。
6. Emulator 測試：擁有者可封存、取消封存；旅伴不可；封存時改其他欄位被拒；`archivedAt` 非 `request.time`／非 null 被拒；封存後成員對天數、地點、連線、方案、照片的建立與修改皆被拒（既有測試若已涵蓋則補上缺的部分）。

## 階段 B：行程列表（§7.1）
1. 顯示可存取的行程卡片：名稱、日期、離線狀態。**離線狀態**＝行程 `offlineRegions` 在本機已下載的張數，例「離線地圖 2/2」「離線地圖 1/2（需更新 1）」「未設定離線地圖」（沿用 PR 5 的 `catalog`，只讀本機紀錄，不送網路請求）。
2. 排序：進行中與即將出發的行程置頂，依出發日期排序；已結束的行程在後；未定日期的行程排在有日期的行程之後（現有 `tripGroup` 已有雛形，對照 §7.1 確認）。
3. 已封存的行程收合在列表底部的「已封存（N）」區，點開才展開；卡片樣式與一般行程相同，另標「已封存」。
4. 列表底部新增「匯入行程」（階段 F，限可建立行程的帳號）。

## 階段 C：刪除已封存的行程（§5「刪除的連帶處理」，決策 BF）
1. 擁有者在已封存行程的設定按「刪除行程」，確認文字同一般刪除，**只確認一次**。
2. App 先取消封存（階段 A 的更新），成功後呼叫既有 `deleteTripCascade`，顯示進度。
3. 中途失敗時行程維持一般狀態，提示「刪除未完成，行程已取消封存。請連網後再次刪除剩下的資料。」再按一次刪除即可完成。
4. 不需修改 Rules（決策 BF：封存狀態不另開例外）。

## 階段 D：釋放照片空間與從 zip 還原（§7.1，決策 BF）
### 釋放照片空間（擁有者、行程已封存、`photosPurged == false`）
1. **Rules**：
   - 照片刪除：在既有條件外，另允許**擁有者**刪除**已封存**行程的照片（§6 唯一例外）。旅伴對已封存行程的照片刪除仍被拒。
   - 行程文件：擁有者在 `archived` 時可把 `photosPurged` 由 `false` 改為 `true`；在 `active` 時可由 `true` 改為 `false`（還原完成）。一次只改 `photosPurged`、`updatedAt`，`updatedAt == request.time`。
2. **流程**（設定頁「釋放照片空間」）：
   1. 說明文字：「會先把這個行程的所有照片打包成 zip 存到手機，確認存好後再從雲端刪除。之後可用這個 zip 還原。」並顯示照片張數。
   2. 「產生 zip」：逐一地點從伺服器讀取全部照片（`getDocsFromServer`），顯示進度「照片 N/N」。
   3. zip 內容：`manifest.json` 與 `photos/<placeId>/<photoId>.jpg`（JPEG 已壓縮，zip 內不再壓縮）。`manifest.json`：
      ```json
      { "format": "travel-map-photos", "version": 1, "tripId": "…", "tripName": "…", "exportedAt": "ISO 時間",
        "photos": [{ "file": "photos/<placeId>/<photoId>.jpg", "photoId": "…", "placeId": "…", "placeName": "…",
                     "caption": "…", "order": 0, "width": 1280, "height": 960, "bytes": 281234 }] }
      ```
   4. 儲存：支援檔案分享時（`navigator.canShare({ files })`，iPhone 主畫面 App）以分享選單存到「檔案」；否則以下載方式儲存。檔名 `<行程名稱>-照片-YYYYMMDD.photos.zip`（檔名不可用的字元改為 `-`）。
   5. 儲存後顯示勾選框「我已確認 zip 已存好」，勾選後「刪除照片」才可按。
   6. 「刪除照片」：逐地點分批刪除（每批 ≤ 5 張，沿用 PR 6 `photoBatchSize`），顯示進度。全部刪除後以計數查詢確認每個地點皆為 0，才寫入 `photosPurged = true`。中途失敗可再按一次繼續（已產生的 zip 仍有效，不需重新產生；若重新產生，只包含伺服器上剩下的照片，提示使用者保留兩個 zip）。
3. **顯示**：`photosPurged == true` 的行程，地點詳情的照片區塊只顯示「照片已移出，可從 zip 還原」，不提供加入照片。

### 從 zip 還原照片（擁有者、`photosPurged == true`）
1. 已封存時，設定頁顯示「還原照片前需先取消封存」與「取消封存」按鈕；取消封存後才顯示「從 zip 還原照片」（決策 BF）。
2. 選擇 zip（`<input type="file" accept=".zip,application/zip">`），App 解析 `manifest.json`：
   - `format`、`version` 不符或檔案損壞：提示「這不是本 App 產生的照片 zip」，不寫入。
   - `tripId` 與目前行程不同：提示並詢問是否仍要依地點 ID 還原（地點 ID 不存在者一律略過）。
   - 每張照片：對應地點已被刪除 → 略過並列出（地點名稱、檔名）；JPEG 不符 PR 6 的檢查（> 900,000 bytes、含 APP1／APP13、無法解碼）→ 略過並列出；同一地點超過 5 張 → 依 `order` 保留前 5 張，其餘列出。
3. **空間檢查**：還原前以階段 E 的用量估計加上 zip 內照片的 bytes 合計，超過 1 GiB 時提示「Firestore 空間不足，無法還原」並不寫入（§7.1）。
4. **寫入**：使用 manifest 的原 `photoId` 作為文件 ID；已存在的照片略過（中途失敗再執行時不會重複）。`caption`、`order`、`width`、`height` 依 manifest；`createdBy` 為目前使用者、`createdAt`／`updatedAt` 為伺服器時間（沿用照片 Rules，不改）。分批寫入（每批 ≤ 5 張），顯示進度。
5. 全部處理完成後寫入 `photosPurged = false`，並列出略過的項目。行程維持一般狀態。
6. Emulator 測試：擁有者可刪除已封存行程的照片、旅伴不可；`photosPurged` 只能在封存時由 `false`→`true`、在一般狀態時由 `true`→`false`，旅伴皆不可，同時改其他欄位被拒。單元測試：manifest 解析與驗證、略過規則（地點不存在、JPEG 不符、超過 5 張）、檔名清理。

## 階段 E：清除手機快取與用量顯示（§7.1「清除手機快取」、§8.2）
放在帳號設定頁（`/settings`），同步診斷開關仍維持在最下方。
1. **手機上的離線資料**：顯示 `navigator.storage.estimate()` 的已使用量（約 X MB），註明包含行程資料、照片與離線地圖。
2. **「清除手機上的離線資料」**：
   - 停用條件：離線；有未同步的變更（沿用現有未同步計數）時停用並提示「還有 N 筆變更未同步，請連網同步後再清除」。
   - 警告：「清除後，所有行程在沒有網路時都將無法查看，直到重新執行『準備離線』。雲端資料不受影響；離線地圖不會被清除。」
   - 今天落在任一一般狀態行程的出發～結束日期內時（旅途中），再確認一次：「目前在旅途中，建議改為只刪除特定的離線地圖。仍要清除嗎？」
   - 執行：`terminate(db)` → `clearIndexedDbPersistence(db)` → 重新載入 App。重新載入後提示「已清除。請對即將使用的行程重新執行『準備離線』。」
   - 離線地圖檔（OPFS）不清除。
3. **Firestore 儲存用量估計**（只顯示給可建立行程的帳號，即擁有者）：
   - 「計算用量」按鈕（需網路，**只在按下時計算**，不自動執行）。
   - 對擁有者的每個行程（含已封存）：照片以每個地點的計數查詢（`getCountFromServer`）取得張數；非照片文件（天數、地點、連線、方案、邀請）從伺服器讀取後以 `delete-size.ts` 的算法估計大小。
   - 照片大小＝張數 × 平均大小：平均大小取本機快取中照片的實際平均；本機沒有照片時以 300,000 bytes 計。
   - 顯示：「約 X MB／1 GiB（Y%）· 照片 N 張 · 估計值」，並列出各行程的估計值（大到小）。
   - 計算邏輯寫成純函式，附單元測試。階段 D 的還原空間檢查共用此估計。
4. Hosting 傳輸提示已於 PR 5 完成，不需修改。

## 階段 F：JSON 匯出／匯入（§3.1 第 9 項、§10.1 PR 7a）
### 匯出（所有成員，含已封存行程）
1. 行程設定「匯出行程（JSON）」：從伺服器讀取最新的行程、天數、地點、連線、方案後產生檔案。
2. 格式：
   ```json
   { "format": "travel-map-trip", "version": 1, "exportedAt": "ISO 時間",
     "trip": { "name": "…", "startDate": null, "endDate": null, "timezone": "…", "offlineRegions": [] },
     "days": [{ "id": "…", "date": null, "title": "…", "color": "#…", "order": 0 }],
     "places": [{ "id": "…", "name": "…", "...": "§5 places 的欄位（不含 updatedAt、updatedBy）" }],
     "legs": [{ "id": "…", "...": "§5 legs 的欄位（不含 updatedAt、updatedBy）" }],
     "legOptions": [{ "id": "…", "...": "§5 legOptions 的欄位（不含 updatedAt、updatedBy）" }] }
   ```
   - **不含**照片、成員、邀請、`status`、`archivedAt`、`photosPurged`、`ownerUid`。
   - 時間欄位（`draftFetchedAt`、`fetchedAt`、`legOptions.createdAt`）以 ISO 字串輸出。
   - 檔名 `<行程名稱>-YYYYMMDD.export.json`；儲存方式同階段 D（分享選單或下載）。
### 匯入（可建立行程的帳號，從行程列表）
1. 選擇 JSON 檔後**先完整檢查再寫入**：格式與版本、所有欄位的型別與長度（與 Rules 相同的條件）、方案分段（`segments.ts` 的共用檢查，決策 AD）、離線地圖清單（`edit-regions.ts` 的檢查，決策 AX）、天數與地點的參照（`dayId` 不存在者改為候選清單並列出）。任何錯誤：顯示第一個錯誤的位置與原因，**不寫入任何資料**。
2. 建立**新行程**（擁有者為目前使用者，名稱沿用，可之後改名），所有文件使用新 ID，並依新 ID 重新對應 `dayId`、`fromPlaceId`／`toPlaceId`、連線文件 ID（`<from>_<to>`）、`legOptions.legId`、`primaryOptionId`。
3. 方案的順序（A／B／C 依 `createdAt`）與主要方案必須與匯出時相同。匯出檔的 `createdAt` 只用來決定匯入時的寫入順序，不寫回原值。`createdAt` 由 Rules 規定為 `request.time`，同一批次寫入會相同：同一連線的方案依原順序分批寫入，或採其他不改 Rules 的做法，寫在 PR 說明。
4. 分批寫入（方案每批 ≤ 8 份，沿用 `optionBatchSize`），顯示進度。中途失敗時提示「匯入未完成」，並提供「刪除未完成的行程」（呼叫 `deleteTripCascade`）。
5. 單元測試：匯出 → 匯入 → 再匯出，兩份 JSON 除 ID、`exportedAt` 與 `legOptions.createdAt` 外完全相同（ID 以對應表正規化後比對）。`legOptions.createdAt` 由 Rules 規定為寫入時的伺服器時間，匯入後必然不同，改為另外驗證：每條連線的方案 A／B／C 順序與主要方案和匯出時一致。各種錯誤檔案被拒且不寫入。

## 自動測試與 Windows 驗證
- `npm run build`、`npm test`、`npm run test:rules`、`npm run test:worker`，全部通過。
- Windows Chrome（Emulator 或正式站皆可，以虛構資料）：封存／取消封存、已封存唯讀畫面、刪除已封存行程、釋放照片空間（下載 zip）與還原、清除手機快取、計算用量、匯出與匯入，各附截圖。

## 部署（部署前停下來等擁有者核准）
1. 先執行 `firebase use`、`firebase projects:list`，確認專案是 `travel-map-ba5ce`。
2. 本 PR 有改 Rules：Emulator 全數通過後，部署 `firebase deploy --only hosting,firestore:rules --project travel-map-ba5ce`。部署 Hosting 時保留 `/tiles/` 上的離線檔（salzburg、berchtesgaden），部署後確認兩檔仍可下載，方法寫在實作紀錄。
3. 索引與 Worker 不變，不部署。

## 驗收標準（對照 SPEC §10.1 PR 7a）
1. 釋放照片空間後，Firestore 中該行程無照片文件；從 zip 還原後照片回到原地點（說明、順序相同），`photosPurged` 回到 `false`。
2. 匯出後匯入到新行程，內容一致（JSON 不含照片）：天數、地點、連線、方案（含順序與主要方案）、離線地圖清單皆相同。
3. 封存後所有成員無法修改（畫面停用＋Rules 拒絕），照片照常可看；取消封存後恢復；已封存行程收在列表底部。
4. 刪除已封存的行程：確認一次即完成，Firestore 無殘留子文件（決策 BB、BF）。
5. 清除手機快取：有未同步變更時停用；清除後重新載入，雲端資料不變，離線地圖仍在。
6. 用量估計可計算並顯示；還原前空間不足時提示。
7. 行程列表顯示名稱、日期、離線狀態，排序符合 §7.1。
8. Rules 的 Emulator 測試（階段 A、D）與各純函式的單元測試全部通過。

## 擁有者驗收（寫在 PR 說明，逐步列出）
使用正式環境；需要寫入的測試一律用**暫時建立的虛構行程**，不要動到「測試行程」的資料。PR 說明寫明要在 Firebase 主控台看的路徑。
- **電腦 Chrome（正式站）**：
  1. 匯出「測試行程」JSON → 匯入成新行程 → 對照兩個行程的天數、地點、連線、方案（含 A／B／C 順序與主要方案）。之後把匯入的新行程當作下列測試用的暫時行程（加一兩張照片）。
  2. 封存暫時行程：列表移到「已封存」、畫面唯讀、照片可看；以「旅伴測試」帳號（另一個瀏覽器）確認也是唯讀。
  3. 釋放照片空間：下載 zip、勾選確認、刪除照片；主控台確認該行程地點下無 `photos`；地點詳情顯示「照片已移出，可從 zip 還原」。
  4. 還原：先取消封存，再選 zip 還原；照片回到原地點，說明與順序相同。
  5. 帳號設定頁「計算用量」顯示估計值。
  6. 再封存暫時行程後刪除：確認一次即完成；主控台 `trips` 只剩原有行程，無殘留。
- **iPhone 主畫面 App**（記錄 iOS 版本）：
  1. 行程列表：卡片顯示離線狀態；已封存區可展開。
  2. 匯出 JSON：分享選單出現，可存到「檔案」。
  3. 釋放照片空間的 zip 以分享選單存到「檔案」；還原時從「檔案」選取該 zip 成功（可用另一個暫時行程測）。
  4. 清除手機上的離線資料：有未同步變更時停用；清除後 App 重新載入並提示「準備離線」；離線地圖仍在（離線地圖管理顯示已下載）。
  5. 離線時本 PR 的按鈕皆為灰色並提示「此功能需要網路」。

## 執行方式
1. 依階段 A → F 進行；A 完成後 B、C 可接著做；D、E 互相依賴（還原的空間檢查），E 的估計函式可先寫。
2. 只在需要擁有者操作時停下：核准部署、實機與正式站驗收。
3. 每個階段結束都 commit、push，並寫實作紀錄。
4. 規格不清楚或與現有程式衝突時，寫在 PR 說明的「疑問」欄並回報，不自行改設計。
5. 對話被摘要時，先重讀 `AGENTS.md` 與 `docs/tasks/pr7a.md`。

## 修正 1（2026-12-05，SPEC v5.2，決策 BG）
Claude 程式審查（`c15615e`）其餘項目通過，只有下列一項需修正。先讀 SPEC §7.1「釋放照片空間」「從 zip 還原照片」與 §12 決策 BG。

**問題**：刪除照片中途失敗且 App 被關閉（備份只存在記憶體）時，須重新產生 zip，新 zip 只含剩下的照片。目前還原任一個 zip 後即寫入 `photosPurged = false`，「從 zip 還原照片」按鈕消失；若選到只含部分照片的 zip，其餘照片無法再還原。

**修改**（`src/photos/PhotoArchiveSettings.tsx`、`src/photos/archive-data.ts`、`src/photos/archive.ts`）：
1. 選檔改為可多選：`<input type="file" multiple accept=".zip,application/zip">`。每個 zip 各自解析 `manifest.json`；任一個不是本 App 的照片 zip 時，提示哪一個檔案（檔名）有問題，**整批不寫入**。`tripId` 與目前行程不同的 zip，沿用現有詢問（列出這些 zip 的行程名稱，一次詢問）。
2. 多個 zip 合併處理：以照片 ID 去重（同一 ID 出現在多個 zip 時取第一個通過檢查的），再套用現有略過規則（地點不存在、JPEG 不符、同地點超過 5 張／順序 0～4）。選取順序不影響結果。
3. 空間檢查：以這次選取的所有 zip 中、雲端尚不存在的照片合計（同一 ID 只計一次）加上用量估計，超過 1 GiB 時提示並不寫入。
4. 寫入沿用現有交易（原照片 ID、已存在略過、每地點一個交易），**寫入照片後不再自動寫 `photosPurged = false`**。
5. 這一輪處理完後，顯示結果（已還原 N 張、略過清單）與詢問「還有其他照片 zip 要還原嗎？」，兩個按鈕：「再選 zip」（開啟選檔，可再多選）與「完成還原」（寫入 `photosPurged = false`，沿用現有交易的檢查）。未按「完成還原」前（含重新整理或關閉 App），設定頁仍顯示「從 zip 還原照片」，地點詳情仍顯示「照片已移出，可從 zip 還原」。「完成還原」需網路，離線時灰色並提示「此功能需要網路」。
6. 中途失敗時保留「繼續還原」（保留這一輪選取的所有檔案，重跑時已存在的照片略過）。
7. 「刪除照片」按鈕旁加提示文字：「請在網路穩定時進行，刪除完成前不要離開 App。」重新產生 zip 時的提示改為：「重新產生的 zip 只包含雲端剩下的照片。請保留所有 zip，還原時全部選取即可。」
8. 單元測試：多個 zip 合併去重、選取順序不同結果相同、任一 zip 無效時整批拒絕、空間估計同 ID 只計一次。

**不變**：Rules、`photosPurged` 的轉換條件、釋放照片空間的其他流程。

**完成後**：型別檢查、`npm test`、`npm run test:rules`、正式建置全部通過；Windows Chrome（Emulator）以兩個 zip 驗證：①釋放中途中斷（例如刪除一批後切離線）→ 重新產生第二個 zip → 完成釋放；②取消封存後只選第二個 zip 還原 → 按鈕仍在 → 再選第一個 zip → 「完成還原」→ 照片全數回到原地點、說明與順序相同；③兩個 zip 一次選取還原結果相同。附截圖，只在「實作紀錄」記錄結果。commit、push 到 `pr7a-trips`。**部署仍等擁有者核准**（確認 `firebase use` 為 `travel-map-ba5ce`，部署 `hosting,firestore:rules`，保留 `/tiles/`）。

## 修正 2（2026-12-05，擁有者驗收 iPhone 第 4 步）
擁有者驗收其餘項目全部通過，只有下列一項需修正。規格依據：SPEC §7.1「清除手機快取」最後一條「清除後提示對即將使用的行程重新執行『準備離線』」。

**問題**：iPhone 12 Pro、iOS 27.2.1 主畫面 App（正式站 `03e71d96b3c493b6`）在「帳號設定」按「清除手機上的離線資料」並確認後，畫面閃一下（重新載入）、停在帳號設定頁，但**「已清除。請對即將使用的行程重新執行『準備離線』。」與失敗提示都沒有出現**，無法判斷清除成功或失敗。清除後離線地圖仍在（列表「離線地圖 2/2」）、先前未同步的修改已同步，這兩項正常。

**推定原因（未確認，先重現）**：`AccountStorage.tsx` 以 `useState(takeClearResult)` 在 render 階段讀取並立即刪除 `sessionStorage` 的結果；元件若在載入過程中被重新建立（例如 `user` 暫時為 null 後恢復、Suspense 重新掛載），第一次讀到的結果被丟棄、第二次讀不到。另一可能是 iOS 主畫面 App 在 `location.reload()` 後未保留 `sessionStorage`。

**修改**（`src/firebase/clear-cache.ts`、`src/AccountStorage.tsx`）：
1. 先在 Windows Chrome（正式建置＋Emulator）重現：清除後提示是否出現；在 `useAccount` 的 `user` 變化與 `AccountStorage` 掛載次數加暫時記錄確認是否重複掛載。結果寫在實作紀錄，暫時記錄不要 commit。
2. 結果改存 `localStorage`（鍵沿用 `travel-map:cache-clear-result`，值含結果與時間，例如 `{"result":"cleared","at":1733...}`），不再依賴 `sessionStorage`。
3. 讀取改在模組載入時執行一次（`AccountStorage.tsx` 模組頂層或獨立小函式＋模組變數），讀到即刪除，但結果保存在模組變數中，元件重新掛載仍顯示；超過 10 分鐘的結果忽略。不可在 render 或 `useState` 初始化函式中有刪除等副作用。
4. 清除完成後改用 `location.replace('/settings')`，確保回到帳號設定頁。
5. 單元測試：結果寫入後讀取一次可得、元件模擬重新掛載仍可得、過期結果忽略、讀取後儲存區已清除。

**不變**：清除的條件（未同步變更、離線、旅途中再確認）、確認文字、保留離線地圖。

**完成後**：型別檢查、`npm test`、正式建置通過；Windows Chrome（Emulator）清除後確認提示出現、重新整理一次後提示消失，並確認 Firestore 的 IndexedDB 已清空（開發者工具 Application → IndexedDB）。附截圖，只在「實作紀錄」記錄結果。commit、push 到 `pr7a-trips`。**部署等擁有者核准**（確認 `firebase use` 為 `travel-map-ba5ce`，只部署 `hosting`，保留 `/tiles/`）。部署後擁有者在 iPhone 重測第 4 步。
