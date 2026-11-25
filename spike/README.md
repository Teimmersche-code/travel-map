# PR 0 技術驗證操作手冊

測試順序依序為第 4 項、核准部署、第 1 與 11 項首次測試、第 2、3、5、6、7、9、10 項、第 1 與 11 項隔兩天重測，最後執行第 8 項。每項在測試頁填寫觀察、按「複製結果」並貼回給實作者。兩天從各項在 iPhone 首次成功時起算。[驗收標準](../docs/SPEC.md#100-pr-0技術驗證開工前必做)

## 第 4 項　Windows 打包與比對

以下命令從 repo 根目錄執行。下載前請擁有者先核准用量。2026-11-24 查得首次打包共約 2.36 GB，其中奧地利 OSM 816 MB、Planetiler 93 MB、世界水域 934 MB、Natural Earth 433 MB、湖泊中心線 81 MB。另有字型及圖示來源包約 61.63 MB。估計需預留 10–15 GB 給快取、建置暫存與輸出。[Geofabrik 奧地利](https://download.geofabrik.de/europe/austria.html) · [Planetiler v0.10.2](https://github.com/onthegomap/planetiler/releases/tag/v0.10.2) · [OpenFreeMap 公開資產](https://assets.openfreemap.com/files.txt)

```powershell
& .\spike\scripts\build-offline.ps1 -Name salzburg -Source austria -Bounds '12.90,47.70,13.20,47.88'
& .\spike\scripts\prepare-basemap.ps1
Set-Location spike
npm ci
npm run build
npm run preview
```

腳本需要 Java 21 以上。原始資料與 jar 存在 `%LOCALAPPDATA%\travel-map`，七天內重跑會沿用。地圖與清單產生在 repo 根目錄的 `dist-tiles/`。建置時只複製清單列出的成品至 `spike/dist/tiles/`，在 Workbox 完成預快取清單後才複製。Positron 的三組 Noto Sans 字型及一般、雙倍解析度圖示會放進 App，與線上、離線底圖共用。[Positron 樣式](https://tiles.openfreemap.org/styles/positron)

1. 在 Windows Chrome 開啟 `http://localhost:5173`，點「Planetiler 線上與離線比對」。確認頁首的連線狀態，並看見線上底圖。
2. 在「本機 PMTiles」選取 `dist-tiles/salzburg.pmtiles`。預期兩圖出現相同視角。移動或縮放任一張，確認另一張同步。
3. 點「薩爾斯堡」，等兩張圖的街道和文字出現，按「記錄目前視角與圖徵」。再點「Freilassing（德國側）」並重複記錄。結果會列出每張圖的中心、縮放級別、交通與建築圖徵數，以及可見街名。這些數字會隨畫面大小改變，請在同一裝置比較。
4. 在「觀察紀錄」填寫結果，再點「複製結果」。清單的位元組數須與實際檔案一致。Windows 瀏覽器離線時可取消「顯示線上底圖」，選本機檔檢查文字及圖示；iPhone 持久儲存與隔兩天冷啟動另由第 1 項驗證。
5. 若裝置已有檔案，直接在「本機 PMTiles」選取。若需要部署版本，點「下載跨境比對檔（約 10 MB）」一次，等整個檔案下載完成，再用「本機 PMTiles」選它。開啟比對頁、移動地圖和選檔都只會從本機讀取 PMTiles。開發與預覽皆固定使用 5173，測 Service Worker 或 `/tiles/` 時請使用建置後的 preview。

產生的地圖使用 OpenStreetMap 資料與 OpenMapTiles schema。Positron 樣式、glyphs 和 sprites 源自 OpenFreeMap。測試頁保留來源標示。[OpenStreetMap](https://www.openstreetmap.org/copyright) · [OpenMapTiles](https://openmaptiles.org/) · [OpenFreeMap 授權說明](https://openfreemap.org/)

### 跨國打包補驗

Osmosis 安裝核准後，從官方 GitHub 發行頁下載 ZIP，解壓到使用者快取，使 Windows 啟動檔位於 `%LOCALAPPDATA%\travel-map\tools\osmosis-0.49.2\bin\osmosis.bat`。腳本以完整路徑啟動。巴伐利亞資料下載另行核准。兩者就緒後，從 repo 根目錄用 PowerShell 執行下列命令，可同時保留前次奧地利單檔供比對。[Osmosis 官方發行頁](https://github.com/openstreetmap/osmosis/releases/tag/0.49.2)

```powershell
& .\spike\scripts\build-offline.ps1 -Name salzburg-bayern -Source austria,bayern -Bounds '12.90,47.70,13.20,47.88'
```

在比對頁「本機 PMTiles」選取 `dist-tiles/salzburg-bayern.pmtiles`，依第 3 步記錄兩個視角。若合併失敗，先回報錯誤；合併及比圖成功後，再以相同雙來源、另一個檔名與較大範圍產生約 40 MB 的實機測試檔。

```powershell
& .\spike\scripts\build-offline.ps1 -Name salzburg-chiemgau -Source austria,bayern -Bounds '12.26,47.53,13.27,47.99' -CacheOnly
```

`-CacheOnly` 沿用已驗證的現有來源及合併 PBF，並關閉 Planetiler 下載。快取缺檔時會停止。建置後的實機測試檔路徑為 `/tiles/salzburg-chiemgau.pmtiles`。
