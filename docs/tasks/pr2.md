# 任務：PR 2 登入、資料模型、Security Rules、行程 CRUD、邀請連結（docs/SPEC.md §10.1 PR 2）

開始前先讀 `AGENTS.md`、`docs/SPEC.md`（§5、§6、§6.1、§6.2、§6.3、§7.1、§11）、`docs/STATUS.md`、`docs/spike-report.md` 第 2、3、8、11 項，以及 `spike/firestore.rules` 與 `spike/test/firestore.rules.test.mjs`（PR 0 已驗證的邀請 Rules，可作為起點）。
本 PR **不做**：地點、天數、交通段的畫面與欄位驗證（PR 3、4）、離線底圖與「準備離線」（PR 5、6）、照片（PR 6）、封存與釋放照片空間（PR 7）。

## 分支與交付
- 分支：`pr2-auth`（Claude 已從合併 PR 1 後的 `main` 建立並推上 GitHub）。`git fetch` 後切換到此分支，`git pull` 再開始。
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

## 修正 1（2026-11-28，Claude 審查 Rules 的結果；SPEC v1.8 決策 N）
**部署仍暫停**：完成本節、測試全部通過並 push 後停下，等 Claude 重新審查 `firestore.rules`，擁有者才核准部署。模型用 Astra（高）。

### 問題（🔧 重大）
`join()` 只檢查 `validInvite(tripId, next.lastJoinCode)`。加入者如果不寫 `lastJoinCode`，`next.lastJoinCode` 就等於上一位旅伴留下的值；只要那個邀請仍有效，**不知道邀請碼也能加入**（例：被移除的成員、拿過舊連結的人、看過 `/trips/<id>` 網址的人）。現有測試沒有涵蓋「更新中不寫 `lastJoinCode`」。

### 1. 先寫重現測試
在 `test/rules/firestore.test.mjs` 加一個測試：`guest` 以 `code` 加入後，`outsider` 只送 `memberUids`、`memberNames`、`memberAuth`、`memberLastSeen`（**不送** `lastJoinCode`）→ 應 `assertFails`。先用**目前的** Rules 跑一次，確認這個測試失敗（代表漏洞可重現），把結果寫進 PR 說明，再進行第 2 步。

### 2. Rules（SPEC §6.2「加入時寫入」「Security Rules 必須檢查」）
- `join()`：除了現有條件，再要求 `!existsAfter(/databases/$(database)/documents/trips/$(tripId)/invites/$(next.lastJoinCode))`。`validInvite()` 維持用 `exists`／`get` 檢查寫入前的狀態。
- `invites/{code}` 的 `allow delete` 改為「擁有者撤銷」**或**「加入者在同一批次刪除自己使用的邀請」：
  - 擁有者：維持 `owner(parentTrip()) && parentTrip().status == 'active'`。
  - 加入者：`request.auth != null`、`!(request.auth.uid in parentTrip().memberUids)`（寫入前不是成員），且 `getAfter(行程).data.memberUids` 含自己、`getAfter(行程).data.lastJoinCode == code`。
- 邀請建立（🔧 小，時鐘誤差）：`createdAt <= request.time` 改為 `createdAt <= request.time + duration.value(5, 'm')`，其餘不變（`expiresAt == createdAt + 7 天`、`expiresAt > request.time`）。原因：`createInvite` 用手機時間 `Timestamp.now()`，手機時鐘比伺服器快時會偶發失敗。

### 3. App
- `joinTrip`：改為 `writeBatch`，同時更新行程文件並刪除 `invites/{code}`。
- 加入失敗（`permission-denied`）顯示「這個邀請已被使用或已失效，請向擁有者索取新的邀請連結」。
- 擁有者產生邀請的畫面，提示改為「每個連結只能讓一個人加入，只傳給要邀請的人」。
- 邀請清單只會剩未使用的邀請，不需另外標示「已使用」。

### 4. 測試（Emulator，全部要通過）
- 第 1 步的重現測試（修正後應通過，即被拒絕）。
- 只更新行程、沒有在同一批次刪除邀請 → 拒絕。
- 邀請被 A 使用後，B 用同一個邀請碼（不論有沒有寫 `lastJoinCode`）→ 拒絕。
- 被移除的成員用原本的邀請碼重新加入 → 拒絕。
- 刪除邀請：非成員單獨刪除（沒有一起加入）、非擁有者的成員刪除、加入者刪除**另一個**邀請 → 皆拒絕；加入者在同一批次刪除自己用的邀請 → 通過。
- 並行加入：兩人用**同一個**邀請碼同時加入 → 只有一人成功；兩人用**不同**邀請碼同時加入、名額只剩 1 → 只有一人成功（3 人上限）。
- 修改既有測試中重複使用同一邀請碼的地方（例：`join(outsider)`、並行加入），改為各自使用不同邀請碼。
- 邀請建立：`createdAt` 比伺服器時間快 1 分鐘 → 通過；快 6 分鐘 → 拒絕。
- 原有 11 組測試的其他案例保持通過；`npm run build`、`npm test` 通過。

### 5. Windows Chrome 驗證（Emulator）
用獨立身分重跑：產生邀請 → 旅伴 A 加入成功、邀請從清單消失 → 旅伴 B 用同一個連結被拒並看到上述訊息 → 擁有者移除 A → A 用原連結重新加入被拒。

### 6. 交付
commit、push 到 `pr2-auth`，在 STATUS「實作紀錄」新增一則，PR 說明補上本次修正與第 1 步的重現結果。iPhone 實機步驟不變。**不要部署**，停下來回報。

## 修正 2（已取消，2026-11-29：原因是測試時貼錯邀請連結，非程式問題；不需執行）

~~原標題：iPhone 實測發現正式環境旅伴無法加入——先調查~~
模型用 Astra（高）。本節只做調查並回報；**不改 Rules、不部署、不 commit 任何邀請連結或真實資料**。

### 現象（擁有者 iPhone 實測第 4 步）
- 擁有者在正式環境建立「測試行程」並產生邀請（有效至 2026-12-05），成員只有擁有者，邀請仍在清單中。
- 主畫面 App 登出後，「我有邀請碼」貼上邀請連結 →「確認邀請」→ 只用邀請碼加入、填名稱、勾選 →「加入行程」：顯示「這個邀請已被使用或已失效…」（即 `joinTrip` 收到 `permission-denied`）。
- 同一畫面再按一次（匿名身分已存在）仍失敗 → 不是「匿名登入後立刻寫入」的時間差。
- 擁有者帳號回去看：成員仍只有 1 人，邀請仍在 → 伺服器在邀請有效時拒絕了加入。
- Emulator 15 組測試通過，代表問題可能在正式環境（部署的 Rules 版本、資料內容）或 Emulator 測不到的差異。

### 調查步驟（依序，找到原因就停下回報）
0. **確認正式環境目前生效的 Rules**：用 Firebase Rules API（`firebaserules.googleapis.com`，`projects/travel-map-ba5ce/releases/cloud.firestore` → 取 ruleset 原文）或 Firebase 主控台，確認生效版本含 `usedToJoin` 與 `!existsAfter(path)`，並與 repo 的 `firestore.rules` 逐字比對。不一致就停下回報。
1. **Windows Chrome 正式環境重現**：擁有者會在對話中直接給你邀請連結（只在本機使用，不可寫進 repo、PR、STATUS）。用已安裝的 PWA（獨立視窗，未登入狀態）走「我有邀請碼」→ 只用邀請碼加入，名稱用「旅伴測試二」。記錄結果、DevTools Console 的錯誤（code 與 message）、Network 中 Firestore commit 請求的回應。
   - 若成功：問題只在 iPhone。記下並停下回報（擁有者之後會移除這個測試成員、重新產生邀請）。
2. **若 Windows 也失敗**：用擁有者帳號讀出正式環境該行程文件與邀請文件的**完整欄位與型別**（`memberUids`、`memberNames`、`memberAuth`、`memberLastSeen`、`lastJoinCode`、`status`；邀請的 `createdAt`、`expiresAt`、`createdBy`），在 Emulator 以相同內容 seed（文件 ID、uid 可換成虛構值，但型別與結構要一致），再用 **App 的 `joinTrip`（不是測試輔助函式）** 搭配 Auth Emulator 匿名登入執行一次。開 Rules 覆蓋報告（`/emulator/v1/projects/<projectId>:ruleCoverage.html`）找出哪一個條件為 false。
3. 回報：原因、證據（Console 錯誤、覆蓋報告截圖或摘錄、Rules 比對結果）、建議修法。修法等 Claude 審查、擁有者同意後才進行。

### 交付
在 STATUS「實作紀錄」新增一則調查結果（不可含邀請連結、email、真實資料），commit、push 到 `pr2-auth`，停下回報。
