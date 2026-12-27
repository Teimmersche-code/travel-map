# GuideMap 資料契約

核對基準：`f955aa8`（2026-12-26，SPEC v10.0）。只寫現況。

- 欄位的意義與設計理由見 [SPEC](SPEC.md) §5，權限見 §6。
- 三者不一致時：能不能寫入以 `firestore.rules` 為準，應該怎樣以 SPEC 為準，並回報差異。
- 改到資料、Rules 或讀寫程式時，在同一個 PR 更新本檔。
- PR 10（SPEC v10.1 §8）將監聽與查詢綁定在畫面上。離開行程時停止監聽、照片同步與路線查詢，已交給 Firestore 的寫入照常送出。照片待送紀錄依帳號與路徑追蹤，直到寫入完成或失敗。

## 1. 總覽

```
users/{uid}
trips/{tripId}
 ├─ invites/{code}
 ├─ days/{dayId}
 ├─ places/{placeId}
 │   └─ photos/{photoId}
 ├─ legs/{fromPlaceId_toPlaceId}
 └─ legOptions/{optionId}
```

| 資料 | 讀 | 新增、修改 | 刪除 |
|---|---|---|---|
| `users` | 本人（只能單筆讀，不能列出） | 本人 | 不開放 |
| `trips` | 成員 | 新增：允許名單內的 Google 帳號。修改：見第 3 節 | 擁有者，且未封存 |
| `invites` | 成員 | 擁有者新增，不能修改 | 擁有者；或加入者用掉自己那張 |
| `days`、`places`、`legs`、`legOptions` | 成員 | 成員 | 成員 |
| `photos` | 成員 | 成員 | 成員；封存後只有擁有者 |

- 子集合的新增、修改、刪除都要求行程未封存。唯一例外是擁有者可刪除已封存行程的照片。
- 成員沒有唯讀身分。App 的「檢視模式」只隱藏按鈕，不是權限。
- 規則沒列出的子集合一律不能讀寫。
- 一個行程最多 3 人（含擁有者）。

## 2. 共通規則

- 日期是 `YYYY-MM-DD` 字串或 null；時刻是 `HH:MM` 字串，沒有時區。
- 時間戳記用伺服器時間，Rules 會比對。例外是邀請的 `createdAt`、`expiresAt` 與連線的 `draftFetchedAt`、方案的 `fetchedAt`，由裝置寫入。
- 除了 `trips` 文件，各類文件都限定欄位，多一個欄位就會被拒絕。`trips` 則在新增時限定欄位，修改時限定可改哪些欄位。
- Rules 不檢查引用是否存在。App 會略過兩端地點不存在的連線，以及連線不存在的方案；`dayId` 指向不存在的天時，視為候選。

下表「限制」是 Rules 的檢查。標「App」的只有 App 檢查。

## 3. 欄位

### `users/{uid}` 個人資料

| 欄位 | 限制 |
|---|---|
| `name` | 1–60 字 |
| `avatar` | 可省略；`p` 加兩位數字。App：只認得目前的角色清單 |
| `updatedAt` | 伺服器時間 |

讀寫：`trips/data.ts`（`saveMemberProfile`、`joinTrip`、`refreshProfileCopy`）、`trips/member-profile.ts`。行程內的名稱與頭像是給旅伴看的副本（決策 DI）。

### `trips/{tripId}` 行程

| 欄位 | 限制 | 誰能改（未封存時） |
|---|---|---|
| `name` | 1–100 字 | 成員 |
| `startDate`、`endDate` | 日期或 null，起日不晚於迄日 | 成員 |
| `timezone` | 1–100 字。App：從時區清單選 | 成員 |
| `countries` | 最多 10 個兩碼大寫字母；舊資料可能沒有。App：有效代碼、不重複 | 成員 |
| `ownerUid` | 建立者 | 不能改 |
| `memberUids` | 最多 3 人，擁有者在第一位 | 加入者加自己；擁有者移除別人 |
| `memberNames`、`memberAvatars`、`memberLastSeen` | 以 uid 為鍵；頭像可能沒有 | 只能改自己那一項；擁有者移除成員時一併刪除 |
| `memberAuth` | `google` 或 `code` | 本人升級為 Google 時改自己的 |
| `lastJoinCode` | 加入時寫入的邀請碼 | 加入者 |
| `offlineRegions` | 最多 10 筆。App：每筆格式（`offline/regions.ts`） | 擁有者 |
| `status`、`archivedAt` | `active` 或 `archived` | 擁有者（封存後也能改） |
| `photosPurged` | 照片是否已移出 | 擁有者：封存時改 true、一般時改 false |
| `createdAt`、`updatedAt` | 伺服器時間 | 隨上述修改 |

- 每次修改只能屬於一種類別，例如不能同時改名稱和離線地圖清單。
- `offlineRegions` 每筆：`name`、`label`（可省略）、`bbox`、`file`、`sizeBytes`、`builtAt`。
- 寫入：`trips/data.ts`、`offline/edit-regions.ts`、`photos/archive-data.ts`、`firebase/account.ts`、`trips/trip-transfer.ts`。

### `invites/{code}` 邀請

| 欄位 | 限制 |
|---|---|
| 文件 ID | 22 字元隨機碼 |
| `createdAt` | 裝置時間；最多只能比伺服器時間晚 5 分鐘 |
| `expiresAt` | 剛好是 `createdAt` 加 7 天，且未到期 |
| `createdBy` | 本人 |

加入行程與刪除邀請必須在同一批次（決策 N）。讀寫：`trips/data.ts`、`trips/TripScreen.tsx`。

### `days/{dayId}` 天

| 欄位 | 限制 |
|---|---|
| `date` | 日期或 null。同一天重複時 Rules 不擋，由 App 處理（決策 U） |
| `title` | 最多 100 字 |
| `color` | `#RRGGBB` |
| `order` | 數字；只用來排未定日期的天 |

沒有 `updatedAt`、`updatedBy`，查不到誰改的。讀寫：`days/data.ts`。

### `places/{placeId}` 地點

| 欄位 | 限制 |
|---|---|
| `name` | 1–200 字 |
| `lat`、`lng` | ±90、±180 |
| `category` | `sight`、`food`、`cafe`、`shop`、`lodging`、`station`、`other` |
| `dayId` | 天的 ID 或 null（候選）；住宿一律 null |
| `order` | 數字，當天或候選內的順序 |
| `plannedTime` | `HH:MM` 或 null |
| `stayMinutes` | 0 以上或 null |
| `note`、`hours`、`price` | 文字，最多 5,000、1,000、500 字 |
| `links` | 最多 20 筆 `{ label, url }`；label 100 字、url 2,048 字且為 http(s) |
| `checkInDate`、`checkOutDate` | 只有住宿可填；有退房必須有入住，且退房不早於入住 |
| `updatedAt`、`updatedBy` | 伺服器時間、本人 |

- `price` 是自由文字，不是數字。
- 住宿每個地點只有一段入住期間。沒填入住日期就算候選。
- 讀寫：`places/data.ts`；刪除天時由 `days/data.ts` 移到候選；刪除由 `firebase/cascade.ts` 處理。

### `photos/{photoId}` 照片

| 欄位 | 限制 |
|---|---|
| 文件 ID | App：`0`–`4`，避免兩人同時上傳互相覆蓋 |
| `data` | JPEG 位元組，最多 900,000 bytes |
| `width`、`height` | 正整數 |
| `caption` | 最多 500 字 |
| `order` | 0–4 |
| `createdAt`、`createdBy` | 建立後不能改 |
| `updatedAt` | 伺服器時間；照片同步靠它判斷 |

每個地點最多 5 張只由 App 檢查。上傳後只能改 `caption`、`order`、`updatedAt`。讀寫：`photos/data.ts`、`photos/cache.ts`、`photos/archive-data.ts`。

### `legs/{fromPlaceId_toPlaceId}` 連線

| 欄位 | 限制 |
|---|---|
| 文件 ID | 必須等於兩端地點 ID 以 `_` 相接 |
| `fromPlaceId`、`toPlaceId` | 不可相同 |
| `draftKind` | `walk`、`straight`、`pending` |
| `draftPolyline`、`draftDurationMin`、`draftDistanceM` | `walk` 時必填，其他一律 null；折線最多 20,000 字元 |
| `draftFetchedAt` | 時間或 null |
| `primaryOptionId` | 主要方案 ID；可省略或為 null |
| `updatedAt`、`updatedBy` | 伺服器時間、本人 |

有方向，A→B 與 B→A 是兩份。讀寫：`legs/data.ts`，由 `legs/useRoutes.ts` 呼叫。

### `legOptions/{optionId}` 方案

| 欄位 | 限制 |
|---|---|
| `legId` | 所屬連線 |
| `kind`、`manualMode` | `walk`、`transit`、`manual`；`manualMode` 只有手動方案可填 |
| `segments` | 1–16 段。App：每段內容（`legs/segments.ts`，決策 AD） |
| `durationMin`、`distanceM` | 0 以上或 null |
| `timeSource` | `transitous`、`google`、`manual` |
| `routeEdited` | 是否改過路線 |
| `queryBasis`、`queryDate`、`departuresInWindow`、`fetchedAt` | 查詢依據，可為 null |
| `lastDeparture`、`lastDepartureDate` | 保留欄位，App 一律寫 null（決策 AU） |
| `fare`、`note` | 文字，最多 200、5,000 字 |
| `googleMapsUrl` | http(s) 網址或 null，最多 2,048 字 |
| `createdAt` | 建立後不能改；方案 A、B、C 依此排序 |
| `updatedAt`、`updatedBy` | 伺服器時間、本人 |

- `segments` 每段有 10 個欄位，全部必填，可為 null 的見 `src/model/index.ts`。
- 不儲存每班車的發車時刻（決策 AB）。
- 讀寫：`legs/data.ts`。

## 4. 不在 Firestore 的資料

| 資料 | 格式與位置 | 限制 |
|---|---|---|
| 行程匯出檔 | `travel-map-trip` 第 1 版 JSON，`trips/trip-json.ts` | 含行程資訊、天、地點、連線、方案。不含成員、邀請、照片。匯入時會換掉所有 ID，且不接受多餘欄位 |
| 照片備份 | zip 加 `manifest.json`，`photos/archive.ts` | 只在封存且照片未移出時產生 |
| 離線地圖清單 | 地圖網站的 `manifest.json`，`offline/catalog.ts` | 單檔上限 100,000,000 bytes |
| 打包工作 | Worker 的 Durable Object | 只保留最近一筆 |

所有成員都能匯出行程；只有可建立行程的帳號能匯入。

## 5. 新增一種資料時要一起改的地方

以「行程底下新增一個子集合」為例。**標 ⚠ 的漏改時不會出現錯誤，最容易遺漏。**

| 位置 | 要做的事 | 漏改的結果 |
|---|---|---|
| `SPEC.md` §5、§6 | 欄位與權限，先經擁有者同意 | 沒有驗收依據 |
| `firestore.rules`、`test/rules/` | 成員、封存、欄位檢查與測試 | 全部被拒 |
| `src/model/index.ts` | 型別 | 編譯錯誤 |
| 該區的 `data.ts` | 監聽、欄位層級更新、新增時呼叫 `markTripChildCreated` ⚠ | 刪除行程時可能漏刪剛新增的資料 |
| `firebase/cascade.ts` 的 `tripChildren` ⚠ | 刪除行程時一併刪除；屬於地點的還要加進 `deletePlaceCascade` | 留下讀不到也刪不掉的資料，持續占空間（決策 BB） |
| `trips/trip-json.ts`、`trips/trip-transfer.ts` ⚠ | 匯出、檢查、換 ID、匯入，並決定格式版本 | 備份默默少一種資料 |
| `offline/prepare-data.ts`、`offline/use-prepare-photos.ts` ⚠ | 準備離線時讀進本機 | 顯示可離線，其實缺資料 |
| `firebase/clear-cache.ts`（兩份清單）⚠ | 判斷有沒有離線資料、計算未同步筆數 | 筆數錯誤 |
| `firebase/usage.ts` ⚠ | 雲端用量估計 | 低估用量 |
| `firebase/write-notices.ts`、`TripWorkspace.tsx` 的名稱對照與 `pendingChanges` ⚠ | 失敗提示的中文名稱、未同步筆數 | 提示顯示英文代號、筆數偏低 |
| `firestore.indexes.json` | 大型欄位設定索引豁免（SPEC §8.2） | 多占儲存空間 |
| 本檔、`manual.md` | 更新說明 | 文件過期 |

在既有資料**加欄位**時，也要改 Rules 的欄位清單、型別、`trip-json.ts` 的欄位表與測試，並先部署 Rules。退版限制見[踩坑清單](pitfalls.md)第 12 項。

目前沒有測試會自動比對上述清單是否一致。
