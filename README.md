# GuideMap

GuideMap 是供 1–3 人共同規劃旅行的 iPhone 網頁 App。擁有者可建立行程並分享邀請連結，旅伴可用 Google 或主畫面 App 的邀請碼加入、共同編輯行程與查看地圖。

## 開發

Windows 開發主機使用 Node.js 24、npm 與 PowerShell。截圖使用主機上已安裝的 Chrome。

```powershell
npm ci
.\scripts\prepare-basemap.ps1
npm run dev
```

開發和預覽皆使用 [http://localhost:5173](http://localhost:5173)。

登入與行程資料的本機開發需在另一個終端機啟動 Auth 與 Firestore Emulator。開發及本機預覽均使用模擬專案。

```powershell
firebase emulators:start --only auth,firestore --project demo-travel-map
```

```powershell
npm test
npm run build
npm run preview
```

停止其他使用 5173 的開發或預覽程序後，可執行 `npm run screenshots`，由腳本開啟本機預覽並擷取六張 iPhone 尺寸的底圖畫面。

## 部署

每次部署都要先取得擁有者核准。完整步驟、核對與退版方式見[架構文件](docs/architecture.md)第 6、7 節，以下只列指令。

1. 測試全部通過，並確認部署目標是 `travel-map-ba5ce`。Rules 有改時必須跑 `npm run test:rules`。

```powershell
npm test
npm run test:worker
npm run test:rules
firebase use
firebase projects:list
```

2. 記下目前的 Hosting 版本與 Rules 規則集編號，再執行 `npm run build`，並確認 `dist/` 沒有 `.pmtiles`。

3. 只部署有變更的項目，順序固定為 **Worker → Rules → App 網站**。

```powershell
# Worker：在 worker/ 目錄，先確認帳號內的 Worker 名稱。
# 未確認：這行指令沒有實際部署紀錄，首次使用前請先核對
npx wrangler@4.168.0 deploy

firebase deploy --only firestore:rules --project travel-map-ba5ce
firebase deploy --only hosting:travel-map-ba5ce --project travel-map-ba5ce
```

索引設定有改時，另外部署 `firestore:indexes`。地圖網站由私人 repo 部署，不從這裡部署。

## iOS 與底圖來源

目前最低實機支援版本為 **iOS 27.0.1**（iPhone 12 Pro，PR 0）。請用 Safari 加入主畫面。此版本已驗證 Service Worker 離線啟動、MapLibre 的 WebGL 底圖與 OPFS 檔案讀取。完整 Storage API（包含空間估計與要求持久儲存）從 iOS 17 起提供；較早機型與系統組合尚未完成本 App 的飛航模式驗收。[WebKit 儲存政策](https://webkit.org/blog/14403/updates-to-storage-policy/) · [PR 0 實機紀錄](docs/spike-report.md)

線上底圖由 OpenFreeMap 提供，使用 OpenMapTiles 資料結構及 OpenStreetMap 貢獻者的資料。地圖內顯示並連結三方署名。[OpenFreeMap](https://openfreemap.org/) · [© OpenMapTiles](https://openmaptiles.org/) · [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)

## 文件

- 規格與進度：[規格書](docs/SPEC.md) · [專案狀態](docs/STATUS.md)
- 開發與維護：[架構](docs/architecture.md) · [資料契約](docs/data-contract.md) · [踩坑清單](docs/pitfalls.md)
