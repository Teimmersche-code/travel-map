# 地點搜尋與短網址 Worker

`travel-map-shortlink` 供正式站與本機開發使用。`/resolve` 解析 Google Maps 短網址。`/nominatim/search` 與 `/nominatim/reverse` 共用一個 SQLite Durable Object，所有裝置合計每 1.1 秒最多送出一次查詢，每個 UTC 日最多 1,000 次。成功查詢快取 30 天。

## 停用搜尋或更換服務

1. 在 Cloudflare 控制台開啟 **Workers & Pages → travel-map-shortlink → Settings → Variables and Secrets**。
2. 新增或編輯下列 **Text** 變數。

   | 變數 | 值與效果 |
   | --- | --- |
   | `NOMINATIM_ENABLED` | 預設 `true`。設為 `false` 即暫停搜尋與反查；恢復時設為 `true`。短網址仍可使用。 |
   | `NOMINATIM_BASE_URL` | 預設 `https://nominatim.openstreetmap.org`。切換時填入相容服務的 HTTPS 基底網址，Worker 會接上 `search` 或 `reverse`。 |

3. 儲存並套用 Worker 設定。生效後即可使用原本的 App，無需重新部署 Firebase Hosting。切換端點後，快取會依端點區隔，節流與每日上限繼續共用。

## 本機驗證

在 repo 根目錄以 Node.js 24 執行 `npm run test:worker`。測試使用記憶體內的 SQLite 和模擬上游回應，包含短網址轉址、跨請求節流、每日上限與快取到期。正式部署與連通性驗收依 [PR 3 任務階段 A](../docs/tasks/pr3.md) 執行。
