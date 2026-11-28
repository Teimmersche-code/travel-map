# 任務：PR 2 登入、資料模型、Security Rules、行程 CRUD、邀請連結（docs/SPEC.md §10.1 PR 2）

> **狀態：草稿。PR 1 合併、擁有者確認樣式後才開始。** 開始前 Claude 會更新本檔並移除這行。

開始前先讀 `AGENTS.md`、`docs/SPEC.md`（§5、§6、§6.1、§6.2、§6.3、§7.1、§11）、`docs/STATUS.md`、`docs/spike-report.md` 第 2、3、8、11 項，以及 `spike/firestore.rules` 與 `spike/test/firestore.rules.test.mjs`（PR 0 已驗證的邀請 Rules，可作為起點）。
本 PR **不做**：地點、天數、交通段的畫面與欄位驗證（PR 3、4）、離線底圖與「準備離線」（PR 5、6）、照片（PR 6）、封存與釋放照片空間（PR 7）。

## 分支與交付
- 分支：`pr2-auth`（Claude 會從合併 PR 1 後的 `main` 建立）。
- 每完成一個階段就 commit、push，並在 STATUS「實作紀錄」新增一則（只改這一節）。
- 完成後 `gh pr create --base main`，**不要合併**。
- 模型：Rules 與登入用 Astra（高），其餘可用 Sol（高）。

## 階段 A：Firebase 初始化
1. `src/firebase/config.ts`：使用 STATUS「環境資訊」的 `firebaseConfig`，但 **`authDomain` 改為 `travel-map-ba5ce.web.app`**（§6.3）。
2. App Check：reCAPTCHA Enterprise provider，site key 用 STATUS 記載的公開值，`isTokenAutoRefreshEnabled: true`。Firestore 已強制驗證，沒有 App Check 的請求會被拒。
3. Auth persistence：`indexedDBLocalPersistence`。
4. Firestore：依 §4 使用 `persistentLocalCache`（離線行為的驗收在 PR 5，本 PR 只要初始化正確）。
5. 本機開發一律接 Auth 與 Firestore Emulator（PR 0 的設定可沿用），不要讓 localhost 寫入正式資料庫。

## 階段 B：登入（§6.3）
1. Google 登入以 `signInWithRedirect` 為主，`signInWithPopup` 為備用（介面上放在「其他登入方式」之類較不顯眼的位置）。
2. **`GoogleAuthProvider` 一律設 `prompt: 'select_account'`**（PR 0 第 11 項：未設定時 Google 會自動沿用裝置上已登入的帳號，造成綁錯帳號或 `auth/credential-already-in-use`）。
3. 匿名升級：`linkWithRedirect` 為主、`linkWithPopup` 為備用。升級成功後，App 把自己在 `memberAuth` 的值由 `'code'` 改為 `'google'`（每個所屬行程各更新一次；見階段 C 第 4 點）。
4. `auth/credential-already-in-use` 等錯誤要顯示可理解的中文說明（例：「這個 Google 帳號已經綁定其他身分」），不可只顯示錯誤代碼。
5. 登出：設定頁提供。匿名身分登出前明確警告「登出後此身分無法找回，需要請擁有者重新邀請」。

## 階段 C：資料模型與 Security Rules
1. `src/model/`：依 §5 定義全部型別（含 days、places、legs、photos、Segment、Region），本 PR 只實作 trips 與 invites 的讀寫。
   - **trips 新增欄位 `memberLastSeen: { [uid]: timestamp }`**（擁有者 2026-11-28 決定；§5 原本沒有，用於 §6.2 成員名單的「最後上線時間」）。
2. 正式 Rules 放在根目錄 `firestore.rules`，`firebase.json` 加入 `firestore` 區塊。測試放 `test/rules/`，用 Emulator 執行（`npm run test:rules`）。
3. trips：
   - 讀取：只有 `memberUids` 內的使用者。
   - 建立：`sign_in_provider == 'google.com'` **且** uid 在允許名單內（決策 M）。允許名單寫在 Rules 中（完整 UID，決策 M 已接受公開；其他文件仍只寫末四碼）。擁有者 UID 由擁有者從 Firebase 主控台 Authentication 複製後提供，**不要用 `auth:export` 或任何會輸出 email 的方式取得**。建立時 `ownerUid == request.auth.uid`、`memberUids == [ownerUid]`、`memberAuth[ownerUid] == 'google'`、`memberLastSeen[ownerUid] == request.time`、`status == 'active'`，並驗證所有欄位型別與長度。
   - 更新：
     - 成員（含擁有者）：可改 `name`、`startDate`、`endDate`、`timezone`、`updatedAt`（§6 第一點：成員可讀寫行程，只有列出的動作限擁有者）。
     - 只有擁有者：移除成員（同時移除該 uid 的 `memberUids`、`memberNames`、`memberAuth`、`memberLastSeen` 項目）。不可移除自己、不可改 `ownerUid`。
     - 加入：沿用 §6.2「Security Rules 必須檢查」全部條件（PR 0 已測）；加入時另寫入自己的 `memberLastSeen[uid] == request.time`。
     - **最後上線**：成員只能更新**自己**的 `memberLastSeen[uid]`，值必須等於 `request.time`（用 `serverTimestamp()` 寫入），其他欄位不變（`updatedAt` 也不改）。
     - **加入方式升級（擁有者 2026-11-28 決定）**：成員只能把**自己**的 `memberAuth[uid]` 由 `'code'` 改為 `'google'`，且 `request.auth.token.firebase.sign_in_provider == 'google.com'`；其他欄位不變。
   - 刪除：只有擁有者。
   - `status`、`archivedAt`、`photosPurged`、`offlineRegions` 本 PR 不開放修改（PR 5、7 再加）。
4. invites：只有成員可讀；只有擁有者可在 `status == 'active'` 時建立、刪除；`expiresAt == createdAt + 7 天`、`createdBy == 擁有者`、code 至少 128 bits（22 字元 base64url）。
5. days、places、legs：成員可讀寫，`status == 'archived'` 時禁止寫入（§6）。欄位驗證在 PR 3、4 補上。photos：成員可讀，本 PR 一律禁止寫入（PR 6 再開放）。
6. Emulator 測試至少涵蓋（SPEC §10.1 PR 2 驗收）：
   - 非成員不可讀行程與子集合；成員可以。
   - 允許名單外的 Google 帳號、匿名身分不可建立行程；擁有者 UID 可以。
   - 成員在行程內編輯 days／places／legs 不受影響；封存行程的子集合不可寫。
   - PR 0 第 11 項的全部邀請案例（過期、不存在、竄改他人欄位、超過 3 人、非成員讀 invites、非擁有者建立 invite）。
   - `memberAuth` 升級：本人且為 Google 登入可改 `'code'→'google'`；改別人的、改成 `'code'`、匿名狀態下改、順帶改其他欄位，皆拒絕。
   - 擁有者移除成員可以；成員移除他人、擁有者移除自己皆拒絕。
   - `memberLastSeen`：本人以 `request.time` 更新可以；改別人的、寫入非伺服器時間（過去或未來的時間）、順帶改其他欄位，皆拒絕。

## 階段 D：畫面
1. 行程列表（§7.1 的基本部分）：卡片顯示名稱與日期，依出發日排序、未定日期排後面。封存區與離線狀態不做（PR 5、7）。
2. 新增行程（僅允許名單內的帳號看得到按鈕）、編輯名稱／日期／時區（成員皆可）、刪除行程（擁有者，需確認；本 PR 的行程沒有子集合資料，刪除行程文件即可，並刪除 invites）。
3. 行程設定：成員名單（名稱、加入方式、最後上線時間）、移除成員、邀請旅伴、撤銷邀請。
   - 最後上線的寫入：成員**有網路時**開啟行程，若自己的 `memberLastSeen` 距今超過 24 小時才寫一次。離線時不寫，避免排隊的寫入在上線後才送出。
   - 名單顯示相對時間（例：「今天」「3 週前」）。名稱相同的成員，名單上要能明顯區分（例：附上最後上線與加入方式）。
4. 邀請（§6.2）：
   - 擁有者產生連結 `https://travel-map-ba5ce.web.app/join/<tripId>/<code>`，用 Web Share API 開 iOS 分享選單，並提示「只傳給要邀請的人」。
   - 旅伴端 A（Google）與 B（只用邀請碼）兩條流程依 §6.2 實作。Safari（非 standalone）只顯示加入主畫面步驟與「複製邀請碼」，不允許以邀請碼加入。
   - 「我有邀請碼」讀取剪貼簿：**失敗或內容不是邀請碼時，在按鈕旁顯示明顯的錯誤訊息**，並提供手動貼上的輸入框（PR 0 第 11 項：擁有者以為按鈕沒反應）。
5. 地圖畫面沿用 PR 1，本 PR 不在地圖上加功能。

## 部署（每次部署前停下來等擁有者核准）
- 先 `firebase use`、`firebase projects:list` 確認 `travel-map-ba5ce`。
- `firebase deploy --only firestore:rules,hosting --project travel-map-ba5ce`。Rules 必須在 Emulator 測試全部通過後才部署。

## iPhone 實機（寫在 PR 說明，逐步列出；擁有者一次測完）
SPEC §10.1 PR 2：在主畫面 App（`web.app`）測
1. 擁有者 Google **redirect** 登入成功，冷啟動後仍登入；可建立行程。
2. **popup** 登入成功（用另一個 Google 帳號），冷啟動後仍登入；**看不到新增行程，且無法建立**。
3. 旅伴（另一支裝置或另一個主畫面 App 身分）用邀請連結以邀請碼加入 → 以 **redirect 連結 Google** → 仍是成員、名單顯示加入方式為 Google，冷啟動後保持。
4. 非成員開啟行程網址看不到內容。

## 執行方式
1. 依階段 A → B → C → D 連續進行，只在需要擁有者操作時停下（提供擁有者 UID、核准部署、iPhone 實測）。
2. 每個階段 commit、push、寫實作紀錄。
3. 規格不清時寫在 PR 說明「疑問」欄並回報，不自行改設計。
4. 對話被摘要時，先重讀 `AGENTS.md` 與 `docs/tasks/pr2.md`。
