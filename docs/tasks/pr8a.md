# 任務：PR 8a 離線地圖——打包後台

依據：`docs/SPEC.md` **v9.2** §6.1「離線地圖打包的保密」、§7.4「GitHub Actions」、§8.2、§9.1、§10.1 PR 8a，決策 BZ、CX、CY、CZ、DA。實測數字見 STATUS「待確認議題」的「私人 repo 打包實測」與「自動打包 PR 查證結果（2026-12-23 重查）」。

做完後，擁有者可以經 Worker 觸發打包、重新打包、刪除，成品出現在地圖網站。**App 畫面完全不變**，App 仍讀 App 網站的 `/tiles/`（8b 才改）。

## 開始前
- 讀 `AGENTS.md`；`git pull` 後讀 STATUS「下一步」與上列 SPEC 章節。
- 與本任務有出入、寫不清楚或做不到時**停下回報**，不自行改設計。
- STATUS 只寫「實作紀錄」。本 repo 公開：commit、PR 說明、STATUS 不寫任何真實行程的地點。測試一律用本文件指定的地名。

## 兩個 repo 的分工

| repo | 放什麼 | 分支 |
|---|---|---|
| `travel-map-tiles`（私人） | 打包、刪除、部署的全部程式、workflow、測試、地圖清單 | `pr8a`，PR 進 `main` |
| `travel-map`（公開） | Worker 轉接、測試、本機測試頁、操作手冊 | `pr8-offline-maps`（已存在），PR 進 `main` |

打包程式全部放私人 repo，不從公開 repo 取用：程式與 workflow 同一個 commit，公開 repo 的修改不會意外影響打包。

**取得私人 repo**（Windows 主機）：
1. `.gitignore` 加入 `/.map-tiles/`，先 commit 這一行。
2. `gh auth status` 確認已登入且權限含 `workflow`（推送 `.github/workflows/` 需要）。沒有時停下，請擁有者執行 `gh auth refresh -h github.com -s workflow`。
3. 在專案根目錄 `gh repo clone Teimmersche-code/travel-map-tiles .map-tiles`。放在專案資料夾內，寫檔才不必逐次核准。
4. 在 `.map-tiles` 設定與本 repo 相同的 noreply commit email（原設定只對本 repo 有效）。
5. 每次在公開 repo commit 前確認 `git status` 沒有 `.map-tiles`；不可用 `git add -f`。

`measure` 分支是 Claude 的實測紀錄，只讀參考、不修改：`candidate.sh`（打包指令與版本）、`compare.py`（內容比對）、`.github/workflows/deploy-test.yml`、`site-test/firebase.json`（免金鑰部署與 CORS）。

---

## 階段 A：私人 repo 打包程式

程式用 Node.js 24（主機與 runner 都有），盡量不加套件；osmium、Planetiler、gh、firebase 以子程序呼叫，參數用陣列傳遞，不拼接 shell 字串。

### A1. workflow `maps.yml`
- 只有 `workflow_dispatch`，輸入：
  - `id`：Worker 產生的 UUID。`run-name` 為 `maps <id>`，**不含地名**。
  - `request`：JSON 字串，三種之一：
    - `{"kind":"build","maps":[{"name","label","bbox":[西,南,東,北]}]}`
    - `{"kind":"delete","names":["…"]}`
    - `{"kind":"publish"}`：只依清單重新部署，供維護用，Worker 不開放。
  - `max_bytes`：預設 `100000000`，只供測試「超過大小」，Worker 不傳。
- 輸入一律經 `env` 傳給程式並驗證，**不可在 `run:` 內直接寫 `${{ inputs.* }}`**。
- `concurrency: { group: maps, cancel-in-progress: false }`；`ubuntu-24.04`；`timeout-minutes: 120`。
- 權限只給 `contents: write`、`id-token: write`。
- `actions/*` 與 `google-github-actions/auth` 用支援 Node.js 24 的現行主版本，以完整 commit SHA 固定，後面註解版本。Firebase CLI、Planetiler（0.10.2 與 SHA-256 照 `candidate.sh`）固定版本。
- 單一 job，步驟名稱固定如下（Worker 靠名稱判斷進度，改名要同時改 Worker）：

| 步驟名稱 | 內容 |
|---|---|
| `Prepare` | 驗證請求、檢查名稱衝突、安裝工具、取回固定資料 |
| `Download map data` | 挑區域、逐一下載並裁切 |
| `Build maps` | 合併、Planetiler、檢查檔案 |
| `Save maps` | 上傳附件、更新清單 |
| `Publish map site` | 部署、確認、清理 |

`checkout`、`setup-*` 等步驟名稱自訂。刪除與 publish 跳過中間不需要的步驟。

### A2. 驗證
格式（`name`、`label`、`bbox`、張數、名稱不重複）由 Worker 與 workflow **兩邊都驗證**；名稱衝突只由 workflow 的 `Prepare` 判定，Worker 不讀 manifest，只把結果放進工作狀態的 `error`。
- `name`：`^[a-z0-9]+(-[a-z0-9]+)*$`，最長 40 字元；`label`：去頭尾空白後 1–40 字，不含控制字元。
- `bbox`：4 個有限數字，西 < 東、南 < 北，經度 ±180、緯度 ±85.05；東西與南北邊長各不超過 **51 km**（SPEC「約 50 km」加換算誤差）。
- 一次 1–10 張，名稱不重複。
- **名稱衝突**：讀地圖網站現行 `manifest.json`。同名且 `bbox` 相同 → 重新打包、取代；同名但 `bbox` 不同 → 失敗 `name_conflict`，避免蓋掉另一張地圖。
  - **只比對網站 manifest，不比對 `state` 的 `maps`**：已存檔但部署失敗、從未上過網站的地圖，允許同名不同範圍的新打包直接取代（舊附件照 A5 清理）。原因：App 只看得到網站上的地圖，檔名由 App 產生、擁有者不能改（SPEC §7.7）；若這時也擋，擁有者加了地點、範圍改變後重試，會一直失敗又找不到原因。被取代的地圖沒有人用過，也已回報打包失敗，不算遺失。
- **刪除**清單中沒有的名稱視為已刪除，不算錯（照樣記入 A5 的 `deleted` 並重新部署）。

### A3. 自動挑 Geofabrik 區域（SPEC §9.1 步驟 3-1）
資料：`https://download.geofabrik.de/index-v1.json`（多邊形即該檔實際裁切範圍）。
1. 在 `bbox`（**不含**裁切多留的 20 km）內取均勻格點，間距不大於 0.25 km，含四邊。逐一判斷落在哪些區域的多邊形內（要處理 MultiPolygon 與內環）。
2. 候選只算有 `pbf` 網址的區域。排除：沒有上層、且有子區域的（各大洲、俄羅斯整國）；跨區組合 `dach`、`alps`、`britain-and-ireland`、`great-britain`、`sea`、`us-midwest`、`us-northeast`、`us-pacific`、`us-south`、`us-west`。以目前索引核對一次，有其他同性質的組合就補上並寫在實作紀錄。
3. **先只用沒有子區域的最小區域**。要蓋住的格點＝至少落在一個最小區域內的格點（外海沒有任何區域，不算缺）。
4. 在 1–4 個區域的組合中選「全部蓋住且檔案總大小最小」的；大小用 HEAD 的 `Content-Length`。4 個以內蓋不完時，才把上層區域加入候選重算。仍不行，或格點完全沒有區域 → 失敗。
5. 同一工作有多張地圖時各自挑，再合併成下載清單，**每個區域只下載一次**。

單元測試用自製的小型假索引（單一區域、跨國界兩區、三國交界、組合區域較小也不選、外海、要退到上層、蓋不完）。另寫一支指令只輸出挑選結果、不打包，用真實索引跑下列範圍，結果表放在私人 repo 的 PR 說明：薩爾斯堡 `12.90,47.70,13.20,47.88`（預期奧地利＋上巴伐利亞）、巴黎 `2.00,48.65,2.68,49.05`、盧森堡 `6.05,49.55,6.20,49.68`、安道爾 `1.47,42.48,1.56,42.54`、斯普利特 `16.30,43.40,16.65,43.60`、東京 `139.60,35.55,139.90,35.80`、倫敦 `-0.30,51.40,0.05,51.60`、舊金山 `-122.55,37.65,-122.30,37.85`、波登湖畔布雷根茨 `9.60,47.42,9.85,47.60`。

### A4. 下載、裁切、合併、打包（決策 CX）
- 依序下載（不並行，識別用 User-Agent 寫 App 名稱與公開 repo 網址）；Geofabrik 有提供 `.md5` 時比對。
- 每下載完一個區域，立刻為需要它的每張地圖裁切，然後**刪除原始檔**再下載下一個（可用磁碟約 12.4 GB）。
- 裁切：四邊多留 20 km，經度度數依該 `bbox` 離赤道最遠的緯度換算；`osmium extract --strategy smart -S types=multipolygon,boundary`。多區域時 `osmium merge`。
- Planetiler：`--offline`、原本的 `bbox` 為 `--bounds`、參數照 `candidate.sh`。輸出寫入檔案，失敗時才印最後 40 行。
- 檢查：PMTiles v3 標頭、`sizeBytes` ≤ `max_bytes`，超過 → 失敗 `too_large`。
- **全部地圖都成功才進下一步**；任何一張失敗，整個工作失敗，不存檔、不部署。

Planetiler 的 1.4 GB 固定資料（海岸線、自然地理）**存在 Release 重用**：沿用現有 Release `sources` 的 `sources.tar`（取回約 22 秒，原站要 30 秒到 6 分鐘）。取不到時改從原站下載並重新上傳。不自動更新。

### A5. 長期存放
- 地圖檔：Release `maps` 的附件，檔名 `<name>-<run id>.pmtiles`，**不覆蓋舊檔**，上傳中斷不會弄丟原本那張。
- 清單：獨立分支 `state` 的 `maps.json`，格式 `{ "maps": [...], "deleted": ["name"] }`。`maps` 每筆 `name`、`label`、`bbox`、`sizeBytes`、`builtAt`（UTC）、`asset`、`sha256`、`sources`（用了哪些區域）。push 成功＝存檔完成；被拒時重讀再試，不可 force push。
- `deleted`（已刪除名單）：記錄擁有者刪除過的地圖名稱，供 A6 防呆分辨「刻意刪除」與「意外遺失」。刪除時，移出 `maps` 與加入 `deleted` 在**同一個 commit**；名稱不重複。打包同名地圖存檔時，同一個 commit 把該名稱移出 `deleted`。部署成功後**不清除**（留著無害，也不必多 push 一次）。清單內容沒有變動時（例：重送同一個刪除）不 commit，照樣部署。
- 順序：上傳附件 → push 清單 → 部署 → 確認 → 刪除清單已不使用的附件。部署失敗時清單已更新但網站仍是舊的，以 `publish` 重新部署，或下一次打包、刪除時一併補上，不會遺失地圖。

### A6. 部署地圖網站
1. 依清單下載**全部**附件，逐一比對 `sha256`，改名為 `<name>.pmtiles`，產生 `manifest.json`（只含 SPEC §9.1 的 6 個欄位）。
2. **防呆**：網站現行 manifest 上的每張地圖，都必須在清單的 `maps` 或 `deleted` 內；有任何一張兩邊都沒有就失敗、不部署。只看清單，不看這次請求的刪除名稱，所以三種請求規則相同。`deleted` 不寫入 `manifest.json`。
3. 免金鑰登入照 `deploy-test.yml`，只能用 `firebase deploy --only hosting:travel-map-ba5ce-tiles --project travel-map-ba5ce`。程式與 workflow 中不可出現其他部署目標，也不建立網站（已存在）。
4. 標頭照 `site-test/firebase.json`，另對 `*.pmtiles` 設 `Cache-Control: no-cache`（同檔名會被新版取代）。
5. 確認：網站 `manifest.json` 與新產生的一致；每個檔以 **HEAD** 確認 200（不下載整檔，避免用掉每日 360 MB 額度）；App 網站首頁的雜湊部署前後相同。

### A7. 結果輸出
- 失敗時在 log 印**一行** `MAPS_RESULT {"error":"too_large","name":"…","sizeBytes":…}`。`error` 為 `too_large`、`name_conflict`、`invalid_request`、`failed` 之一。
- 成功時把各步驟時間、磁碟尖峰、各檔大小寫入 step summary。

### A8. 海邊城市比對（決策 CX 的驗收）
另做手動 workflow `compare.yml`：同一範圍以「先裁切」與「不裁切」各打包一次，用 `compare.py` 比對，不存檔、不部署。範圍用斯普利特（海岸線與島嶼多，只需克羅埃西亞一個區域）。

### 階段 A 測試
`node --test`，並在 push 到 `pr8a` 時於 Actions 執行（只跑單元測試，省分鐘數）。至少涵蓋：請求驗證、名稱衝突、挑區域、20 km 換算（赤道、北緯 47 度、北緯 65 度、南半球）、清單新增／取代／刪除、已存檔但未上網站的地圖以同名不同範圍重新打包（放行並取代）、部署防呆、manifest 欄位。部署防呆至少含：
- 刪除已存檔但部署失敗後，執行 `publish`、打包另一張、刪除另一張，都放行，且新 manifest 沒有已刪除的地圖。
- 連續刪除兩張都部署失敗後，`publish` 放行。
- 重新打包已刪除的名稱後，該名稱移出 `deleted`；之後它若從 `maps` 意外消失，擋下。
- 網站上有、`maps` 與 `deleted` 都沒有的地圖，擋下。

---

## 階段 B：公開 repo 的 Worker

加在**現有的** `travel-map-shortlink`（來源檢查與 Durable Object 都現成），不另開 Worker。既有路由的行為不變。

### B1. 路由

| 路由 | 用途 | 成功回應 |
|---|---|---|
| `POST /maps/jobs` | 開始打包（同名同範圍即重新打包）或刪除。內容同 A1 的 `build`、`delete`；`publish` 與多餘欄位一律拒絕 | 202，工作狀態 |
| `GET /maps/job` | 查詢最近一個工作 | 200，工作狀態；從未執行過為 `null` |

- 來源檢查沿用；CORS 預檢只對這兩條路由另外允許 `POST` 與 `Authorization`、`Content-Type` 標頭。請求內容上限 16 KB。其他方法、路徑照樣拒絕。

工作狀態（8b 依此顯示）：
```json
{ "id": "…", "kind": "build", "maps": [{ "name": "…", "label": "…" }],
  "state": "queued | running | succeeded | failed",
  "requestedAt": "…", "finishedAt": null,
  "step": { "key": "download", "index": 2, "count": 5 },
  "error": null }
```
刪除工作的 `maps` 格式相同，請求沒有 `label`，所以 `label` 填 `name`（中文名由 8b 的 App 以網站 manifest 對照顯示）。`step` 由 A1 的步驟名稱對應（`prepare`、`download`、`build`、`save`、`publish`）。失敗時 `error` 例：`{ "code": "too_large", "name": "…", "sizeBytes": 123 }`。

### B2. 身分驗證（§6.1）
`Authorization: Bearer <Firebase ID token>`，以 WebCrypto 驗證，不加套件：
- `alg` 為 `RS256`；`kid` 對應 Google 公開金鑰，簽章正確。金鑰用 JWK 端點 `https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com`，依回應的 `Cache-Control: max-age` 快取；遇到未知的 `kid` 才重抓一次。
- `aud` ＝ `travel-map-ba5ce`；`iss` ＝ `https://securetoken.google.com/travel-map-ba5ce`；`exp` 在未來；`iat`、`auth_time` 在過去；`sub` 非空。
- `sub` 在允許名單內，且 `firebase.sign_in_provider` 為 `google.com`（同 Rules 建立行程的條件）。
- 沒有或無效的 token → 401；有效但不在名單、或匿名身分 → 403。兩條路由都要驗證，**驗證通過前不呼叫 GitHub**。
- 允許名單寫成 Worker 的常數，加一個測試讀 `firestore.rules` 的 `tripCreators()`，兩邊不一致就失敗。

### B3. 呼叫 GitHub
- secret 名稱 `GITHUB_MAPS_TOKEN`，只在 Worker 使用。私人 repo、workflow 檔名、`ref: main` 寫死，不接受請求指定。
- 觸發：`POST /repos/Teimmersche-code/travel-map-tiles/actions/workflows/maps.yml/dispatches`，標頭 `X-GitHub-Api-Version: 2026-03-10`、`User-Agent`。此版本回 200 與 `workflow_run_id`（2026-12-23 查證）；若收到 204，改以 `run-name` 內的 `id` 尋找。
- 狀態：讀 run 與其 jobs 的步驟。失敗時讀該 job 的 log 找 `MAPS_RESULT`，結果存起來不重讀。log 端點回 302 到另一個網域：**手動跟隨，第二次請求不可帶 `Authorization`**。
- 鑰匙只需 `Actions: Read and write`。若發現某個呼叫需要更多權限，停下回報，不要求擁有者放寬。

### B4. 同一時間只進行一個工作
- 新增一個 Durable Object 類別（新的 migration tag，用 `new_sqlite_classes`，免費方案才可用；不動 `NominatimCoordinator`），全域一個實例，依序處理開始請求，存最近一個工作。
- 開始前先存「準備觸發」，再向 GitHub 確認 `maps.yml` 沒有未完成的執行（含不是由 Worker 觸發的）。有 → **409**，兩種情況格式相同：`{ "error": "busy", "job": <B1 工作狀態> 或 null, "state": "queued" 或 "running" }`。
  - Worker 觸發的工作：`job` 為完整工作狀態，`state` 與 `job.state` 相同。
  - 不是由 Worker 觸發的（手動執行）：GitHub 不提供觸發時的輸入，無法得知內容，`job` 為 `null`；`state` 依該執行的狀態，`in_progress` 為 `running`，其他未完成狀態（`queued`、`pending`、`waiting`、`requested` 等）為 `queued`。
- `GET /maps/job` 只回最近一個由 Worker 觸發的工作，不受手動執行影響。該工作已結束時直接回存好的結果，不呼叫 GitHub。
- 無法向 GitHub 確認時回 503，不觸發。
- 觸發請求逾時、不確定是否成功時，不重送：以 `id` 尋找執行；2 分鐘內視為 `queued` 並擋住新工作，之後仍找不到才算失敗。

### B5. 錯誤代碼

路由本身的錯誤（4xx、5xx）沿用現有 Worker 格式 `{ "error": "<代碼>" }`，只有 409 另附 `job`、`state`（B4）。`minutes_exhausted` 與打包失敗是工作的結果，放在工作狀態的 `error` 物件（B1），HTTP 仍為 200。

| 情況 | 回應或 `error.code` |
|---|---|
| 尚未設定 secret | 503 `not_configured` |
| GitHub 回 401，或權限不足（鑰匙失效） | 503 `token_invalid` |
| GitHub 連不上、限流、5xx | 503 `github_unavailable` |
| 有工作進行中 | 409 `busy` |
| 請求格式錯誤 | 400 `invalid_request` |
| 本月打包時間用完 | `minutes_exhausted`，附 `resetsAt`（次月 1 日 00:00 UTC） |
| 打包失敗 | `too_large`、`name_conflict`、`failed` |

`minutes_exhausted` 的判斷：執行結論為 failure，而 job 一個步驟都沒有執行。GitHub 文件只說用完會擋下，沒寫 API 會回什麼，**這是推定、無法事先實測**，程式註解與操作手冊要註明，並把當時的原始狀態存在 Durable Object 供日後查對。

任何回應、log、錯誤訊息都不得含鑰匙、ID token、GitHub 原始錯誤內容；Worker log 不記錄地名與範圍。

### B6. 本機測試頁
`dev/maps.html`（及同資料夾的程式）：只在 `npm run dev` 的 `http://localhost:5173/dev/maps.html` 使用，給驗收操作 Worker。
- Google 登入、匿名登入、登出；打包、刪除的 JSON 輸入框（預填盧森堡、安道爾）；開始按鈕；狀態每 30 秒更新一次＋手動更新；顯示 HTTP 狀態與回應。
- 不顯示、不記錄 ID token。沿用現有 Firebase 設定，不碰 Firestore。
- **不可進入正式建置**：加測試或檢查，確認 `npm run build` 後 `dist/` 沒有這一頁，也沒有 `maps/jobs` 字樣。

### B7. 操作手冊 `docs/offline-maps-ops.md`
繁體中文、給擁有者看，步驟具體到按哪個按鈕：更換 GitHub 鑰匙（含「一年沒用會被 GitHub 自動移除」）、查看本月剩餘分鐘、部署失敗後如何以 `publish` 重新部署（打包與刪除都適用，不必重送原本的請求）、錯誤代碼對照、免金鑰部署失效時從哪裡查起。`docs/remote-rebuild.md` 保留不動（8b 完成前仍用家中電腦流程）。私人 repo 的 `README.md` 寫程式結構與本機測試方式。

### 階段 B 測試（`npm run test:worker`，GitHub 與 Google 金鑰用模擬回應，測試時產生 RSA 金鑰）
- 驗證：沒有 token、簽章錯、過期、錯的 `aud`／`iss`、`alg: none`、未知 `kid`、不在名單、匿名 → 正確代碼，且 GitHub 呼叫次數為 0。
- 路由：只開放兩條；`publish`、多餘欄位、超過 10 張、過大範圍、過大內容被拒；既有路由的測試全部照舊通過。
- 單一工作：兩個同時的開始請求只觸發一次；手動執行中也擋（`job` 為 `null`，`queued`、`running` 各一例，且 `GET /maps/job` 仍回 Worker 上一個工作）；觸發逾時不重送；完成後可再開始。
- 每個錯誤代碼各一例；log 轉址不帶 `Authorization`；**所有回應內容與標頭都不含鑰匙**。

### 階段 A、B 完成後停下
- 兩個 repo 各開一個 PR（說明依 `AGENTS.md` 格式，互相附連結）。`npm run build`、`npm test`、`npm run test:worker`、`npm run test:rules` 通過。
- **不合併、不部署 Worker、不執行 `maps.yml`**，寫實作紀錄後回報「PR 8a 階段 A、B 完成」，等 Claude 審查。

---

## 擁有者要做的事（審查通過後，Claude 會逐步帶）
1. GitHub 產生細部權限鑰匙：只選 `travel-map-tiles`、只給 `Actions: Read and write`、不到期；貼到 Cloudflare Worker 的 Secret `GITHUB_MAPS_TOKEN`。**鑰匙不貼在任何對話或檔案中。**
2. Firebase 主控台把地圖網站的版本保留數設為 3（SPEC §8.2）。

## 階段 C：上線與實際執行（擁有者核准後）
`workflow_dispatch` 的 workflow 檔要先在預設分支才能觸發，所以先合併私人 repo 的 PR。

1. 合併私人 repo 的 PR。
2. **搬入既有兩張地圖**：從正式站 `/tiles/` 取 `salzburg`、`berchtesgaden`，比對 STATUS 紀錄的長度與 SHA-256，**原檔照搬**：`builtAt`、`bbox` 不變，手機才不會誤判有新版本。`label` 為「薩爾斯堡」「貝希特斯加登」。上傳附件、建立 `state` 分支清單（`deleted` 為空）後，以 `publish` 部署。App 網站的檔案保留不動。
3. 以 `gh workflow run` 直接測打包程式，記錄時間與結果：
   - `max_bytes` 設很小打包安道爾 → `too_large`，網站與清單不變。
   - 以盧森堡的範圍、`salzburg` 的名稱打包 → `name_conflict`，網站與清單不變。
   - 跨國界：以 `12.90,47.70,13.20,47.88`、名稱 `border-test` 打包，內容與既有薩爾斯堡比對後刪除。
   - 海邊城市比對（A8）。
4. 部署 Worker：依 STATUS「Cloudflare」規則（先列出既有 Workers、沙箱外執行、不刪除任何東西）。部署後確認短網址與地點搜尋仍正常；secret 尚未設定時 `/maps/*` 不可影響其他路由。
5. 啟動 `npm run dev` 供驗收使用，寫實作紀錄後停下回報「PR 8a 階段 C 完成」。

## 驗收（Claude 執行；測試頁的 Google 登入由擁有者按）
經 Worker、用測試頁，地名只用 `luxembourg`、`andorra-la-vella`：
1. 一次打包兩張 → 網站共 4 張，既有兩張的 SHA-256 不變。
2. 執行中再送一個工作 → 409 `busy`，沒有第二個執行。
3. 重新打包 `luxembourg` → 只有它的 `builtAt` 改變。
4. 刪除 `andorra-la-vella`、再刪除 `luxembourg` → 回到原本兩張。
5. 匿名登入 → 403；登出 → 401；GitHub 沒有新的執行。
6. 測試結束後網站清單、`state` 清單、Release `maps` 附件三者一致，沒有殘留。
7. App 網站首頁與 `/tiles/` 三個檔前後不變；正式站 App 的離線地圖照常可用。
8. 公開 repo 沒有出現行程地點、鑰匙、Actions 執行紀錄。

全部通過後合併公開 repo 的 PR，開始 8b。

## 不在本 PR
App 畫面、分組與取名、App 改讀地圖網站、移除 `/tiles/`、Nominatim 新增參數、下載失敗文字、PR 7b 兩項小修——都在 8b。Rules、Firestore、App 網站的 Hosting 都不部署。

模型（Claude 建議，擁有者可改）：**6.2 Sol（高）**。
