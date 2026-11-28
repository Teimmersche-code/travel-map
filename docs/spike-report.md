# PR 0 技術驗證報告

| # | 項目 | 結果 | iOS 版本 | 測試日期 |
|---|---|---|---|---|
| 1 | iPhone 離線底圖 | 通過 | 27.0.1 | 2026-11-25、2026-11-27 |
| 2 | 主畫面 Google 登入 | 通過 | 27.0.1 | 2026-11-27 |
| 3 | Firestore 離線快取 | 通過 | 27.0.1 | 2026-11-27 |
| 4 | Planetiler 離線檔 | 通過（Windows 跨國補驗） | — | STATUS 進度表未列日期 |
| 5 | Transitous 涵蓋範圍 | 通過 | 27.0.1 | 2026-11-26 |
| 6 | Nominatim 定位 | 通過 | 27.0.1 | 2026-11-26 |
| 7 | 照片處理 | 通過 | 27.0.1 | 2026-11-27 |
| 8 | App Check | 通過（已開啟強制驗證） | 27.0.1 | 2026-11-27 |
| 9 | Google Maps 短網址 | 有條件通過（擁有者已接受） | 27.0.1 | 2026-11-26 |
| 10 | Photon 打字建議 | 通過 | 27.0.1 | 2026-11-26 |
| 11 | 邀請碼加入 | 通過（popup 連結 Google 成功） | 27.0.1 | 2026-11-25、2026-11-27 |

2026-11-26 第 2、3、7 項經核准發布到 `travel-map-ba5ce` 的 Firebase Hosting。首頁、程式、Service Worker 與地圖清單均與本機建置逐位元組一致。Service Worker 有 783 筆預快取，PMTiles 為 0 筆。這三項的表列結果以 iPhone 實機為準。[正式網站](https://travel-map-ba5ce.web.app/)

## 1. iPhone 離線底圖

在主畫面 App 下載約 40 MB 的檔案，記錄儲存方式與大小。飛航模式冷啟動後縮放，隔兩天重測。

Windows 已備妥 `/tiles/salzburg-chiemgau.pmtiles`（41,688,360 bytes）。本機 preview 整檔下載與 Range 讀取通過。

2026-11-25 實作測試頁。按下載時先呼叫 `storage.estimate()` 與 `storage.persist()`，再讀清單和整個檔案。gzip 或缺少可靠 `Content-Length` 時，以清單的 `sizeBytes` 顯示解碼後的進度。存入後讀回實際尺寸比對，並保留清單尺寸與存入時間供離線重開時驗證。

Windows Chrome 使用本機副本，模擬無 `Content-Length` 的 gzip 回應。分別驗證 OPFS `createWritable`、OPFS Worker `createSyncAccessHandle`、Cache Storage 與 IndexedDB Blob，依序模擬前面的寫法不可用，四組均能存入完整的 41,688,360 bytes。關頁後離線重新開頁，每組均能讀回檔案及縮放地圖。初次進頁、自動讀回及手動檢查都發出 0 次 `/tiles/` 請求。另驗證重新下載收到少 1 byte 時顯示「不完整」並保留原檔，已存 OPFS 檔被截短後，手動檢查會顯示「不完整」並停止繪圖。

Workbox 預快取 OPFS Worker 和 App 本體，PMTiles 為 0 筆。2026-11-25 在確認 `travel-map-ba5ce` 後，依核准只發布 Hosting。正式站首頁、程式及 Service Worker 與本機建置相同，這次核對未請求地圖檔。[第 1 項測試頁](https://travel-map-ba5ce.web.app/#test-1)

### iPhone 實機結果

裝置為 **iPhone 12 Pro**，實際 **iOS 27.0.1**。頁面從 UA 推得 **18.7**，與實際版本不同。以下時間皆為台北時間。

| 時間 | 測試 | 觀察 |
|---|---|---|
| 2026-11-25 10:40 | 主畫面 App 首次下載，通過 | `standalone=true`，`persist() true`。回應 `Content-Encoding: br`。OPFS `createWritable` 存入成功，檔案完整（41,688,360 / 41,688,360 bytes），縮放層級 0–14 正常。 |
| 2026-11-25 10:45 | 飛航模式冷啟動，通過 | 開頁讀取既有檔案顯示完整，存入時間與首次一致，未重新下載。拖曳、縮放及 Freilassing 底圖均正常。 |
| 2026-11-27 10:50 | 隔兩天重測，通過 | 距存入 2 天又 10 分。飛航模式冷啟動讀得完整檔案（41,688,360 / 41,688,360 bytes），存入時間仍為 `2026-11-25T02:40:58Z`，未重新下載，地圖可顯示並在 12.0–16.3 縮放。頁首 Safari UA 版本變為 27.2，實際 iOS 仍為 27.0.1。 |

首次誤在 Safari 分頁執行，顯示 `standalone=false`、`persist() false`，該次紀錄不計入結果。加入主畫面時「打開為網頁 App」未開啟。重新加入時開啟該選項，由主畫面圖示啟動並核對 `navigator.standalone=true` 後重測。[第 1 項操作手冊](../spike/README.md)

OPFS `createWritable` 已在這台 iPhone 通過整檔存取、飛航模式冷啟動及兩天保存驗證。

## 2. 主畫面 Google 登入

記錄 popup、redirect 與兩種 authDomain 的四種組合，再確認關閉重開後的登入狀態。

Windows Chrome 搭配 Authentication Emulator，popup、redirect 與兩種網域的四組介面流程均完成模擬 Google 登入，關閉分頁並在同一瀏覽器情境重開後，皆讀回同一 UID 與 Google provider。

2026-11-27 在 iPhone 12 Pro（iOS 27.0.1）主畫面 App 實測通過。以 `travel-map-ba5ce.web.app` 為 `authDomain`，用 redirect 完成 Google 登入，冷啟動後仍為同一測試身分（UID 末四碼 `Tqp1`）。擁有者同意本項在 iPhone 僅測這一組。第 11 項另驗證 `firebaseapp.com` 的 popup 可連結 Google，redirect 則收不到連結結果。[第 2 項操作手冊](../spike/README.md#第-2-項主畫面-google-登入)

## 3. Firestore 離線快取

在線讀取、飛航模式冷啟動、離線修改欄位、恢復網路，在 Windows Chrome 確認修改。

Windows Chrome 與 Firestore Emulator 以兩個獨立瀏覽器情境登入同一模擬 Google 帳號。第一個情境讀取伺服器備註後，切成離線、關閉分頁並重開，從 IndexedDB 讀到同一備註。以 `updateDoc` 更新備註欄位後，第一個情境顯示 `hasPendingWrites=true`，第二個情境仍顯示原值。回線後第一個情境顯示伺服器來源及 `hasPendingWrites=false`，第二個情境自動收到新值。沿用既有的本人讀寫權限，31 項 Emulator Rules 測試全數通過。[第 3 項操作手冊](../spike/README.md#第-3-項firestore-離線快取)

2026-11-27 在 iPhone 12 Pro（iOS 27.0.1）主畫面 App 實測通過。先連網讀取備註，再以飛航模式冷啟動，從本機快取讀到同一筆備註（`hasPendingWrites=false`）。離線修改後顯示 `hasPendingWrites=true`。恢復網路後伺服器確認寫入，第二台裝置在不到一分鐘內自動收到新值。

## 4. Planetiler 離線檔

Windows 使用 Temurin 21、Planetiler 0.10.2 及 Geofabrik 奧地利 PBF，依 §9.1 的 `12.90,47.70,13.20,47.88` 範圍產生 PMTiles。檔內索引有 270 個圖磚位址，縮放層級 0–14。完整 `npm run build` 成功，原檔與 `spike/dist/tiles/` 部署副本的 SHA-256 均為 `325c460add4a5c983d818e23395ffbf89e99660724453851b3cfb4050311e34c`。

於 Windows Chrome 157.0.8103.79 開啟建置後的 preview，選取本機檔。兩張地圖共用 Positron 的 55 個圖層、相機位置與縮放級別 14。下表為相同視窗大小內已繪製的交通與建築圖徵數，圖徵計數可能包含圖層與圖磚邊界的重複項目。

| 視角（經度、緯度） | 線上交通／建築 | 離線交通／建築 | 畫面觀察 |
|---|---:|---:|---|
| 薩爾斯堡市中心（13.0450, 47.8000） | 564／121 | 568／120 | 兩圖均可見河道、橋梁、Rudolfskai 街名及 B150 路牌，位置一致。 |
| Freilassing（12.9810, 47.8410） | 304／20 | 4／0 | 線上有市區路網與建築；奧地利檔在德國側留下大片空白，只見少數跨界圖徵。 |

在本機 preview 讀取部署副本後，將 Chrome 設為離線、重新載入測試頁、再次選取本機檔案，街名、河道、路牌和機場圖示仍可見。離線讀取並解碼雙倍解析度圖集成功（264 個圖示，1024 × 526）。Service Worker 實際快取 768 個 glyph 分段與 4 個圖示資源，PMTiles 項目為 0。iPhone 的檔案儲存、冷啟動與兩天保留另見第 1 項。

**奧地利單檔基準**　同一份樣式能在薩爾斯堡顯示兩個來源。指定 bbox 超出奧地利來源的實際覆蓋，Freilassing 的結果使單檔基準有條件通過。Planetiler 在處理部分邊界關聯時也回報缺少邊線。跨國補驗見下節。

### 跨國範圍補驗

擁有者要求同一個 PMTiles 涵蓋奧地利與巴伐利亞。2026-11-24 查詢 Geofabrik 的 HTTP HEAD，`bayern-latest.osm.pbf` 指向 `bayern-261123.osm.pbf`，大小為 858,975,397 bytes。奧地利檔沿用前次建置的快取。[Geofabrik 巴伐利亞下載頁](https://download.geofabrik.de/europe/germany/bayern.html)

查證本專案固定的 Planetiler 0.10.2，其 `addOsmSource` 會在註冊第二個 OSM 輸入時拋出例外。因此選用先合併兩份原始 PBF，再交給原本的 OpenMapTiles profile 與同一組 bounds。[Planetiler 0.10.2 原始碼](https://github.com/onthegomap/planetiler/blob/v0.10.2/planetiler-core/src/main/java/com/onthegomap/planetiler/Planetiler.java#L189-L195)

Windows 已有 Java 21，腳本直接以完整路徑啟動 Osmosis 0.49.2。工具來自 `openstreetmap/osmosis` 官方 Release 的 ZIP，大小為 14,184,219 bytes，本次下載的 SHA-256 為 `6950f1dfdbe4337ad193b0501309351426c403fab770061c9ddca9a28aefc26d`。兩個讀取程序各讀一份依 OSM 類型與 ID 排序的 PBF，`--merge` 依物件版本處理重疊資料，`--write-pbf` 產生單一合併檔。腳本用兩個輸入的 SHA-256 識別快取，讓不同 bounds 可重用同一份合併資料。[Osmosis 發行包](https://github.com/openstreetmap/osmosis/releases/tag/0.49.2) · [Osmosis 合併規則](https://wiki.openstreetmap.org/wiki/Osmosis/Detailed_Usage_0.48#--merge_(--m))

| 補驗項目 | 目前紀錄 |
|---|---|
| 額外安裝 | Osmosis 0.49.2，僅解壓至 `%LOCALAPPDATA%\travel-map\tools\osmosis-0.49.2` |
| 來源 | 奧地利快取 816,371,523 bytes。巴伐利亞下載 858,975,397 bytes，耗時 4 分 15 秒，MD5 與 Geofabrik 公布的 `78e7a07a576a3842f2d1c8ebba374ceb` 相符。兩份 PBF 的複寫時間皆為 `2026-11-23T21:21:17Z`。 |
| 合併耗時與 PBF 大小 | 4 分 10.37 秒，產生 1,666,207,832 bytes |
| 原範圍重建耗時與 PMTiles 大小變化 | Planetiler 耗時 1 分 44.67 秒。產物 `salzburg-bayern.pmtiles` 為 10,088,267 bytes，比奧地利單檔增加 1,520,375 bytes（17.7%）。檔內有 281 個圖磚位址，縮放層級 0–14。 |
| Freilassing 同視角比較 | 已補齊市區的路網與街名。合併檔繪製交通 304、建築 19，線上為 304、20，奧地利單檔為 4、0。 |
| 第 1 項約 40 MB 測試檔 | 沿用同一份合併 PBF，第一次擴大打包為 33,229,591 bytes。將範圍調整為 `12.26,47.53,13.27,47.99` 後，Planetiler 耗時 1 分 49.05 秒，產生 `salzburg-chiemgau.pmtiles`（41,688,360 bytes）。 |

同一視角下，Freilassing 的市中心、Münchener Straße、Ludwig-Zeller-Straße 和 B304 路牌在合併檔與線上圖都可見。薩爾斯堡市中心與基準檔的畫面計數相同（交通 568、建築 120）。Chrome 離線重載後可用合併檔再次出圖，雙倍解析度圖集也能解碼。

兩份跨國 PMTiles 已逐一解碼全部圖磚（原範圍 281 個，擴大範圍 2,130 個），均包含薩爾斯堡市中心與 Freilassing 的交通及建築。 `npm run build` 通過，本機 preview 對兩檔的整檔下載與 HTTP 206 Range 讀取均成功。下載副本與原檔的 SHA-256 一致，Service Worker 預快取清單未列入 PMTiles。

**正式架構建議**　跨國範圍採用複寫時間一致的 Geofabrik 摘要，以 Osmosis 依版本合併，再維持單一 PBF 輸入交給 Planetiler。可用 Freilassing 路網與街名作國界覆蓋的抽查案例。

### Firebase Hosting 部署

2026-11-25 先以 `firebase use --project travel-map-ba5ce` 確認專案，再執行 `firebase deploy --only hosting --project travel-map-ba5ce`。首頁回應 HTTP 200，正式站的 `sw.js` 與本機建置逐位元組相同。其 782 筆預快取項目中有 0 筆 PMTiles。[正式站](https://travel-map-ba5ce.web.app/) · [Service Worker](https://travel-map-ba5ce.web.app/sw.js)

| `/tiles/` 檔案 | 大小（bytes） |
|---|---:|
| `manifest.json` | 694 |
| `salzburg.pmtiles` | 8,567,892 |
| `salzburg-bayern.pmtiles` | 10,088,267 |
| `salzburg-chiemgau.pmtiles` | 41,688,360 |

線上清單與本機副本相同，三份 PMTiles 的 ETag 與 CLI 發布紀錄一致，檔頭 127 bytes 也與本機副本相同。正式 Hosting 對三檔的 `Range: bytes=0-126` 請求回應 HTTP 200，且沒有 `Content-Range`。遠端 PMTiles 逐段讀取因此未通過。Windows 本機選檔比對已通過。正式站整檔下載及 iPhone 儲存結果另見第 1 項。[地圖清單](https://travel-map-ba5ce.web.app/tiles/manifest.json)

正式站回應有 `Accept-Ranges: bytes`。以 `Accept-Encoding: gzip` 送出一次 HEAD，回應包含 `Content-Encoding: gzip`、`Vary: x-fh-requested-host, accept-encoding`。這次 HEAD 有 611 bytes 回應標頭及 0 bytes 內容。部署後先前的小範圍請求顯示，gzip 與 identity 兩種編碼都可能回應 HTTP 200。Hosting 或 CDN 的壓縮及轉碼可能影響 Range 行為，根因尚未確認。

新版 spike 的 PMTiles 協定僅接受已註冊的本機檔案。比對頁保留手動整檔下載連結，使用者下載完成後自行選檔。重新建置後，以 Windows Chrome 驗證開頁、選檔、切換比對視角及離線重載都發出 0 次 `/tiles/` 請求，Service Worker 也未預快取 PMTiles。2026-11-25 經擁有者核准將新版發布至 Firebase Hosting。正式站的程式與 `sw.js` 均與本機建置一致，Chrome 開頁確認顯示手動下載連結與本機選檔，共發出 0 次 `/tiles/` 請求。SPEC §13 的自建 PMTiles Hosting 備援需要有效的遠端逐段讀取，本次測得的 Hosting 回應無法直接支援此備援。[新版比對頁](https://travel-map-ba5ce.web.app/#test-4)

#### 2026-11-25 初次部署及 Range 調查流量估算

| 驗證內容 | 程式讀取或可重建的內容量 |
|---|---:|
| 首頁、清單、Service Worker 各兩次（以解碼後檔案大小估計） | 157,226 bytes |
| 5 次 curl Range 探測（每次到 2,048 bytes 時中止） | 10,240 bytes |
| 3 份檔頭比對（每份取 127 bytes 後取消） | 381 bytes |
| HEAD（含本次確認壓縮的請求） | 0 bytes 內容 |
| 可重建的小計 | 約 167,847 bytes（0.17 MB） |

上述估算含 ETag 及檔頭驗證。雜湊來自 CLI 本機發布紀錄和回應標頭。另有一次早期串流在判定 Range 回應異常後中止，其已接收但未讀取的位元組沒有量測。HTTP 標頭、壓縮和取消前的網路緩衝會影響實際用量。相對於每日 360 MB，這批可重建內容約占 0.05%。Firebase 的當日總用量及其他裝置用量待查。各次 Range 探測均中止，未完成任何 PMTiles 整檔下載。

## 5. Transitous 涵蓋範圍

手動查詢三組市區與兩組城際路線，各自記錄 CORS、分段及路徑。

2026-11-25 Windows Chrome 直接呼叫正式 `/api/v6/plan`，三筆均回傳 HTTP 200 與 `Access-Control-Allow-Origin: *`。薩爾斯堡中央車站至海爾布倫宮、薩爾斯堡至維也納各有三段且全段附 geometry。先前以薩爾斯堡要塞為終點時，該組在同一出發時段查無大眾運輸方案。保留此筆觀察，市區按鈕改用海爾布倫宮，兩者都是公開地標。

Windows 另用模擬回應跑完五個按鈕，確認開頁無查詢，按下才發送，MapLibre 畫出路徑並顯示分段。出發時間為下一個平日 10:00（`Europe/Vienna`）。正式回應使用 `legGeometry.points` 的編碼折線、`precision: 6` 與秒數 `duration`。路段距離以折線逐段加總估算，公尺為單位，缺少折線會在畫面註記。[MOTIS OpenAPI](https://github.com/motis-project/motis/blob/master/openapi.yaml) · [Transitous API](https://transitous.org/api/) · [資料來源](https://transitous.org/sources/)

2026-11-26 iPhone 12 Pro（iOS 27.0.1）主畫面 App 實測通過。慕尼黑、薩爾斯堡、維也納三組市區查詢依序有 5、3、7 段。兩組城際查詢取得 IC 115、RJX 的方案。五組全部 HTTP 200、CORS 可讀，各分段均含路徑，測試組合皆查得到。

對正式架構的影響是 Chrome 與 iPhone 主畫面 App 均可直接讀取 Transitous 回應。其他起訖點與時刻的涵蓋仍依 SPEC §7.5 處理。

## 6. Nominatim 定位

逐筆搜尋五個地標及三城各三個地址，記錄命中及門牌、街道、區域精度。

2026-11-25 Windows Chrome 手動查詢 Salzburger Dom，正式端點回傳 HTTP 200 與 `Access-Control-Allow-Origin: *`，一筆結果含門牌。用模擬回應驗證打字無請求、連續手動查詢的間距為 1,011 毫秒、重新開頁後相同查詢命中本機快取。比對快取鍵時忽略大小寫及多餘空白。[Nominatim 搜尋 API](https://nominatim.org/release-docs/latest/api/Search/) · [OSMF 使用政策](https://operations.osmfoundation.org/policies/nominatim/)

2026-11-26 iPhone 12 Pro（iOS 27.0.1）實測通過。地標名稱命中 4／5，Schloss Mirabell 和 Viktualienmarkt 為街道級，Festung Hohensalzburg 和 Stephansdom 為門牌級，Hallstatt Skywalk 查無。三城共九筆地址皆首筆正確且為門牌級。重開 App 後仍命中本機快取。地標名稱與定位精度的觀察留待 PR 3 處理。

精度依 `jsonv2` 與 `addressdetails=1` 的回傳欄位判定。有 `address.house_number` 標為「門牌」。有道路類地址欄位，或 `addresstype` 為道路類別，標為「街道」。其餘標為「區域」。這是結果所帶地址欄位的分級，實際定位誤差待比對。正式版跨裝置的節流取捨見「未解決的疑問」。

## 7. 照片處理

實機選取 HEIC，記錄輸入類型、JPEG 大小、EXIF 檢查與 Firestore 讀回結果。

Windows Chrome 使用含合成 EXIF 的 2,476,868 bytes JPEG，經 Canvas 重編碼後為 253,928 bytes、1280 × 960 px，未發現 EXIF APP1 區段。寫入 Firestore Emulator 為 Bytes，從伺服器讀回後逐位元組相同，重新載入頁面也能讀回並顯示。沿用每張照片 900,000 bytes 的既有 Rules，Chrome 使用的合成 JPEG 只驗證壓縮及儲存流程。[第 7 項操作手冊](../spike/README.md#第-7-項照片處理)

2026-11-27 iPhone 首次測試時，Safari 的 `canvas.toBlob('image/jpeg')` 輸出仍有 EXIF APP1，原本的 `hasExif` 檢查因此阻擋上傳。STATUS 記錄該 EXIF 僅含 `0x8769`，無 GPS、日期或廠牌。

修正後，測試頁分別診斷輸入檔的 EXIF（JPEG APP1 或 HEIC 容器的 Exif 項目）與 Canvas 編碼後、剝除前的 JPEG EXIF。紀錄只列 IFD0 tag ID，以及 GPS IFD（`0x8825`）、DateTime、Make、Model、DateTimeOriginal 和 DateTimeDigitized 是否存在。座標、日期和裝置欄位值均不讀出至紀錄。

每次 Canvas 編碼後，先從 JPEG 位元組移除所有 APP1（含 Exif 與 XMP）與 APP13。APP0、APP2（含 ICC 色彩描述）和影像資料逐位元組保留，包括多掃描間的資料。以 `hasExif` 驗證清理結果後，才以剝除後大小選擇壓縮品質、檢查 900,000 bytes 上限與上傳。Windows 五項新增單元測試涵蓋 EXIF／XMP／APP13 剝除、影像資料保留和 HEIC 輸入診斷。Chrome 用合成圖片模擬 Canvas 回傳 325,870 bytes 的含中繼資料 JPEG，剝除後為 772 bytes，保持品質 0.75，與原始編碼逐位元組一致且可以解碼。[JPEG 標記與掃描格式](https://www.w3.org/Graphics/JPEG/itu-t81.pdf)

2026-11-27 在 iPhone 12 Pro（iOS 27.0.1）主畫面 App 重測，兩條路徑皆通過：

| 來源 | 輸入 | JPEG 輸出及 Firestore 讀回 |
|---|---|---|
| 照片圖庫 | iOS 轉出 `image/jpeg`，2,308,507 bytes，含 GPS、日期、廠牌型號 | 960 × 1280 px，96,431 bytes，無 EXIF，讀回一致並顯示 |
| 檔案 | 原始 `.HEIC`，2,018,981 bytes，含 GPS | 94,532 bytes，無 EXIF，讀回一致 |

Windows 49 項測試通過。PR 6 需保留兩條輸入路徑的驗收，並在 Canvas 編碼後剝除中繼資料。

## 8. App Check

### 官方文件查證與選型

- **Web provider 與 Spark（2026-11-27 查閱）。** Firebase 提供 `ReCaptchaEnterpriseProvider` 和 `ReCaptchaV3Provider`。App Check 本身適用 Spark，reCAPTCHA 評估額度另依 Google Cloud 專案帳單狀態與使用量計算。iPhone 主畫面 App 是 Web App，使用這組 Web provider。[Firebase Web SDK](https://firebase.google.com/docs/reference/js/app-check) · [Firebase Spark 方案](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans)
- **reCAPTCHA Enterprise（2026-11-27 查閱）。** 未連結帳單帳戶仍可在 Google Cloud 啟用 `recaptchaenterprise.googleapis.com` 並建立評分式 Web 金鑰，使用公用 site key 在 Firebase 註冊。新金鑰適用 Essentials，依組織合計每曆月 10,000 次免費評估；超額的 `CreateAssessment` 回 HTTP 429 `RESOURCE_EXHAUSTED`，當月不再建立評估，不收費。若另行連結帳單帳戶，Premium 才會在超過免費額度後收費。[啟用 API](https://docs.cloud.google.com/recaptcha/docs/prepare-environment) · [建立 Web 金鑰](https://docs.cloud.google.com/recaptcha/docs/create-key-website) · [Firebase 註冊](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider) · [Google Cloud 計費](https://docs.cloud.google.com/recaptcha/docs/billing-information)
- **reCAPTCHA v3（2026-11-27 查閱）。** 同樣可在未連結帳單帳戶的專案啟用 reCAPTCHA Enterprise API 來管理評分式 Web 金鑰。Google Cloud 把評分式金鑰對應為 v3，提供相容的 legacy secret。Firebase v3 provider 用 legacy secret 註冊，Web SDK 使用 App Check 的 v3 交換端點，前端無需呼叫 `CreateAssessment`。同一組織每曆月 10,000 次免費額度也涵蓋 legacy 驗證。無帳單帳戶時超額不收費，Google 的 legacy `SiteVerify` 可能回 HTTP 200、`success: true`、固定分數 0.9 與超額錯誤訊息。這是 Google 驗證端點的行為，Firebase 的 token 交換結果未實測。[v3 金鑰對照](https://docs.cloud.google.com/recaptcha/docs/reconcile-legacy-terminology) · [啟用 API](https://docs.cloud.google.com/recaptcha/docs/prepare-environment) · [Firebase v3 設定](https://firebase.google.com/docs/app-check/web/recaptcha-provider) · [v3 token 交換](https://firebase.google.com/docs/reference/appcheck/rest/v1/projects.apps/exchangeRecaptchaV3Token) · [Google 超額行為](https://docs.cloud.google.com/recaptcha/quotas#endpoint_behavior_when_exceeding_the_monthly_free_quota)
- **每月用量估算（2026-11-27 查閱）。** Enterprise 預設 App Check token TTL 為 1 小時，SDK 約半個 TTL 刷新一次，每次新取或更新 token 估一筆評估。假設每人一台 iPhone、30 天、每天兩次相隔超過 1 小時且各少於 30 分鐘的使用，1–3 人約 60–180 次／月。若 App 在前景連續運作，31 天按每小時約兩次估算，約 1,488–4,464 次／月，另加各裝置首次取用。這些估算不含 Windows 等其他瀏覽器、失敗重試及同一組織其他專案的使用量。v3 預設 TTL 為 1 天，以相同連續運作情境估算約 62–186 次更新／月，另加首次取用。[Enterprise TTL 與評估](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider) · [v3 TTL](https://firebase.google.com/docs/app-check/web/recaptcha-provider) · [組織合計額度](https://docs.cloud.google.com/recaptcha/docs/billing-information)
- **採用 reCAPTCHA Enterprise（2026-11-27 查閱）。** Firebase 建議新整合採 Enterprise，註冊只使用公開 site key。典型使用量估計低於免費額度，且未連結帳單時，超額會停止發出新評估。若強制驗證已啟用，連線端在有效 token 到期後可能無法通過 Firestore 驗證。[Firebase 選型建議](https://firebase.google.com/docs/app-check/web/recaptcha-provider) · [Google Cloud 超額行為](https://docs.cloud.google.com/recaptcha/quotas) · [Firebase 強制驗證](https://firebase.google.com/docs/app-check/enable-enforcement)

### 程式與強制驗證

正式 Web App 在 Auth 初始化前啟用 App Check 與自動刷新，本機 Emulator 模式略過 App Check。最初在 Windows 驗證建置、13 項既有單元測試及 Chrome 的載入流程。正式採 reCAPTCHA Enterprise 評分式 Web 金鑰，允許 `travel-map-ba5ce.web.app`、`travel-map-ba5ce.firebaseapp.com` 兩個網域。在 Firebase 為 `travel-map-web` 註冊，token TTL 為 1 小時。[擁有者操作步驟](../spike/README.md#第-8-項app-check)

2026-11-27 強制驗證的四步結果如下，時間為台北時間。

1. **強制前指標。** 最近 7 天的請求均發生於 11/27。已驗證 42／68（62%），逾期用戶端 26（38%，推定來自金鑰部署前的版本與舊分頁），來源未知 0、無效 0。確認可開啟強制驗證。
2. **REST 對照。** 經擁有者同意，以匿名測試身分（UID 末四碼 `ALP2`）發送不帶 App Check token 的請求，讀取自己的 `spikeUsers/{uid}`。16:11 回 HTTP 404（通過 Rules，文件不存在）。16:37 開啟強制驗證時仍回 404，16:45 改回 HTTP 403 `PERMISSION_DENIED`。身分、Rules 與文件皆相同，據此判定是 App Check 拒絕。另讀取他人文件，確認 Rules 拒絕也會回相同的 403 訊息。
3. **強制後正式站。** iPhone 主畫面 App 的第 3 項備註讀寫、第 7 項照片上傳與讀回、第 11 項成員資格檢查均成功。
4. **token 過期後恢復同步。** 18:05 離線修改備註，顯示 `hasPendingWrites=true`，關閉 App 後恢復網路。超過 70 分鐘後（19:15 後、19:48 前）連網重開，頁面轉為伺服器來源且 `hasPendingWrites=false`，讀到離線時修改的備註。再次冷啟動後仍從伺服器讀到新值。App 開在前景且長時間斷網的情境留待 PR 5 驗收。

第 8 項通過。Spark 方案在未綁卡下已啟用強制驗證，iPhone 12 Pro（iOS 27.0.1）主畫面 App 的請求通過驗證。

## 9. Google Maps 短網址

在 iPhone 分享五個公開地標短網址，含德國與奧地利，記錄 Worker 結果與座標精度。

2026-11-25 Windows 的六項單元測試通過，覆蓋兩種短網址格式、地點與地圖中心座標、Origin、一般與 consent 轉址、拒絕非允許網域及轉址上限。Chrome 用模擬 Google 回應經實際 Worker handler 解析短網址，也驗證完整網址於本機解析，及地圖中心座標的精度提示。Worker 接受固定允許的 Hosting 與開發來源，逐跳核對 HTTPS 與 Google Maps 網域。

2026-11-25 的 Wrangler Tail 顯示，慕尼黑奧林匹克公園與維也納博物館的 `maps.app.goo.gl` 短網址都回傳 HTTP 302，提供完整 Maps 網址。Cloudflare 出口接著請求 `www.google.com/maps` 或 `www.google.at/maps` 時，Google 再回傳 HTTP 302，把請求導向 `www.google.com/sorry/index` 封鎖頁。Worker 拒絕該目標並回 HTTP 502。Windows 直接請求同兩筆完整 Maps 網址時都回 HTTP 200。

2026-11-26 修正 Worker。轉址的 `Location` 或 Google consent 的 `continue` 通過 `fullMapsUrl` 檢查時，直接回傳完整網址。短網址起點、Origin 白名單、逐跳驗證及五跳上限沿用。八項單元測試全數通過，包含第一跳即到完整網址時只請求一次上游，以及 `/sorry/` 目標仍回 HTTP 502。

修正部署後，以 Windows Chrome 在正式 Hosting 的第 9 項頁面重測下列兩筆。兩筆 Worker 都回 HTTP 200，前端均採用 `!3d…!4d…` 顯示地點座標。另用僅含 `@lat,lng` 的完整網址驗證較低精度提示。

| 公開地標 | 前端顯示名稱 | 緯度、經度 |
|---|---|---|
| 慕尼黑奧林匹克公園 | Olympiapark München | 48.1754268、11.5519879 |
| 維也納博物館 | Wien Museum | 48.199437、16.37296 |

Google Maps 的 `/place/` 段落可能同時含名稱與完整地址，例如「名稱, 地址, 城市 郵遞區號 國家」。留待 PR 3 決定是否只取第一段。使用者可在正式版的位置確認步驟修改名稱。

此 App 會長期多次使用，`maps.app.goo.gl` 未來也可能封鎖 Cloudflare。擁有者已接受這項風險，正式版依下列原則設計。

1. 展開短網址失敗時，明確顯示失敗。
2. 提供 Safari 備用流程。擁有者已在 iPhone 確認，從 Google Maps App 分享並選「以 Safari 開啟」，再用網頁版分享，可取得含 `!3d…!4d…` 的完整網址。
3. 保持解析服務可替換，例如後續改用其他免費主機，或使用 iPhone 捷徑的「展開 URL」。

### iPhone 首次測試與決策 J

2026-11-26 在 iPhone 12 Pro（iOS 27.0.1），Google Maps App 分享的五筆短網址都能經 Worker 展開。五筆都得到 `maps.google.com/?q=<名稱 地址>&ftid=…`，沒有 `!3d!4d` 或 `@lat,lng`。例如海爾布倫宮的 `q` 是「海爾布倫宮 Fürstenweg 37, 5020 Salzburg, 奧地利」。原版測試頁無法從這五筆短網址取得座標。另貼入含 `!3d!4d` 的完整網址則能直接解析。

SPEC v1.6 §7.4 決策 J 規定，前端先取完整網址或 `q` 直接提供的座標，其次用 `q` 的地址定位，失敗再搜尋 `q` 全文。Google 已封鎖 Cloudflare 接著讀取地圖頁，Worker 繼續回傳首次取得的完整 Maps 網址。Nominatim 查詢未取得有效結果時，頁面提示 Safari 繞路。

### 地址切分與 Windows 補驗

先辨認街道和門牌號。名稱與地址以逗號分隔時，保留街道門牌所在段的完整街名。兩者共用同一段時，從第一段尾端辨認門牌號和德語街道字尾（例如 `weg`、`gasse`、`straße`、`platz`）。街道字尾獨立成字時，併入前一個詞。保留後續的郵遞區號、城市和原語言國名，並以原語言預填地標名稱。這個做法針對奧地利與德國測試範圍，利用街道和門牌的結構辨認切點。無法辨識邊界時直接搜尋全文。多詞街名或非常規地址仍可能切得不完整，實機以回傳精度與座標差異判斷。

第 6、9 項沿用相同的 Nominatim 快取鍵，在同一網域的分頁間用 Web Locks 與 `localStorage` 時鐘限制請求。Windows Chrome 模擬回應覆蓋五種處理路徑、三種地址精度、每筆最多兩次請求、跨頁共用快取、比對距離及重開／清除紀錄。相鄰請求間隔最短 1,011 毫秒。另用上述海爾布倫宮的實際地址查詢一次，Nominatim 回傳門牌級座標 `47.7625859, 13.0600198`。13 項單元測試全數通過。

### iPhone v1.6 重測

2026-11-26 擁有者於 iPhone 12 Pro（iOS 27.0.1）主畫面 App 依 SPEC v1.6 方案 A 重測，結果**有條件通過（擁有者已接受）**。五筆 Google Maps iOS App 分享的短網址均經 Worker 展開。新天鵝堡、慕尼黑聖母教堂、海爾布倫宮、美泉宮四筆以地址取得門牌級座標，三筆與 Safari 繞路取得的 Google 座標比對相差 99、51、127 公尺。STATUS 記錄了距離數值，未記載各距離對應的地標。

Hallstatt 的分享內容只有「奧地利哈爾施塔特」，缺地址。全文搜尋查無，畫面顯示找不到並提示 Safari 繞路。完整網址直接解析通過，重開 App 後紀錄仍保留。定位偏差與缺地址的情形留待 PR 3 改善。

## 10. Photon 打字建議

輸入五個地標的部分名稱，記錄建議品質與瀏覽器 CORS。

2026-11-25 Windows Chrome 以 `Stephansd` 對正式端點查詢，HTTP 200、`Access-Control-Allow-Origin: *`，回傳五筆建議。模擬回應驗證至少三字元、停頓 300 毫秒、取消舊請求後才送出新請求，以及同字串與相同地圖視角命中本機快取。移動地圖後，下一次查詢會帶新的中心與縮放參數，讓服務調整結果排序。[Photon API](https://github.com/komoot/photon/blob/master/docs/api-v1.md)

### Windows 建議品質測試（2026-11-26）

Windows Chrome 158.0.8127.38 以正式站網域為瀏覽器來源，直接向 Photon 依序送出五筆查詢。比照測試頁，經緯度保留小數點後四位，參數為 `q`、`lon`、`lat`、`zoom=12` 與 `limit=5`。各查一次，最短請求間隔為 2.074 秒。五筆回應均為 HTTP 200，且有 `Access-Control-Allow-Origin: *`，瀏覽器均可讀取建議。

| 查詢 | 地圖中心（緯度、經度） | HTTP | 目標地標與排名 | 建議數 |
|---|---|---|---|---|
| `Mirab` | 薩爾斯堡 47.8095、13.0550 | 200 | 命中。Schloss Mirabell 第 1，Mirabellgarten 第 2，兩筆皆以英文名稱回傳 | 5 |
| `Hohensal` | 薩爾斯堡 47.8095、13.0550 | 200 | 命中。Festung Hohensalzburg 第 1，以英文名稱回傳 | 5 |
| `Stephans` | 維也納 48.2082、16.3738 | 200 | 命中。Stephansdom 第 5，以英文名稱回傳 | 5 |
| `Schönbr` | 維也納 48.2082、16.3738 | 200 | Schloss Schönbrunn 未出現。首筆是 Schönbrunn 車站 | 5 |
| `Viktual` | 慕尼黑 48.1372、11.5755 | 200 | 命中。Viktualienmarkt 市場第 2，第 1 為同名步行街 | 2 |

以下依 Photon 原始排名列出名稱和類型。括號內為 OSM 標籤，保留同名項目。

| 查詢 | 第 1 筆 | 第 2 筆 | 第 3 筆 | 第 4 筆 | 第 5 筆 |
|---|---|---|---|---|---|
| `Mirab` | Mirabell Palace · `house`（`tourism=attraction`） | Mirabell Garden · `other`（`leisure=park`） | Mirabellplatz · `locality`（`place=square`） | Mirabellplatz · `street`（`highway=tertiary`） | Mirabellplatz · `street`（`highway=pedestrian`） |
| `Hohensal` | Hohensalzburg Fortress · `locality`（`landuse=residential`） | Hohensall · `district`（`place=hamlet`） | Hohensalzastraße · `street`（`highway=residential`） | Hohensall · `street`（`highway=track`） | Hohensall · `house`（`highway=bus_stop`） |
| `Stephans` | Stephansplatz · `house`（`railway=station`） | Stephansplatz · `house`（`railway=station`） | Stephansplatz · `locality`（`place=square`） | Stephansplatz · `street`（`highway=pedestrian`） | Saint Stephen's Cathedral · `house`（`amenity=place_of_worship`） |
| `Schönbr` | Schönbrunn · `house`（`railway=station`） | Schönbrunner Schlosstheater · `house`（`amenity=theatre`） | Schönbrunner Schloßbrücke · `house`（`man_made=bridge`） | Schönbrunner Schloßbrücke · `street`（`highway=secondary`） | Schönbrunner Schloßbrücke · `street`（`highway=secondary`） |
| `Viktual` | Viktualienmarkt · `street`（`highway=pedestrian`） | Viktualienmarkt · `house`（`amenity=marketplace`） | — | — | — |

Windows 測得 4／5 筆前五名含目標地標。部分名稱可能優先命中附近車站、廣場或同名街道。2026-11-26 在 iPhone 12 Pro（iOS 27.0.1）主畫面 App 確認可顯示建議並點選定位，第 10 項通過。排序與建議品質留待 PR 3 處理。

## 11. 邀請碼加入

先跑 Emulator 測試，再以主畫面 App 加入、冷啟動、隔兩天重測，最後驗證升級後的 UID 與成員資格。

第 11 項包含擁有者 Google 登入及建立虛構行程、7 天邀請、Safari 安裝引導及複製、主畫面剪貼簿確認及匿名加入、popup 和 redirect 連結。複製邀請碼時包含行程 ID，讓旅伴可定位行程文件。升級時保留原本的 `memberAuth` 加入方式，另用 Google provider、相同 UID 與 Firestore 讀回確認連結結果。

本機 Chrome 已以兩種 `navigator.standalone` 狀態驗證介面。Safari 邀請入口可複製代碼，畫面沒有加入按鈕。主畫面入口能從剪貼簿取得同站連結，填名稱並勾選確認後才可送出，換成外站連結會停用送出。

Firestore Emulator 1.22.0 已依核准從 Firebase 官方來源下載。檔案為 136,707,194 bytes，SHA-256 與 CLI 發行資訊相符。最終 `npm run test:emulator` 在本機執行 **31 項，全部通過**，涵蓋 Google 建立、有效邀請、過期／不存在／撤銷邀請、欄位竄改、並行加入時的三人上限及邀請讀寫權限。

第 3、7 項共用的 `spikeUsers/{uid}` 與照片資料維持本人可讀。新增、修改或刪除須由該 UID 以 Google 登入。測試驗證匿名本人仍可讀取，寫入筆記和照片皆被拒絕。Google 本人可寫入照片 ID `0` 至 `4`，ID `5`、`04` 與其他字串被拒。照片資料大小 900,000 bytes 可寫入，900,001 bytes 被拒。

測試通過後，以 `firebase use` 確認 `travel-map-ba5ce`，依擁有者核准發布 Hosting 與 Firestore Rules。Firebase CLI 回報 Rules 編譯及發布成功。正式站首頁、邀請路徑、前端程式與 Service Worker 均核對成功，驗證未下載地圖檔。[第 11 項正式測試頁](https://travel-map-ba5ce.web.app/#test-11)

另以 Windows Chrome 和 Auth／Firestore Emulator 測試實際頁面。擁有者能用模擬 Google 帳號建立行程及邀請。兩個獨立模擬主畫面情境均能匿名加入，關頁重開後 UID 與成員身分仍在，分別使用 popup 和 redirect 連結模擬 Google 帳號後也保持相同 UID，且 Firestore 確認仍為成員。

### iPhone 實機首次結果

裝置為 iPhone 12 Pro，實際 iOS 27.0.1。主畫面 App 的 `navigator.standalone` 與 `display-mode: standalone` 皆為 `true`。

| 步驟 | 結果 |
|---|---|
| 擁有者在 Windows Chrome 以 Google 登入 | 成功建立虛構行程及邀請。成員資格、約 7 天期限及邀請連結均正常顯示。 |
| iPhone Safari 開啟邀請連結 | `standalone=false`，只顯示安裝指引與「複製邀請碼」，畫面沒有加入按鈕。「已複製」提示正常。 |
| 主畫面 App 首次加入 | 第一次讀取剪貼簿顯示「剪貼簿未包含本站邀請連結或邀請碼」，擁有者確認是剪貼簿未複製到邀請碼的操作失誤。重新複製後讀取成功，匿名登入並加入，Firestore 確認成員資格。首次成功於 `2026-11-25T05:46:23Z`。 |
| 同日冷啟動 | 於 `2026-11-25T05:51:15Z` 從 App 切換器關閉後重開。開頁和手動檢查皆讀回同一 UID（末四碼 Z1z2），Firestore 確認成員資格。 |
| 隔兩天重測 | 2026-11-27 13:51（台北）重開後，匿名身分仍在（UID 末四碼 `Z1z2`），成員資格保留。 |

### Google 連結重測

- 2026-11-27 13:55（台北），以 `firebaseapp.com` 的 popup 連結 Google，UID 末四碼仍為 `Z1z2`，Firestore 確認仍為成員。
- 另一匿名身分（UID 末四碼 `Tqp1`）已加入成為第 3 位成員。用同網域做 redirect 連結時，未出現 Google 登入頁，回 App 後顯示「未收到 Google redirect 連結結果」，身分仍為匿名。第 2 項隨後以 `web.app`＋redirect 登入成功。STATUS 記錄跨網域隔離是較可能的原因，目前未確定根因。
- 同一匿名身分改以 popup 連結時，Google 自動沿用裝置上已綁定的測試身分，回 `auth/credential-already-in-use`。加入 `prompt: 'select_account'` 後，2026-11-27 以另一個 Google 測試身分成功連結，UID 末四碼為 `Tqp1`。

第 11 項通過。匿名加入、兩天後身份保留，以及以 popup 連結 Google 後維持成員資格均已驗證。正式版的登入設定見「authDomain 結論」。

## 最低 iOS 版本建議

第 1 項已在 iPhone 12 Pro、實際 iOS 27.0.1 完成首次測試，尚未確定最低支援版本。新版頁首分別顯示 UA 推得的 OS 版本和 Safari `Version/`，兩者僅作為診斷資訊。驗收表的 iOS 版本以使用者從「設定 → 一般 → 關於本機」填寫的實際版本為準。

以使用者提供的 UA 片段測試，`iPhone OS 18_7` 顯示 18.7，`Version/27.0.1` 顯示 27.0.1，手填值獨立保留在複製結果。沒有 `Version/` 時顯示「未提供」，實際版本空白時會在複製文字留下填寫處。

## 檔案大小紀錄

| 項目 | 實測大小（bytes） |
|---|---:|
| salzburg.pmtiles | 8,567,892 |
| salzburg-bayern.pmtiles | 10,088,267 |
| salzburg-chiemgau.pmtiles（第 1 項實機測試） | 41,688,360 |
| glyphs（768 個 PBF） | 104,594,877 |
| sprites（一般與雙倍解析度，各一份 PNG 與 JSON） | 223,885 |
| spike 本體（HTML、JS、CSS、manifest、App 圖示、Service Worker 等 9 個檔案） | 1,583,312 |

以上為部署目錄檔案長度。字型授權文件另計 12,900 bytes，區域清單另計。手機首次安裝所需的網路傳輸量須依 Hosting 的實際回應壓縮計算。

## 開發用連接埠

Vite 開發與 preview 固定為 `http://localhost:5173`，啟用 `strictPort`。

## authDomain 結論

正式版採 `travel-map-ba5ce.web.app` 作為 `authDomain`，登入以 redirect 為主。主畫面 App 與邀請連結皆使用 `web.app`。第 2 項在 `web.app` 使用 redirect 登入並保留冷啟動狀態，第 11 項在 `firebaseapp.com` 使用 redirect 則收不到連結結果。PR 2 依規格在 `web.app` 驗收 redirect 登入、popup 登入與匿名身分透過 redirect 連結 Google。[SPEC v1.7 §6.3](SPEC.md#63-登入設定決策-lpr-0-第-211-項實測) · [決策 L](SPEC.md#12-決策紀錄)

## 未解決的疑問

- 第 11 項 Google 選帳號流程應帶 `prompt: 'select_account'`，留待 PR 2 實作。
- 第 11 項剪貼簿提示：首次讀取失敗時，擁有者一開始以為按鈕沒反應，錯誤訊息可能不夠顯眼。留待 PR 2 檢討。
- PR 3 前討論正式版的 Nominatim 節流。SPEC §7.4 同時要求「所有使用者合計每秒最多 1 次」與「前端節流」。OSMF 將公共服務的每秒 1 次上限算在整個應用程式，並要求使用可識別的 Referer 或 User-Agent，禁止把公共端點用於打字建議。PR 0 第 6 項依擁有者確認，由一人在單一裝置手動測試，維持瀏覽器直連、本機節流與快取。[OSMF Nominatim 官方使用政策](https://operations.osmfoundation.org/policies/nominatim/)
  - 瀏覽器直連保留現有流程，沒有額外服務，快取留在裝置上。各裝置的節流彼此獨立，正式版有並行使用時無法強制合計上限。
  - 經由共用的 Worker 與單一協調佇列節流，可統一限制出站速率及共用快取。需調整正式查詢的直連流程，維護部署、佇列與快取，並處理等待時間、入口濫用及查詢資料經中介傳送的影響。
  - 改由其他地理編碼服務或自架 Nominatim，可按替代端點的政策與容量設計節流。需另外評估授權、費用或運維，也要重驗涵蓋率與結果格式。
- SPEC §6.2：匿名身分連結 Google 後，`memberAuth` 目前仍為 `'code'`。規格未定義升級後是否更新加入方式，留待 PR 2 決定。
- PR 3 處理短網址的無地址名稱搜尋與多字街名切分、Photon 建議排序、Nominatim 結果語言與範圍及去重，以及完整 Google Maps 網址的名稱擷取。
- SPEC §9.1 的多來源打包與 §13 的 OpenFreeMap 中斷備援仍待確認。須決定正式打包的合併工具與 `-Source` 參數。本次 Hosting Range 實測回 HTTP 200 且無 `Content-Range`，無法直接提供線上逐段讀取。已觀察到 gzip 壓縮，identity 請求也出現相同結果，根因仍待釐清。比對頁已發布整檔下載後選取本機檔案的版本。這兩項與 PR 5 的打包及離線底圖交付相關，STATUS 尚未指定處理 PR。
- 第 8 項 App 保持前景且長時間斷網後的同步，留待 PR 5 離線驗收。
- SPEC §7.6 的「≤ 900 KB」需在 PR 6 前明訂為 **900,000 bytes**，壓縮程式及 Rules 使用同一門檻。PR 6 需驗收照片圖庫轉出的 JPEG 與從檔案選取的 HEIC，並在編碼後剝除 EXIF。

## PR 0 結案

2026-11-28 00:46:37（台北），Firebase CLI 已將 `travel-map-ba5ce` 的 Firestore Rules 改回全部拒絕。部署前以 Emulator 驗證未登入、匿名及 Google 三種身分在頂層與子集合的讀取、列出、新增、更新和刪除皆遭拒絕。CLI 確認規則編譯成功、發布至 `cloud.firestore` 並完成部署。部署用的暫存資料夾已移除。

刪除前用 Firestore REST API 逐層唯讀盤點 `travel-map-ba5ce` 的 `(default)` 資料庫，涵蓋父文件已不存在的子集合。盤點共 4 個集合、4 份文件，均為 PR 0 的虛構測試資料與測試照片。

| 集合路徑 | 文件數 |
|---|---:|
| `spikeUsers` | 1 |
| `spikeUsers/*/photos` | 1 |
| `trips` | 1 |
| `trips/*/invites` | 1 |

經擁有者核准，重跑盤點確認清單一致後，於 2026-11-28 09:53:57（台北）以 Firebase CLI 刪除 `(default)` 的所有集合與文件。09:56:04 以同一方法複查，確認 **0 個集合、0 份文件**。
