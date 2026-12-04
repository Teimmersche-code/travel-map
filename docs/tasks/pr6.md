# 任務：PR 6 地點照片、準備離線（docs/SPEC.md §10.1 PR 6，SPEC v4.8）

開始前先讀 `AGENTS.md`、`docs/SPEC.md`（§5 `photos` 子集合與「刪除的連帶處理」、§6、§7.3、§7.6 全節〔特別是「照片下載」〕、§8「準備離線」、§8.1、§8.2、§10.1 PR 6、§12 決策 BA、BB、BC）、`docs/STATUS.md`（目前階段、PR 0 第 7 項）、`docs/spike-report.md` 第 7 項，以及現有程式：`spike/src/photo-jpeg.ts`、`spike/src/photo-exif.ts`、`spike/src/photo-test.tsx`（PR 0 已在 iPhone 驗證的壓縮與 EXIF 剝除）、`src/places/PlaceList.tsx`（`PlaceDetails`）、`src/trips/TripWorkspace.tsx`、`src/trips/TripScreen.tsx`（刪除行程）、`src/trips/data.ts`（`deleteTrip`）、`src/legs/data.ts`（`deletePlaceWithRoutes`）、`src/firebase/operations.ts`、`src/firebase/write-notices.ts`、`src/firebase/diagnostics.ts`、`src/offline/OfflineMaps.tsx`、`src/offline/catalog.ts`、`firestore.rules`、`firestore.indexes.json`、`test/rules/`。

本 PR **不做**：封存、釋放照片空間與 zip 還原、`photosPurged` 的顯示、清除手機快取、額度提示、行程列表、版面整理（PR 7 與版面整理對話）。照片區塊先做功能完整的簡單版面，之後由版面整理統一設計。

## 分支與交付
- 分支：`pr6-photos`（Claude 已從 `main` 建立；上面已有 SPEC v4.8、STATUS 與本任務檔）。`git fetch` 後切換到此分支，`git pull` 再開始。
- 每完成一個階段就 commit、push，並在 STATUS「實作紀錄」新增一則（只改這一節）。
- 完成後 `gh pr create --base main`，**不要合併**。PR 說明依 `AGENTS.md` 格式，「驗收自評」逐條對照下方「驗收標準」。
- 模型：Sol（高）。

## 階段 A：照片處理模組（§7.6「上傳」，決策 BA）
把 spike 的壓縮與 EXIF 處理移到正式程式（例 `src/photos/process.ts`），沿用 PR 0 已在 iPhone 驗證的做法，整理成可單元測試的函式。
1. **輸入**：iOS 照片圖庫（iOS 轉出的 JPEG，可能含 GPS）、「檔案」（HEIC）、截圖（PNG），以及網路下載常見的 WebP、GIF（動態 GIF 只取第一格）。`<input type="file" accept="image/*">`，一次可選多張，但不可超過該地點剩餘張數（每個地點最多 5 張，常數）。電腦另支援在地點詳情貼上剪貼簿圖片。瀏覽器無法解碼時提示「無法讀取這個圖片格式」，不儲存。
2. **縮放**：長邊縮到 1280 px（原圖較小則不放大），短邊依比例**四捨五入且至少 1 px**（極細長的圖不可算成 0）。繪製時依原圖方向轉正（`createImageBitmap(..., { imageOrientation: 'from-image' })` 或同等做法），輸出不依賴 EXIF 方向。
3. **編碼**：JPEG 品質 0.75，目標 ≤ 300,000 bytes；超過 **900,000 bytes** 時逐步降低品質（下限與步距自訂，寫在 PR 說明），仍超過則拒絕並提示。常數 `photoByteLimit = 900_000` 與 Rules 一致。
4. **剝除中繼資料**：編碼**完成後**解析 JPEG，移除所有 APP1（EXIF、XMP）與 APP13（IPTC）區段；接著**再檢查一次**輸出中已無任何 APP1、APP13 區段，檢查不通過時不儲存並提示。不可只靠 Canvas 重新編碼（iOS Safari 的輸出仍帶 EXIF，PR 0 第 7 項）。
5. 輸出 `{ data: Uint8Array, width, height }`，`width`、`height` 為輸出圖的實際像素（正整數）。
6. 單元測試：含 EXIF（含 GPS）與 XMP、IPTC 區段的 JPEG 經剝除後無 APP1／APP13、影像資料不變；格式錯誤的 JPEG 拋錯；縮放尺寸計算（橫、直、正方、小於 1280、1×5000 之類極端比例）；品質遞減的停止條件。測試用圖檔以程式產生或使用虛構內容，不可放真實照片（含 GPS 的測試資料用假座標）。

## 階段 B：Rules、索引豁免（§7.6「權限與額度」，決策 BA、BC）
1. `firestore.rules` 的 `match /places/{placeId}/photos/{photoId}`：
   - 讀取：成員。
   - 建立：成員、行程 `status == 'active'`；鍵只有 `data`、`width`、`height`、`caption`、`order`、`createdAt`、`createdBy`、`updatedAt`；`data is bytes && data.size() <= 900000`；`width`、`height` 為正整數；`caption` 為字串 ≤ 500 字元；`order` 為 0–4 的整數；`createdBy == request.auth.uid`；`createdAt == request.time`；`updatedAt == request.time`。
   - 修改：成員、`active`；同上的欄位檢查；`data`、`width`、`height`、`createdAt`、`createdBy` 與原值相同；`updatedAt == request.time`。
   - 刪除：成員、`active`。
2. `firestore.indexes.json` 的 `fieldOverrides` 加入 `photos.data` 索引豁免（§8.2）。**不要**豁免 `updatedAt`（照片下載的查詢要用它）。
3. Emulator 測試（AGENTS.md 規定）：成員可建立、改說明與順序、刪除；非成員讀寫被拒；封存行程寫入被拒；900,000 bytes 可存、900,001 被拒；多餘欄位、錯誤型別、`order` 為 5／-1／1.5、`width` 為 0／小數、說明 501 字元被拒；`createdBy` 他人、`createdAt`／`updatedAt` 非 `request.time` 被拒；修改時改 `data` 或 `createdAt` 被拒；計數查詢（count）成員可用、非成員被拒。

## 階段 C：照片資料層與照片下載（§7.6「照片下載」，決策 BC）
目的：每張照片在每台手機上只下載一次。**這是本 PR 的重點，請照下列規則實作，不要改成直接監聽整個 `photos` 子集合。**
1. **畫面顯示**：該地點的照片一律從本機快取讀取（例 `onSnapshot(photosQuery, { source: 'cache' })` 或同等做法），依 `order`、再依 `createdAt` 排序。
2. **補新照片**：有網路時，取本機快取中**伺服器確認過**（排除 `hasPendingWrites`）的照片的最新 `updatedAt`＝T，監聽伺服器查詢 `where('updatedAt', '>', T)`；本機沒有該地點任何照片時改為查全部。結果寫入快取後，畫面隨之更新。詳情開著時持續監聽，旅伴新增、修改的照片即時出現。
3. **核對張數**：開啟詳情時以 `getCountFromServer` 取得伺服器張數，與本機（含補新照片的結果、排除本機尚未同步的新增）比較；不一致時以 `getDocsFromServer` 重抓該地點全部照片一次，讓快取移除已刪除的照片。
4. **離線**：只顯示本機快取，上述兩種查詢略過，不報錯。
5. 判斷邏輯（要不要查、T 是多少、張數是否一致、何時退回整批重抓）寫成**純函式**，詳情與階段 F「準備離線」共用，附單元測試。任何不確定的情況一律退回「重抓該地點全部照片」，寧可多耗流量也不漏照片。
6. **寫入**（全部經過既有的 `observeResult`／寫入提示機制，PR 5 決策 AO）：
   - 新增：需網路；新照片排最後，`order` = 現有最大值 + 1；超過 4 時，同一批次先把現有照片的 `order` 重新編成 0..n-1（只更新有變動的照片）。
   - 改說明：在輸入框完成編輯（失去焦點或按完成）時才寫入一次，**不要每打一個字就寫入**——每次修改都會讓其他手機重新下載整張照片。
   - 調整順序：只更新 `order` 有變動的照片，同一批次寫入。
   - 刪除：需網路；確認後刪除。
   - 所有修改都寫 `updatedAt: serverTimestamp()`，以欄位層級更新（§8.1）。
7. 診斷模式（已存在、預設關閉的同步診斷，只在擁有者開啟時出現，**關閉時任何畫面都不可出現相關元素**）加兩項，供驗收使用：①本次開 App 以來「自伺服器收到的照片文件數」（依地點累計）；②最近一次上傳的輸出大小（bytes）、尺寸，與「APP1／APP13 區段：無」的檢查結果。

## 階段 D：地點詳情的照片區塊（§7.3、§7.6「顯示」、§8.1）
1. 地點詳情顯示照片列（縮圖）；清單與地圖標記**不載入照片**，只在開啟詳情時讀取。
2. 點縮圖開全螢幕檢視，可左右滑動（iPhone 手勢、電腦方向鍵），顯示說明文字，可關閉。
3. 「加入照片」按鈕、刪除、改說明、調整順序（例：左移／右移，做法自選）。已滿 5 張時「加入照片」停用並提示上限。上傳中顯示進度，失敗時提示原因。
4. §8.1：離線時「加入照片」「刪除」為灰色，點擊提示「此功能需要網路」；改說明與調整順序離線可用，排隊同步。
5. 點擊範圍至少 44×44 pt（§11）。

## 階段 E：刪除時連帶刪除子資料（§5「刪除的連帶處理」，決策 BB）
1. **刪除地點**（`deletePlaceWithRoutes`）：同一批次再刪除該地點的所有照片。取得照片文件參照時，可依階段 C 的規則先用本機快取，張數與伺服器一致時免重抓；不一致時向伺服器讀取。確認對話框文字加上照片（例「確定刪除「X」及其照片、連線與方案？」）。
2. **刪除行程**（`deleteTrip`）：先刪除所有子集合文件——`invites`、`days`、`places` 與每個地點的 `photos`、`legs`、`legOptions`——**最後才刪除行程文件**。依 Firestore 批次上限（500 筆）分批；中途失敗時行程文件仍在，再按一次刪除會從剩下的文件繼續，不留孤兒資料。刪除中顯示進度。
3. 已封存行程的刪除不在本 PR 範圍（PR 7）。
4. 測試：Emulator 測試（或以 Emulator 執行的整合測試）確認刪除地點後該地點無照片文件、刪除行程後所有子集合皆無文件；中途失敗後重跑可完成。

## 階段 F：「準備離線」（§8「準備離線」功能）
1. 行程畫面提供「準備離線」按鈕（可與「離線地圖」放在一起），所有成員可用；需要網路，離線時為灰色並提示「此功能需要網路」。
2. 依序：
   1. 確認行程、天數、地點、連線、方案都已取得伺服器最新內容並在本機快取（已在監聽的集合，等到收到非快取的快照即可，不必重複讀取）。
   2. 逐一地點依階段 C 的共用函式補齊照片（只補本機沒有或已修改的照片），顯示進度「照片 N/N」。
   3. 檢查行程 `offlineRegions` 的離線底圖：裝置上未下載、已下載、有新版本（沿用 PR 5 的 `catalog`）。
3. 結果清單：資料 ✅、照片 N/N ✅（失敗的地點列出並可重試）、底圖 ✅／需下載／需更新（可直接開啟「離線地圖」）。
4. 可取消；取消或失敗不影響已存入快取的內容。
5. 不在背景自動執行，只在使用者按下時執行。

## 自動測試與 Windows 驗證
- `npm run build`、`npm test`、`npm run test:rules`、`npm run test:worker`，全部通過。
- 新增單元測試：階段 A 全部、階段 C 判斷邏輯（本機無照片、無變化、有新增、有修改、有刪除、新增與刪除同時發生、本機有未同步修改、離線）、`order` 分配與重新編號。
- Windows Chrome：上傳 PNG 截圖、含 EXIF（假 GPS）的 JPEG、貼上剪貼簿圖片；診斷模式確認大小 ≤ 900,000 bytes 且無 APP1／APP13；附截圖。
- 測試、fixture 只用虛構資料；不提交真實照片。

## 部署（部署前停下來等擁有者核准）
1. 先執行 `firebase use`、`firebase projects:list`，確認專案是 `travel-map-ba5ce`。
2. 本 PR 有改 Rules 與索引：Emulator 全數通過後，部署 `firebase deploy --only hosting,firestore:rules,firestore:indexes --project travel-map-ba5ce`。部署 Hosting 時保留 `/tiles/` 上的離線檔（PR 5 的 salzburg、berchtesgaden），部署後確認兩檔仍可下載，方法寫在實作紀錄。
3. Worker 不變，不部署。

## 驗收標準（對照 SPEC §10.1 PR 6）
1. iPhone 從照片圖庫（JPEG）與「檔案」（HEIC）各選一張上傳，皆 ≤ 900,000 bytes 且無 EXIF（含 GPS）；截圖、電腦貼上亦可（決策 BA）。
2. 照片列、全螢幕左右滑動、說明、順序、刪除、5 張上限正常；離線時新增、刪除停用，說明與順序可改並於恢復網路後同步（§7.6、§8.1）。
3. 兩台裝置：甲新增照片、改說明、刪除照片後，乙開啟該地點詳情時顯示正確（旅伴刪除的照片下次開詳情才消失，決策 BC 取捨）。
4. 重新開啟詳情、重新整理後再開，不重新下載已有的照片（診斷模式的「自伺服器收到的照片文件數」不增加，決策 BC）。
5. 「準備離線」後，飛航模式冷啟動可看所有照片（§8）。
6. 刪除地點、刪除行程後 Firestore 無殘留的子文件（決策 BB）。
7. 照片 Rules 的 Emulator 測試、照片處理與照片下載判斷邏輯的單元測試全部通過；`photos.data` 索引豁免已部署。

## 擁有者驗收（寫在 PR 說明，逐步列出）
使用正式環境的「測試行程」（時區 `Europe/Vienna`）；照片用虛構或風景照即可，不要用含個人資訊的照片。
- **電腦 Chrome（正式站）**：
  1. 在帳號設定頁開啟同步診斷。米拉貝爾宮詳情：上傳一張截圖、貼上一張剪貼簿圖片；診斷顯示大小、尺寸、無 APP1／APP13。
  2. 全螢幕左右切換、加說明、調整順序、刪除一張；加到 5 張後「加入照片」停用。
  3. 關閉詳情再開、重新整理再開：診斷的照片文件數不增加。
  4. DevTools 設為離線：加入、刪除為灰色並提示；改說明可用，恢復網路後同步。
  5. 建立一個暫時行程，加一個地點與一張照片後刪除地點；再刪除整個行程。擁有者在 Firebase 主控台確認沒有殘留文件（PR 說明寫明要看的路徑）。
- **兩台裝置**（電腦擁有者帳號＋iPhone，或電腦第二個瀏覽器以「旅伴測試」帳號）：甲新增、改說明、刪除照片，乙開啟同一地點詳情後顯示正確。
- **iPhone 主畫面 App**（記錄 iOS 版本）：
  1. 開啟同步診斷。從**照片圖庫**選一張開著定位功能拍的照片上傳；從**「檔案」**選一張 HEIC 上傳；再上傳一張截圖。三張皆顯示 ≤ 900,000 bytes、無 APP1／APP13，方向正確。
  2. 按「準備離線」，結果清單為資料 ✅、照片 N/N ✅、底圖狀態正確。
  3. 開飛航模式、**完全關閉 App 再開**：所有地點的照片可看、可全螢幕滑動；改一則說明；加入、刪除為灰色並提示。
  4. 關飛航模式：說明同步到電腦。

## 執行方式
1. 依階段 A → F 進行；A、B 可先做，C 完成後再做 D、E、F。
2. 只在需要擁有者操作時停下：核准部署、實機與正式站驗收。
3. 每個階段結束都 commit、push，並寫實作紀錄。
4. 規格不清楚或與現有程式衝突時，寫在 PR 說明的「疑問」欄並回報，不自行改設計。
5. 對話被摘要時，先重讀 `AGENTS.md` 與 `docs/tasks/pr6.md`。

## 修正 1：刪除地點的大小估算與失敗提示（SPEC v4.9 §5「刪除的連帶處理」，決策 BD）
PR #11 程式審查通過，唯一修正來自 PR 說明「疑問」第 2 點。**修正 1 完成前不部署**；完成後與 PR 6 一起部署。
1. **估算函式**（純函式，例 `src/firebase/delete-size.ts`）：輸入要刪除的地點、照片、連線、方案文件，回傳估計大小合計（bytes）。依 Firestore 文件大小計算方式估（文件名稱＋各欄位名稱與值＋每份文件 32 bytes；照片 `data` 以實際 bytes 計），**寧可高估、不可低估**；索引等無法精確計算的部分不必估，已由 8,000,000 bytes 的餘裕涵蓋。
2. **刪除地點**（`deletePlaceWithRoutes`／`deletePlaceCascade`）：讀出要刪除的文件後、送出交易前先估算。照片取自本機快取（`synchronizePhotos` 已補齊；若有照片不在快取中，向伺服器讀取，不可略過不計）。合計 **> 8,000,000 bytes**（常數 `placeDeleteByteLimit = 8_000_000`）時不送出，丟出可辨識的錯誤（例 `PlaceTooLargeToDelete`），不刪除任何資料。
3. **提示文字**（取代現在的「無法刪除地點，請稍後重試。」）：
   - 估算超過：「「{地點名稱}」的照片與路線資料太多，無法一次刪除。請先逐張刪除照片或刪除部分連線，再刪除地點。」
   - 估算未超過但刪除失敗：「無法刪除「{地點名稱}」，請確認網路後再試一次。」
   - 離線時維持現有的「此功能需要網路」。
4. 刪除行程（`deleteTripCascade`）已分批，不在此修正範圍，維持不變。
5. **測試**：單元測試——估算對照片 bytes、方案 segments 等欄位的計算；7,999,999／8,000,000 送出、8,000,001 不送出；超過時不呼叫刪除。既有 Emulator 測試照常通過；Windows Chrome 確認一般刪除地點仍正常（附截圖）。
6. commit、push 到 `pr6-photos`，在 STATUS「實作紀錄」新增一則，PR #11 說明補上修正 1。完成後停下，等 Claude 確認與擁有者核准部署。

