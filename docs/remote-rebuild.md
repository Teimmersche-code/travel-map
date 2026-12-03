# 從旅途中補打包離線地圖

## 出發前

- 家中 Windows 主機接上電源、關閉自動睡眠。用手機從外網連上 Tailscale，實測 Claude Code Remote Control。
- 在專案根目錄確認 `java --version` 至少 21、`npm ci` 已完成、底圖樣式資產已備妥，`firebase use` 和 `firebase projects:list` 均可確認 `travel-map-ba5ce`。
- 先用下列範例完成一次打包。快取在 `%LOCALAPPDATA%\travel-map`，包含 Geofabrik PBF、Planetiler 0.10.2 及輔助圖資。多區域另需 `tools\osmosis-0.49.2\bin\osmosis.bat`。PBF 超過七天會重新下載，預留時間、網路與磁碟空間。
- 在 Firebase Hosting 主控台將版本保留數設為 3。手機下載地圖會占用全專案共用的每日 360 MB 傳輸額度。

## 打包與發布

以 Tailscale 連回家中主機，在專案根目錄的 PowerShell 執行。邊界依序填西、南、東、北，檔名使用小寫地名及連字號。只打包時保留 `-NoDeploy`。

```powershell
.\scripts\build-offline.ps1 -Name hallstatt -Source austria -Bounds "13.60,47.53,13.70,47.60" -NoDeploy
.\scripts\build-offline.ps1 -Name salzburg -Source austria,bayern -Bounds "12.90,47.70,13.20,47.88" -NoDeploy
```

也可給完整來源路徑，例如 `asia/japan`。一次可給 1–4 個不同來源。核對 `dist-tiles/manifest.json` 的地名、大小及範圍。準備發布時，經擁有者核准後移除 `-NoDeploy` 再執行。腳本建置並測試 App，將清單與地圖複製到 `dist/tiles/`，發布到 `travel-map-ba5ce` Hosting。手機連上 Wi-Fi，開啟行程的「離線地圖」，選擇下載或更新，再開飛航模式檢查範圍。

## 故障處理

| 狀況 | 處理 |
|---|---|
| Firebase 登入逾期 | 在遠端主機執行 `firebase login --reauth --no-localhost`，依 CLI 指示在自己的瀏覽器開啟網址、登入授權，將一次性代碼輸回遠端終端，再以 `firebase projects:list` 確認。 |
| 下載失敗、來源不存在 | 確認 Geofabrik 路徑與主機連線，重新執行相同指令。 |
| 工具或空間不足 | 確認 Java、Osmosis 目錄與快取磁碟空間；大型來源需要比最低檢查值更多的空間。Planetiler 雜湊不符時，重新從指定版本下載。 |
| 檔案超過 50 MB | 縮小範圍或拆成兩個地名再執行。舊版仍列在清單中。 |
| 已有打包工作、建置或測試失敗 | 等既有程序結束，或修正第一個失敗的步驟後重跑。 |

