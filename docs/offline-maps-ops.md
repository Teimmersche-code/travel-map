# 離線地圖打包操作手冊

## 更換 GitHub 鑰匙

1. 在 GitHub 點右上角頭像 → **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**。
2. 名稱可填 `GuideMap offline maps`。在 **Expiration** 選 **No expiration**，在 **Repository access** 選 **Only select repositories** 並勾選私人 repo `travel-map-tiles`。
3. 在 **Repository permissions** 將 **Actions** 設為 **Read and write**。按 **Generate token**，複製顯示的值。若鑰匙一年沒使用，GitHub 會自動移除，屆時依同樣步驟產生新鑰匙。[GitHub 鑰匙設定](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens) · [GitHub 憑證撤銷規則](https://docs.github.com/en/organizations/managing-programmatic-access-to-your-organization/github-credential-types)
4. 在 Cloudflare 開啟 **Workers & Pages** → **travel-map-shortlink** → **Settings** → **Variables and Secrets**。首次設定按 **Add**，選 **Secret**，名稱輸入 `GITHUB_MAPS_TOKEN`。更換時編輯同名的 Secret。把值直接貼到 Cloudflare 的值欄位，再按 **Deploy** 套用。鑰匙不放入聊天、repo、前端或檔案。[Cloudflare Secret 說明](https://developers.cloudflare.com/workers/configuration/secrets/)
5. 在本機測試頁用擁有者的 Google 帳號按 **更新狀態**。進一步確認觸發權限時，依驗收流程從測試頁送出指定的測試請求。新鑰匙驗證後，可在 GitHub 的 **Fine-grained tokens** 撤銷被取代的舊鑰匙。

## 查看本月剩餘打包額度

1. 在 GitHub 點右上角頭像 → **Settings** → **Billing & licensing** → **Overview**。找 **Included usage** 的 **Actions**，查看已用額度與每月上限。
2. 要查各 repo 的用量，開 **Usage**，期間選本月，產品篩選 **Actions**，repo 篩選 `travel-map-tiles`。帳號的**剩餘**額度以所有私人 repo 的 Actions 用量合計計算。
3. 若畫面以金額呈現，先算每月包含額度減去已用額度，再除以畫面所示的 2 核 Linux runner 每分鐘費率。換算為該 runner 的剩餘分鐘數。下一個月的額度於 UTC 月初重置。[GitHub 用量畫面](https://docs.github.com/en/billing/how-tos/products/view-productlicense-use) · [Actions 計費](https://docs.github.com/en/billing/concepts/product-billing/github-actions)

## 存檔後部署失敗

打包或刪除已完成 **Save maps**，但後續部署步驟失敗時，可以直接重新部署目前的清單。

請勿按 GitHub 的 **Re-run jobs**。它會沿用同一個執行編號，若地圖檔已上傳，重新執行會因檔名重複而失敗。請依下列步驟以 `publish` 重新部署，或重新送出打包請求。

1. 在私人 repo `travel-map-tiles` 開啟 **Actions**，選 **Maps**，按 **Run workflow**。
2. 分支選 `main`。在 PowerShell 執行 `[guid]::NewGuid().ToString()`，把結果填入 **id**。
3. 在 **request** 填入 `{"kind":"publish"}`，保留 **max_bytes** 預設值，按選單內的 **Run workflow**。
4. 打開新執行，確認 **Publish map site** 成功，再開地圖網站的 **manifest.json** 查看結果。先前已存檔的打包與刪除會一併發布。

如果失敗發生在 **Save maps** 成功前，先依工作失敗原因處理，再重新送出打包或刪除請求。

## 免金鑰部署失效

1. 先在私人 repo 的 **Actions → Maps** 打開失敗的執行，展開 **Authenticate to Firebase Hosting**。如果驗證失敗，到 Google Cloud Console 的 **IAM 與管理 → Workload Identity Federation**，選現有 GitHub pool 與 `map-tiles` provider，核對 provider 啟用狀態、GitHub repo 編號的對應與條件。
2. 核對專用 `map-deployer` 服務帳號允許該私人 repo 的身分透過 Workload Identity Federation 使用。若錯誤發生在 **Publish map site**，在 Firebase Console 的 **Hosting** 核對 `travel-map-ba5ce-tiles` 網站仍存在，並檢查服務帳號的 Hosting 權限。
3. 修正後依上節用 **publish** 復原，使用 GitHub Actions 換取短效憑證。[Google GitHub Actions 驗證排錯](https://github.com/google-github-actions/auth/blob/main/docs/TROUBLESHOOTING.md) · [Firebase CLI 與 ADC](https://firebase.google.com/docs/cli)

## 錯誤對照

| HTTP 或代碼 | 處理方式 |
|---|---|
| 401 `invalid_token` | 使用 **Google 登入** 後重試。 |
| 403 `forbidden` | 改用在允許名單內的擁有者 Google 帳號。 |
| 403 `origin_denied` | 從允許的 App 網站或 `http://localhost:5173/dev/maps.html` 開啟。 |
| 405 `method_denied` | 使用測試頁上的 **開始打包**、**開始刪除** 或 **更新狀態**。 |
| 400 `invalid_request` | 檢查 JSON、地圖名稱與範圍。一次最多 10 張，每邊最多 51 km。 |
| 409 `busy` | 等進行中的工作完成後再送出。若回應的 `job` 為 `null`，到私人 repo 的 **Actions → Maps** 查看手動執行。 |
| 503 `auth_unavailable` | 暫時無法取得 Google 公開金鑰。請稍後再試，無需重新登入。 |
| 503 `not_configured` | 在 Cloudflare 設定 `GITHUB_MAPS_TOKEN`。 |
| 503 `token_invalid` | 確認鑰匙仍有效、涵蓋私人 repo，且 **Actions** 為 **Read and write**。需要時依上節更換。 |
| 503 `github_unavailable` | 稍後先按 **更新狀態**。如果失敗發生在送出時，Worker 可能還在確認 GitHub 是否收件。 |
| `minutes_exhausted` | 查看工作狀態中的 `resetsAt`，並到 GitHub 帳單確認額度。這個代碼依「工作失敗，且沒有步驟執行」推定。GitHub 未公布超額時的 API 回應，尚未實測。 |
| `too_large` | 檢查工作狀態的 `sizeBytes`。縮小該張地圖的範圍再試。 |
| `name_conflict` | 網站已經有同名、範圍不同的地圖。查對網站清單及打包範圍。 |
| `failed` | 到私人 repo 的 **Actions → Maps** 看第一個失敗步驟。已存檔的工作可依上節重新發布。 |
