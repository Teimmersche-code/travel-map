# 任務：PR 5 離線（docs/SPEC.md §10.1 PR 5，SPEC v4.5）

開始前先讀 `AGENTS.md`、`docs/SPEC.md`（§4 與 §4.1「線上 / 離線底圖切換」、§5 `trips.offlineRegions` 與 `Region`、§6 權限、§7.7、§8、§8.1、§8.2、§9、§10.1 PR 5、§11、§12 決策 A、AD、AO、AW、AX）、`docs/STATUS.md`（含 PR 4a 驗收進度 iPhone 第 4 項的 AO 經過）、`docs/spike-report.md` 第 1、3、4、8 項，以及現有程式：`src/firebase/client.ts`、`src/trips/TripScreen.tsx`（`MemberView` 的讀取錯誤處理）、`src/trips/TripWorkspace.tsx`（未同步提示）、`src/trips/online.ts`、`src/map/TravelMap.tsx`、`src/map/style.ts`、`src/map/basemap-assets.ts`、`vite.config.ts`、`firebase.json`、`firestore.rules`，與 spike 的 `spike/scripts/build-offline.ps1`、`spike/src/offline-storage.ts`、`spike/src/opfs-writer.worker.ts`、`spike/src/basemap.ts`。

本 PR **不做**：照片與「準備離線」按鈕（PR 6）；封存、「只被已封存行程使用的檔案標示可刪除」、清除手機快取、iPhone 底部面板與版面整理（PR 7 與版面整理）；§13 的 OpenFreeMap 中斷備援（Hosting 不支援 Range，見 STATUS 待確認議題）。

## 分支與交付
- 分支：`pr5-offline`（PR #9 合併後由 Claude 從 `main` 建立；上面已有 SPEC v4.4、v4.5 與本任務檔）。`git fetch` 後切換到此分支，`git pull` 再開始。
- 每完成一個階段就 commit、push，並在 STATUS「實作紀錄」新增一則（只改這一節）。
- 完成後 `gh pr create --base main`，**不要合併**。PR 說明依 `AGENTS.md` 格式，「驗收自評」逐條對照下方「驗收標準」。
- 模型：Astra（高）（STATUS「Codex」建議 PR 5 用 Astra；額度不足時改 Sol（高）並在實作紀錄註明）。

## 階段 A：重現決策 AO 並確認原因（先做）
SPEC §12 決策 AO 要求「先重現並確認原因再修」。已知經過（STATUS PR 4a iPhone 第 4 項）：主畫面 App 在背景約 2 小時後回到前景，隨即開飛航模式建立連線，恢復網路時行程讀取與該筆寫入同時被拒，畫面停在「無法開啟這個行程」，離線建立的連線被撤銷且無提示；重開 App 後重做一切正常。推測為恢復連線當下 App Check token（TTL 1 小時，強制驗證已開）已過期、尚未換新。
1. 先在 Windows Chrome 正式站嘗試重現。可考慮：開啟行程後讓分頁閒置超過 1 小時（或以 `chrome://discards` 凍結分頁模擬 iOS 背景暫停計時器），回來後 DevTools 設為離線、修改一筆、再恢復網路。記錄 Firestore 錯誤碼、App Check token 的到期時間與換新時間點。
2. 為了讓擁有者能在 iPhone 重現（擁有者沒有 Mac，無法用 Safari Web Inspector），加入**暫時性的診斷紀錄**：僅在網址帶 `?diag=1` 時於畫面顯示最近 20 筆 Firestore 讀寫錯誤（時間、`code`、對象路徑）與 App Check token 的到期時間。此功能不是規格內功能，PR 合併前移除，或在 PR 說明「疑問」欄說明保留理由，由擁有者決定。
3. 在 PR 說明與實作紀錄寫明：重現步驟、實際原因、證據。
4. **以下情況停下回報、不要自行改設計**：原因需要關閉 App Check 強制驗證、改用付費方案、或與 SPEC §6.1、§8 的架構衝突。其他情況可直接進入階段 B。

## 階段 B：決策 AO 修正（離線同步核心）
依階段 A 的原因修正，至少達成：
1. **修改不遺失**：主畫面 App 在背景超過 1 小時後回到前景、隨即離線修改、再恢復網路，修改必須成功寫入伺服器。若原因是 token 過期，應在回到前景（`visibilitychange`）與恢復網路（`online`）時先確保 App Check token 有效，再讓 Firestore 恢復同步；做法由你依原因決定，寫在 PR 說明。
2. **讀取被拒時自動重試**：`MemberView` 目前讀取錯誤一次就 `setTrip(null)`、停在「無法開啟這個行程」。改為：本機快取顯示使用者是成員時，讀取錯誤（`permission-denied`、`unavailable` 等）先顯示快取內容與「正在重新連線…」，並以退避方式重新訂閱（例 2、5、15、30 秒，之後每 60 秒），回到前景與恢復網路時立即重試。只有在 App Check token 已換新、且伺服器仍確認不是成員時，才顯示「無法開啟這個行程」。天數、地點、連線、方案的訂閱一併檢查是否有同樣問題。
3. **寫入被拒時提示**：建立一個集中處理寫入結果的機制（所有 `updateDoc`／`setDoc`／`batch.commit()`／`deleteDoc` 都經過它）。伺服器拒絕寫入時，畫面顯示持續性的提示，寫明哪一筆未儲存（例「連線 米拉貝爾宮 → 城堡 未儲存：權限被拒」），可關閉；不可靜默撤銷。離線排隊中的寫入不算失敗。
4. 順帶檢查 §8.1「寫入一律用欄位層級更新」：列出現有寫入呼叫，確認沒有整份文件覆寫（建立文件除外），結果寫在 PR 說明。

## 階段 C：Firestore 離線快取與離線狀態（§4、§7.6、§8、§8.1、§11）
1. `persistentLocalCache` 加上 `cacheSizeBytes: CACHE_SIZE_UNLIMITED`（§7.6、§8）。
2. App 啟動時呼叫 `navigator.storage.persist()`（§8）；結果可在離線地圖管理畫面顯示（例「儲存空間：已設為保留」）。
3. **§8.1 離線編輯範圍逐項核對**：依 §8.1 表格逐列確認離線時可用／停用；停用的按鈕顯示為灰色，點擊時提示「此功能需要網路」。表格中尚未實作的功能（照片、封存、清除手機快取）略過。核對結果做成表格放在 PR 說明。
4. 未同步提示維持「有 N 筆未同步變更」；畫面上的「線上／離線」狀態加上「離線地圖：已下載 N 張／未下載」等簡短資訊（版面整理前先做簡單版）。
5. iOS 在 Safari 分頁（非主畫面 App）開啟時，提示「請加入主畫面後使用，以免離線資料被清除」（§8）；主畫面 App 不顯示。
6. README 註明最低 iOS 版本與依據（§11：OPFS、Service Worker、MapLibre WebGL 等）。

## 階段 D：離線底圖打包腳本（§9，決策 AW）
把 spike 的 `build-offline.ps1` 改為正式的 `scripts/build-offline.ps1`：
1. 參數：`-Name`（只用地名，小寫英數與連字號）、`-Source`（**1–4 個** Geofabrik 區域，逗號分隔；例 `austria,bayern`；簡寫對照沿用 spike，例 `bayern` → `europe/germany/bayern`，也接受完整路徑如 `asia/japan`）、`-Bounds`（west,south,east,north）。可另加 `-NoDeploy`（只打包與更新 manifest，不建置部署）供測試。
2. 步驟依 §9.1：下載或沿用 7 天內的 Geofabrik 快取（多區域在同一次執行中更新）→ 多區域時以 Osmosis 0.49.2 合併（版本固定，路徑在 `%LOCALAPPDATA%\travel-map\tools\`）→ Planetiler 0.10.2（雜湊固定）以 `--bounds` 打包 → 輸出到 `dist-tiles/<name>.pmtiles` → 更新 `dist-tiles/manifest.json`（同名項目取代，其他保留；格式依 §9.1，`file` 寫 `<name>.pmtiles`，App 讀取時加上 `/tiles/`）→ `npm run build` 與 `npm test` → 把 `dist-tiles/` 複製到 `dist/tiles/` → 確認 Firebase 專案為 `travel-map-ba5ce` → `firebase deploy --only hosting --project travel-map-ba5ce`。
3. 檔案 > 50 MB 時中止並提示縮小範圍或拆檔（§9.1），不部署。
4. 開頭檢查：Java 21+、Osmosis（多區域時）、Planetiler、Firebase CLI 已登入、磁碟空間；缺少時印出明確訊息後結束。
5. **無互動執行**：不跳出任何確認視窗；任何步驟失敗都中止，不部署壞掉的版本（§9.2）。
6. `firebase.json` 為 `/tiles/manifest.json` 加 `Cache-Control: no-cache`；`.pmtiles` 可長快取（App 以 `builtAt` 判斷新版）。確認 `.gitignore` 含 `dist-tiles/`。
7. 撰寫 `docs/remote-rebuild.md`（§9.2）：一頁式手冊，含出發前檢查清單（主機不睡眠、Tailscale、Claude Code 與 Firebase CLI 登入、Geofabrik 與 Osmosis／Planetiler 已在快取）、指令範例（單一區域、跨國界兩區域）、Firebase CLI 遠端重新登入步驟、常見錯誤與處理。
8. 實際打包兩個測試區域並部署（部署前停下等擁有者核准，見「部署」）：
   - `salzburg`：`-Source austria,bayern -Bounds "12.90,47.70,13.20,47.88"`
   - `berchtesgaden`：`-Source austria,bayern -Bounds "12.85,47.55,13.10,47.72"`（與 salzburg 在 47.70–47.72 重疊，用來驗收多張地圖接合與重疊處）
   兩檔大小、耗時寫在實作紀錄。

## 階段 E：Rules——擁有者修改 `offlineRegions`（§6，決策 AX）
1. `firestore.rules` 的 `editMemberTrip` 加入一個分支：`owner(old)`、`old.status == 'active'`、`changed.hasOnly(['offlineRegions', 'updatedAt'])`、`next.updatedAt == request.time`、`next.offlineRegions is list && next.offlineRegions.size() <= 10`。Rules 不檢查每筆格式（決策 AX，同 AD）。
2. App 寫入前檢查每筆 `Region`：鍵只有 `name`、`bbox`、`file`、`sizeBytes`、`builtAt`；`name` 1–100 字；`bbox` 4 個數字且西 < 東、南 < 北、在經緯度範圍內；`file` 為 `/tiles/` 開頭、`.pmtiles` 結尾、不含 `..`；`sizeBytes` 正整數；`builtAt` 為 ISO 時間。同一 `file` 不重複。不通過時不寫入並提示。單元測試涵蓋。
3. Emulator 測試（AGENTS.md 規定）：擁有者可加入、移除、清空；旅伴（Google 與邀請碼）不可改；非成員不可改；已封存行程不可改；11 筆被拒；同時改其他欄位（例 `name`、`status`）被拒；`updatedAt` 不是 `request.time` 被拒。現有「`offlineRegions` 不可修改」的測試改為上述規則。

## 階段 F：離線地圖管理（§7.7、§8.2、§11）
入口放在行程畫面（例「離線地圖」按鈕），所有成員可開啟。
1. 有網路時讀取 `/tiles/manifest.json`，列出伺服器上可用的檔案：名稱、大小、打包時間。離線時改列裝置上已下載的檔案與行程清單。
2. **行程清單**：擁有者可把檔案加入或移出行程的 `offlineRegions`（最多 10 個，達上限時加入按鈕停用並提示）；旅伴只看得到清單。此操作需要網路（行程設定類，§8.1）。
3. 每個區域顯示裝置上的狀態：未下載／已下載／**有新版本**（manifest 的 `builtAt` 比裝置上的新）。
4. 「下載」／「更新」：整檔下載存入 OPFS，沿用 spike 的寫法與備援順序（OPFS `createWritable` → OPFS Worker → Cache Storage → IndexedDB Blob），下載中顯示進度，可取消，檔案大小與 manifest 不符時視為失敗並刪除。更新完成前保留舊檔。
5. 下載前：`navigator.storage.estimate()` 檢查剩餘空間，不足時提示並不下載（§11）；顯示檔案大小與「今日已下載量」（本機紀錄，以 Firebase 每日額度重置的美國太平洋時間午夜換日，僅供參考），今日預計總量超過 250 MB 時警告並建議改天下載（§8.2）。
6. 可刪除裝置上的檔案以釋放空間；標示每個檔案被本機可讀取的哪些行程使用（§7.7）。「只被已封存行程使用」的標示留待 PR 7。
7. 顯示裝置剩餘儲存空間估計（§7.7）。
8. 下載與 manifest 讀取只在使用者操作時發生，不在背景自動下載或更新。

## 階段 G：線上 / 離線底圖切換（§4「線上 / 離線底圖切換」，決策 A）
1. **有網路**：一律使用 OpenFreeMap 線上圖磚（現況）。不預先下載或大量快取線上圖磚。
2. **沒網路**（`navigator.onLine === false`）：改用裝置上**所有已下載**的離線檔，不限目前行程的清單。範圍外顯示空白底色，標記與路線照常顯示。
3. **多張同時顯示要看起來是一張地圖**（擁有者 2026-12-03 討論）：使用者在地圖上看不出檔案分界；兩檔重疊處只顯示其中一張（例：`builtAt` 較新者，或以單一來源、依圖磚座標選檔的自訂 protocol 實作，做法自選，寫在 PR 說明）。不可因重疊造成文字或道路重複疊印。
4. **有網路但線上底圖載入失敗**（擁有者 2026-12-03 提出：收訊不穩時手機顯示有網路但其實連不上）：線上圖磚連續載入失敗時，自動改用已下載的離線檔；線上恢復後切回。切換時機與判斷條件寫在 PR 說明。
5. 線上與離線使用同一套樣式（§4.1），切換時畫面不應有明顯差異；字型與圖示離線可用（PR 1 已預快取，請確認離線冷啟動時無缺字或缺圖示）。
6. 離線時 attribution（OpenFreeMap、OpenMapTiles、OSM）照常顯示。
7. `pmtiles` 套件加入正式相依（鎖定版本，BSD-3-Clause），Service Worker 預快取包含相關 chunk 與 OPFS Worker；`.pmtiles` 本身不進預快取（`/tiles/` 維持在 `navigateFallbackDenylist`）。

## 自動測試與 Windows 驗證
- `npm run build`、`npm test`、`npm run test:rules`、`npm run test:worker`，全部通過。
- 新增單元測試：`Region` 格式檢查、manifest 解析與「有新版本」判斷、今日下載量與 250 MB 警告、讀取重試的退避排程、寫入失敗提示的文字（含對象名稱）、多檔重疊時的選檔規則。
- Windows Chrome：DevTools 離線模式冷啟動（重新整理），地圖、行程、詳情可看；跨 salzburg／berchtesgaden 交界處平移縮放無分界、無重複文字；附截圖。
- Network 確認：一般使用（開關面板、切換天數、平移地圖）**不**請求 `/tiles/*.pmtiles` 或 manifest；只有在離線地圖管理按下時才請求。附截圖。
- 測試、fixture 只用公開地標或虛構資料；不提交 `.pmtiles`、`dist-tiles/`、Geofabrik 原始資料。

## 部署（部署前停下來等擁有者核准）
1. 先執行 `firebase use`、`firebase projects:list`，確認專案是 `travel-map-ba5ce`。
2. 本 PR 有改 Rules：Emulator 全數通過後，部署 `firebase deploy --only hosting,firestore:rules --project travel-map-ba5ce`；離線檔以 `scripts/build-offline.ps1` 部署（腳本內含 Hosting 部署）。兩者的先後與次數寫在實作紀錄，注意 §8.2 Hosting 每日 360 MB 傳輸。
3. Worker 不變，不部署。
4. 提醒擁有者在 Firebase 主控台把 Hosting 版本保留數設為 3（§8.2），寫進 PR 說明的擁有者待辦。

## 驗收標準（對照 SPEC §10.1 PR 5）
1. iPhone 飛航模式下可看地圖（已下載範圍）、行程、地點詳情與交通段。
2. 飛航模式下可做 §8.1 允許的編輯，停用的操作為灰色並提示「此功能需要網路」；恢復網路後兩台裝置都同步到最新。
3. 主畫面 App 在背景超過 1 小時後回到前景、隨即離線修改、再恢復網路，修改不遺失（決策 AO）。
4. 讀取被拒時自動重試，不永久停在「無法開啟這個行程」（決策 AO）。
5. 寫入被伺服器拒絕時，提示使用者哪一筆未儲存（決策 AO）。
6. `build-offline.ps1` 可無互動完成單一區域與兩區域（Osmosis 合併）打包、更新 manifest、建置測試後部署；> 50 MB 或任何步驟失敗時中止不部署；`docs/remote-rebuild.md` 完成（決策 AW）。
7. 離線地圖管理：列出 manifest、擁有者加入／移出行程清單（最多 10 個）、旅伴只能看與下載、下載／更新／刪除、有新版本提示、空間檢查與 250 MB 警告（§7.7、§8.2，決策 AX）。
8. 線上一律用 OpenFreeMap；離線用所有已下載檔，多張接合看不出分界、重疊處不重複；線上底圖載入失敗時改用離線檔。
9. Rules Emulator 涵蓋決策 AX 全部項目並通過。
10. Firestore 快取容量不限、啟動時呼叫 `persist()`、Safari 分頁提示加入主畫面、README 註明最低 iOS 版本。

## 擁有者驗收（寫在 PR 說明，逐步列出）
使用正式環境的「測試行程」（時區 `Europe/Vienna`；地點與連線見 STATUS「PR 4b 驗收進度」下方）。
- **電腦 Chrome（正式站）**：
  1. 擁有者開「離線地圖」：看到 salzburg、berchtesgaden 兩檔；兩檔加入測試行程後下載，狀態為「已下載」；再移出一檔、加回。
  2. 旅伴帳號（第三帳號「旅伴測試」）開同一畫面：看得到清單、可下載，沒有加入／移出按鈕。
  3. DevTools 設為離線後重新整理：地圖顯示薩爾斯堡與貝希特斯加登，交界處平移縮放看不出分界、沒有重複文字；範圍外為空白底色，標記與路線照常。
  4. Network：一般操作不請求 `.pmtiles`。
- **iPhone 主畫面 App**（記錄 iOS 版本）：
  1. 在 Wi-Fi 下開「離線地圖」下載兩檔，看到大小、今日下載量。
  2. 開飛航模式、**完全關閉 App 再開**：地圖、行程、地點詳情、交通段可看；交界處正常。
  3. 飛航模式下依 §8.1 試幾項可做與不可做的操作（改備註、改方案票價、建立連線可做；新增地點、刪除地點、重新查詢為灰色並提示），恢復網路後電腦上看到同樣內容。
  4. **決策 AO 情境**：App 在背景放置超過 1 小時 → 回到前景 → 立刻開飛航模式 → 修改一筆（例：方案備註）→ 關飛航模式 → 修改已同步（電腦確認），畫面沒有停在「無法開啟這個行程」。（需要時以 `?diag=1` 看診斷紀錄。）
  5. 有網路但收訊不穩時底圖改用離線檔：可先略過，若旅途前有機會（例：地下室、電梯）再測。

## 執行方式
1. 依階段 A → G 進行。階段 A 遇到「停下回報」的情況時停下，其他階段可先做（D、E、F、G 不依賴 A）。
2. 只在需要擁有者操作時停下：核准部署、實機與正式站驗收。
3. 每個階段結束都 commit、push，並寫實作紀錄。
4. 規格不清楚時，寫在 PR 說明的「疑問」欄並回報，不自行改設計。
5. 對話被摘要時，先重讀 `AGENTS.md` 與 `docs/tasks/pr5.md`。
