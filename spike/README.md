# PR 0 技術驗證操作手冊

第 4 項已通過，第 1、11 項已完成首次 iPhone 測試。第 2、3、5、6、7、9、10 項已完成 Windows 驗證並部署。iPhone 測試依序進行。

1. 先測第 5、6、9、10 項。
2. 2026-11-27 10:40（台北時間）之後重測第 1 項。第 11 項於同日 13:46 之後重測（精確滿兩天為 13:46:23）。
3. 第 11 項匿名重測完成後，做第 11 項的 Google 連結，再測第 2、3、7 項。PR 0 收尾時執行第 8 項。

第 11 項重測前請保留原主畫面 App 的匿名身分與儲存資料。

每項在測試頁填寫觀察，從「設定 → 一般 → 關於本機」手動填寫實際 iOS 版本，再按「複製結果」貼回。頁首的 UA OS 版本及 Safari Version 僅供參考。[驗收標準](../docs/SPEC.md#100-pr-0技術驗證開工前必做)

## 第 1 項　iPhone 離線底圖

### 首次下載

1. 用 iPhone Safari 開啟正式網站。按「分享」→「加入主畫面」。**若看到「打開為網頁 App」，務必先開啟這個開關再按「加入」。** 回到主畫面，點「地圖驗證」圖示啟動。[正式網站](https://travel-map-ba5ce.web.app/)
2. **下載前先確認頁首「主畫面模式」顯示 `navigator.standalone=true`。** 若為 `false`，先回 Safari 重做「加入主畫面」，確認開關已開啟，再從主畫面圖示啟動。確認後點「iPhone 離線底圖」，等畫面顯示「離線頁面已快取」及「開頁讀取既有檔案」。首次應顯示沒有已存檔案。若已有完整檔案，可點「檢查已存檔案」後接著測冷啟動。
3. 連上 Wi-Fi，按一次「首次下載（約 42 MB）」。確認頁面顯示下載 bytes 和總大小，並在完成後顯示「完整」、實際和清單大小各 **41,688,360 bytes**、採用的儲存方式與存入時間。若出現「不完整」或失敗，按「複製結果」回報。下載與儲存成功後，底圖應顯示薩爾斯堡街道及地名。
4. 點「Freilassing（德國側）」確認德國側街網，再用兩指縮放或地圖的加減按鈕。填寫觀察後按「複製結果」，把首次結果貼回。

### 飛航模式冷啟動與兩天後重測

1. 開啟飛航模式並確認 Wi-Fi 已關閉。從 App 切換器向上滑掉「地圖驗證」，再從主畫面圖示重新開啟。確認頁首為 `navigator.standalone=true`。若打開首頁，點「iPhone 離線底圖」。預期顯示「開頁讀取既有檔案：完整」，儲存方式及存入時間與首次一致。
2. 點「檢查已存檔案」，預期顯示相同大小及時間。再次拖曳、縮放並切換至 Freilassing，確認街道、文字和路牌仍可見。記下結果，再按「複製結果」貼回。
3. 首次成功後隔兩天，從主畫面重做同一套飛航模式冷啟動。保留原 App 和該網站的資料。重測時使用「檢查已存檔案」，保留原存入時間供比對，並複製結果。若檔案遺失或不完整，先回報畫面。線上按「重新下載」會再次整檔傳輸約 42 MB。

## 第 2 項　主畫面 Google 登入

等第 11 項的 iPhone 匿名重測與 Google 帳號連結都完成後，再測本項。先在 Google Cloud 主控台的 OAuth 用戶端加入授權重新導向 URI `https://travel-map-ba5ce.web.app/__/auth/handler`，並在 Firebase Authentication 確認 `travel-map-ba5ce.web.app` 是授權網域。從 `web.app` 安裝並開啟主畫面 App，才能在選用同一個 `authDomain` 時測到同站流程。[Firebase redirect 文件](https://firebase.google.com/docs/auth/web/redirect-best-practices)

1. 從主畫面開啟 App，確認頁首 `navigator.standalone=true`。進入「主畫面 Google 登入」，以第 2 項的測試帳號驗證流程。若原先已登入 Google，先點「登出 Google」。
2. 選 `travel-map-ba5ce.firebaseapp.com`。等頁面重新載入後，核對頁首的 `authDomain`，再點「Google 登入（popup）」。預期在 App 看到 Google 登入成功與 UID 末四碼。若回到 Safari 分頁或失敗，記下實際行為與錯誤，並複製結果。
3. 從 App 切換器關閉 App，再由主畫面圖示開啟。回到本項點「比對上次登入身分」。預期顯示同一 Google 帳號及相同 UID 末四碼。記下實際 iOS 版本，複製冷啟動結果。
4. 先登出，依相同步驟測同一網域的 redirect，再把網域切換為 `travel-map-ba5ce.web.app` 測 popup 和 redirect。四組各自複製登入與冷啟動結果。測完選定要供第 3、7 項使用的一組登入方式及網域，再用相同 Google 測試帳號保持登入。

## 第 3 項　Firestore 離線快取

1. 第 11 項重測與 Google 連結完成後，在 iPhone 主畫面 App 和 Windows Chrome 用同一個 Google 測試帳號登入，進入「Firestore 離線快取」。核對兩邊的 UID 末四碼。若尚無資料，在 iPhone 點「建立測試備註」。等兩邊顯示同一備註及「伺服器，hasPendingWrites=false」。
2. iPhone 開啟飛航模式並關閉 Wi-Fi。從 App 切換器關掉 App，再由主畫面圖示開啟。回到「Firestore 離線快取」，預期顯示同一備註及「本機快取，hasPendingWrites=false」。
3. 在 iPhone 輸入不同的虛構備註，點「更新備註欄位」。預期 iPhone 立即顯示新備註及 `hasPendingWrites=true`，Windows Chrome 仍顯示原備註。填實際 iOS 版本並複製離線結果。
4. 關閉飛航模式並恢復網路，維持兩邊都在本頁。預期 iPhone 變成「伺服器，hasPendingWrites=false」，Windows Chrome 自動顯示相同的新備註。複製 iPhone 的回線結果。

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

## 第 5 項　Transitous 路線

1. 連上網路，從主畫面 App 點「Transitous 路線」。確認出發時間為下一個平日 10:00（測試城市當地時間）。開頁時預期只有底圖，尚未查詢路線。
2. 逐一按下三組市區與兩組城際按鈕。每一組等結果出現後，再按下一組。預期地圖畫出路徑，清單顯示各段交通方式、路線、方向、起訖站、時間與距離。
3. 把查無路線、只有部分路段有線條、或瀏覽器無法讀取回應的組別寫進觀察，再按「複製結果」。

## 第 6 項　Nominatim 定位

1. 由擁有者在單一裝置開啟「Nominatim 定位」。輸入五個公開地標名稱，再輸入慕尼黑、薩爾斯堡、維也納各三個公開地標或公共設施地址。逐筆按「搜尋」，等結果出來再查下一筆。輸入時預期不會出現自動建議。
2. 逐筆記下是否命中，以及頁面顯示「門牌」、「街道」或「區域」中的哪一級。
3. 重查任一筆，預期顯示「本機快取」。重新開頁再查同一筆，確認仍命中快取，然後按「複製結果」。

## 第 7 項　照片處理

1. 第 11 項重測與 Google 連結完成後，連上網路，在 iPhone 主畫面 App 以 Google 測試帳號登入並進入「照片處理」。
2. 選取一張測試用 HEIC，確認頁面記下實際收到的 MIME 類型與 bytes。若「照片圖庫」交出 JPEG，記下這次結果，改從「檔案」選取保有原格式的 `.HEIC`。實際收到 HEIC 才能驗證這條解碼路徑。
3. 點「壓縮、上傳並讀回」。預期 JPEG 長邊最多 1280 px，目標 300,000 bytes、上限 900,000 bytes，並顯示「無 EXIF」和「Bytes 與上傳一致」。確認畫面真的顯示照片。再按「從伺服器讀取測試照片」，確認同一張照片可重新讀取。每個測試帳號固定使用一個欄位，再次上傳會覆蓋上一張。
4. 填寫實際 iOS 版本，複製結果。若選檔、解碼、壓縮、上傳或顯示失敗，連同錯誤訊息貼回。

使用系統影像解碼及 Canvas 重新編碼。WebKit 自 Safari 17 支援 HEIC，主畫面 App 的選檔結果待實機確認。[WebKit Safari 17 說明](https://webkit.org/blog/14445/webkit-features-in-safari-17-0/#heic)

## 第 8 項　App Check

建議在 PR 0 收尾時執行主控台設定。先完成第 11 項的兩天匿名重測（2026-11-27 13:46:23 台北時間之後）及 Google 連結，再完成第 3、7 項的首次 iPhone 驗證。保留現有主畫面 App、網站資料與登入身分，供設定前後比較。

1. 在 Google Cloud 選擇 `travel-map-ba5ce`，確認專案未連結帳單帳戶。啟用 **reCAPTCHA Enterprise API**，到 **Fraud Defense → Keys → Create key**，將類型選為 Web，建立評分式金鑰。保留網域驗證，填入正式使用的 `travel-map-ba5ce.web.app` 與 `travel-map-ba5ce.firebaseapp.com`，只填主機名稱。保留評分模式，勿選核取方塊挑戰，也勿加入 `localhost` 或 `127.0.0.1`。複製公開 site key。[啟用 API](https://docs.cloud.google.com/recaptcha/docs/prepare-environment) · [建立評分式金鑰](https://firebase.google.com/docs/app-check/recaptcha-keys)
2. 在 Firebase 選擇相同專案，進入 **Security → App Check → Apps**，選 `travel-map-web`，以 **reCAPTCHA Enterprise** 和同一個 site key 註冊。保留預設 1 小時 TTL，先維持 **Cloud Firestore 未強制**。把公開 site key 填入 `spike/src/firebase-config.ts` 的 `recaptchaEnterpriseSiteKey`，交由另一次核准後建置及發布。缺金鑰時略過 App Check。debug token 僅供授權的本機除錯，不進 Git。[Firebase 註冊與 TTL](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider)
3. 發布後讓 iPhone 主畫面 App 與 Windows Chrome 載入新版。用第 3 項讀取伺服器備註、第 7 項上傳並讀回測試照片，以及第 11 項檢查成員資格，產生實際 Firestore 流量。在 **App Check → APIs → Cloud Firestore** 檢查這些流量已出現在 **Verified requests**。也可在 Google Cloud 檢視評估用量。先等合法使用的瀏覽器情境都能驗證，再進到下一步。[Firebase 請求指標](https://firebase.google.com/docs/app-check/monitor-metrics) · [Google Cloud 評估用量](https://docs.cloud.google.com/recaptcha/docs/billing-information)
4. 在強制驗證前準備對照。於 Windows Chrome 的獨立瀏覽器情境，用 site key 為空的本機預覽（`http://localhost:5173/`，不帶 `?emulator=1`），使用同一 Google 測試帳號執行第 3 項，先確認能從正式 Firestore 讀到該帳號的測試備註。以 Chrome DevTools 的 Network 驗證此對照未送出 `X-Firebase-AppCheck`。本機登入或 API key 來源限制若使基準讀取失敗，先記錄原因，該情境無法判定 App Check 是否造成拒絕。
5. 在 **App Check → APIs → Cloud Firestore** 按 **Enforce** 並確認，最多等 15 分鐘生效。這一步會影響第 3、7、11 項的所有 Firestore 伺服器請求。重開第 4 步的本機預覽，確認相同使用者與資料的伺服器讀取遭拒，例如 `permission-denied`。接著在已驗證的正式站重做第 3 項備註讀寫、第 7 項照片上傳及讀回、第 11 項成員資格檢查，預期都能成功。若要重跑加入及 Google 連結，使用另外的測試邀請與測試身分。[Firebase 強制驗證](https://firebase.google.com/docs/app-check/enable-enforcement)
6. 確認 token 到期後仍能重連同步。iPhone 在第 3 項取得一次「伺服器」讀取後，開飛航模式並關 Wi-Fi，冷啟動主畫面 App，讀取快取備註並修改欄位，確認 `hasPendingWrites=true`。保持離線超過所設 TTL（預設 1 小時，再多等幾分鐘），恢復網路並留在頁面。預期伺服器重新驗證，畫面回到 `hasPendingWrites=false`，另一個已驗證的瀏覽器也收到新值。記下回線時間，確認對應的 Firestore 流量列為 Verified。舊 token 已逾期而伺服器仍接受寫入，可用來確認重新取得有效 token。[Firebase token TTL](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider) · [Firestore 離線資料](https://firebase.google.com/docs/firestore/manage-data/enable-offline)

## 第 9 項　Google Maps 短網址

1. 從主畫面 App 點「Google Maps 短網址」，確認「短網址 Worker 網址」是已發布的 `travel-map-shortlink` 網址。
2. 用 Google Maps iOS App 分享五個公開地標短網址，涵蓋德國與奧地利。逐一貼入「Google Maps 網址」並按「解析網址」。預期顯示處理路徑、名稱、送出的查詢、座標與精度。若無法定位，記下失敗訊息。
3. 至少選三個地標，在送出下一筆前，從 Google Maps App 分享同一地點並選「以 Safari 開啟」，再從網頁版分享完整網址。貼入「Google 座標比對」的欄位並按「比對距離」，預期顯示與上一筆成功定位相差的公尺數。
4. 另貼一筆含 `!3d!4d` 的完整網址，確認可直接解析。重新開啟測試頁，確認紀錄還在，填寫實際 iOS 版本及觀察後按「複製結果」。需要開始新一輪時可用「清除紀錄」。

Windows 可在 `spike/` 執行 `npm run test:shortlink`。此命令使用 Node.js 24 執行解析器與 Worker 的模擬轉址測試。

## 第 10 項　Photon 打字建議

1. 從主畫面 App 點「Photon 打字建議」，把地圖移到要查的城市，再輸入公開地標的部分名稱。先輸入兩個字元，停頓後應無建議。輸入第三個字元並停頓約 300 毫秒，預期出現建議。
2. 保持地圖視角，清空欄位後重打同一個部分名稱，預期顯示「本機快取」。點其中一筆，確認地圖移動並出現圖釘。
3. 共測五個地標，記下預期地標是否出現在建議中及其排序，再按「複製結果」。

## 第 11 項　邀請碼加入

### Windows 主機

在 `spike/` 執行下列命令。首次安裝 Firestore Emulator 前先核准下載。測試只會連到本機的 `127.0.0.1:8080`，使用虛構資料。

```powershell
npm ci
npm run test:emulator
```

若要在本機開測試頁，可另外啟動 Auth 與 Firestore Emulator，並從 `http://localhost:5173/?emulator=1#test-11` 開啟。此網址會使用本機的模擬帳號和資料。

```powershell
firebase emulators:start --only auth,firestore --project travel-map-ba5ce
# 另一個終端機，在 spike/ 執行
npm run preview
```

### iPhone 首次及隔兩天重測

從正式站的「邀請碼加入」開始。測試成員檢查時保持連線，頁面會向 Firestore 確認。若 iPhone 已有「地圖驗證」，連線後從主畫面圖示重開原 App 以取得新版，保留第 1 項已存的地圖。看到「擁有者建立行程與邀請」或「我有邀請碼」就可開始。[第 11 項正式測試頁](https://travel-map-ba5ce.web.app/#test-11)

1. 擁有者在網站首頁點「邀請碼加入」→「Google 登入」，以擁有者帳號登入。輸入虛構行程名稱與顯示名稱，點「建立測試行程」→「建立邀請」。預期看到行程的成員資格、約七天的邀請期限和邀請連結。使用「分享邀請」或「複製邀請連結」私下傳給測試旅伴。
2. 旅伴在 iPhone Safari 開啟邀請連結。預期只有安裝指引和「複製邀請碼」，沒有加入按鈕。點「複製邀請碼」。尚未安裝時，點「分享」→「加入主畫面」，**務必開啟「打開為網頁 App」**。由主畫面圖示啟動後，先確認頁首顯示 `navigator.standalone=true`。
3. 確認旅伴使用的主畫面 App 起初顯示「未登入」。從首頁點「邀請碼加入」→「我有邀請碼」→「從剪貼簿讀取」。允許貼上提示，或在欄位手動貼上。欄位可接受完整同站連結或 `行程 ID/邀請碼`。勾選確認並填虛構顯示名稱，再點「加入行程」。預期頁首顯示 `anonymous`，頁面顯示 Firestore 已確認成員資格。填實際 iOS 版本與觀察，按「複製結果」記錄首次時間與 UID。
4. 從 App 切換器關閉 App，再由主畫面圖示開啟。點「邀請碼加入」後預期讀回同一 UID 和成員。點「檢查成員資格」，填實際 iOS 版本並按「複製結果」。首次成功後隔至少兩天，用同一個匿名身分再做一次冷啟動，確認同一 UID 和成員資格，並複製第二次結果。
5. 匿名保留重測完成後，點「連結 Google（popup）」或「連結 Google（redirect）」。使用擁有者以外、尚未連結到其他 Firebase 使用者的 Google 帳號。預期回到 App 後 UID 不變，Firestore 仍確認為成員，且頁首顯示 Google。兩種方式各用獨立的匿名測試身分及不同的 Google 測試帳號，成功或失敗都請複製結果。

目前使用 Firebase 預設 `authDomain`。iPhone 主畫面上的 popup 和 redirect 都須實測，redirect 可能受瀏覽器跨站儲存限制影響。[Firebase 帳號連結](https://firebase.google.com/docs/auth/web/account-linking) · [Firebase redirect 文件](https://firebase.google.com/docs/auth/web/redirect-best-practices)
