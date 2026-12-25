# 離線地圖操作手冊

## 日常打包、下載與刪除

在 **行程設定 → 準備離線** 按 **打包缺少的地圖**。打包期間可以先關掉 App。回來後按 **加入並下載**，有現成地圖時可以直接按這個按鈕。請旅伴各自在同一頁按 **下載地圖**，需要新版時按 **更新地圖**。要換掉同範圍的舊檔，在這個行程的地圖那一列點 **⋯ → 重新打包**。要把地圖從行程清單拿掉，點 **⋯ → 移出行程**。要刪除檔案，去 **帳號設定 → 這台裝置上的資料 → 離線地圖**，在「這台裝置上的地圖」那一列點 **⋯ → 刪除**，或在「主機上的地圖」那一列點 **⋯ → 從主機刪除** 並確認。只有可建立行程的擁有者能管理主機，且須先把地圖移出所有使用它的未封存行程。主機刪除完成後，已下載的手機檔仍可使用。

## 出發前檢查

- **出發前 35 天**。在 Firebase Console 選 `travel-map-ba5ce`，開 **Hosting → Usage**，期間選本月、範圍選全部網站，確認 **Data transfer** 還有多少額度。請旅伴先將 GuideMap 加入主畫面並登入，打開行程的 **準備離線** 分天下載。也在 GitHub **Fine-grained tokens** 確認打包鑰匙仍有效，並依下文查看 **Actions** 本月剩餘額度。[Firebase Hosting 用量](https://firebase.google.com/docs/hosting/usage-quotas-pricing) · [GitHub 鑰匙設定](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)
- **出發前 7 天**。再看一次本月 **Data transfer**。每支手機都開 **行程設定 → 準備離線**，下載尚未準備的地圖或新版，確認各自顯示 **可以離線使用了**。

## Hosting 額度用完

1. 看到「本月下載額度已用完」或連續看到「地圖主機暫時無法下載」時，去 Firebase Console 的 **Hosting → Usage**，期間選本月、範圍選全部網站，查看 **Data transfer** 是否已達 **10 GB/月**。App 與地圖網站共用專案額度，Spark 達上限後有短暫寬限期，接著兩個網站會暫停至下月初。[Firebase Hosting 傳輸額度](https://firebase.google.com/docs/hosting/usage-quotas-pricing#quota_for_hosting_data_transfer)
2. **能等到下個月 1 日**，等 Hosting 恢復後，在原行程的 **準備離線** 按 **繼續下載**。已下載的地圖與 OpenFreeMap 線上底圖仍可在已能開啟的 App 中使用。停用期間新手機無法從 App 網站安裝，已安裝的裝置可能無法重新登入。
3. **出發前等不到下月初**，在 Firebase Console 開啟 `travel-map-ba5ce`，按 **Upgrade**，選 **Blaze** 並依畫面確認連結 Cloud Billing 帳戶。若還沒有帳戶，先建立並加付款方式，再回升級畫面選取並確認。升級會恢復 Hosting，已用的免費傳輸量會沿用。[Firebase 方案切換](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans#switching-between-pricing-plans) · [Firebase 計費常見問題](https://firebase.google.com/support/faq#pricing)
4. 在升級流程設定預算通知。若需要另外設定，到 Firebase Console 的 **設定 → Usage and billing → Details & settings → Create first budget**，進入 Google Cloud Console 的 **Budgets & alerts**。按 **Create budget**，選 **Alerts only**，範圍選 `travel-map-ba5ce` 的所有服務，期間選每月，設自訂金額並加入實際支出 50% 和 100% 的通知門檻。確認帳單管理者可收到通知，再按 **Finish**。[Firebase 預算通知](https://firebase.google.com/docs/projects/billing/budget-alerts) · [Google Cloud 建立預算](https://docs.cloud.google.com/billing/docs/how-to/budgets)
5. **預算通知只會發出通知，計費會繼續。Hosting 超額費用沒有上限，請在下載完後立刻降回 Spark。** 讓各手機完成 **準備離線** 後，到 Google Cloud Console 的 **Billing → My projects**，在 `travel-map-ba5ce` 那一列點 **⋮ → Disable billing** 並再次確認。回 Firebase Console 的 **Usage and billing** 確認已回到 **Spark**。解除連結前已產生的費用仍會出帳，若本月仍超過免費傳輸額度，網站可能再次停用至下月初。[Google Cloud 停用專案計費](https://docs.cloud.google.com/billing/docs/how-to/modify-project#disable_billing_for_a_project) · [Firebase 降級說明](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans#downgrading-from-blaze-pricing-plan-to-spark-pricing-plan)

## 更換 GitHub 鑰匙

1. 在 GitHub 點右上角頭像 → **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**。
2. 名稱可填 `GuideMap offline maps`。在 **Expiration** 選 **No expiration**，在 **Repository access** 選 **Only select repositories** 並勾選私人 repo `travel-map-tiles`。
3. 在 **Repository permissions** 將 **Actions** 設為 **Read and write**。按 **Generate token**，複製顯示的值。若鑰匙一年沒使用，GitHub 會自動移除，屆時依同樣步驟產生新鑰匙。[GitHub 鑰匙設定](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens) · [GitHub 憑證撤銷規則](https://docs.github.com/en/organizations/managing-programmatic-access-to-your-organization/github-credential-types)
4. 在 Cloudflare 開啟 **Workers & Pages** → **travel-map-shortlink** → **Settings** → **Variables and Secrets**。首次設定按 **Add**，選 **Secret**，名稱輸入 `GITHUB_MAPS_TOKEN`。更換時編輯同名的 Secret。把值直接貼到 Cloudflare 的值欄位，再按 **Deploy** 套用。鑰匙不放入聊天、repo、前端或檔案。[Cloudflare Secret 說明](https://developers.cloudflare.com/workers/configuration/secrets/)
5. 在 App 用擁有者的 Google 帳號重新開啟 **行程設定 → 準備離線**，確認服務可連線。下一次有地圖要打包時，確認 **打包缺少的地圖** 能開始，再到 GitHub 的 **Fine-grained tokens** 撤銷舊鑰匙。開發用的本機測試頁只供開發人員驗證。

## 查看本月剩餘打包額度

1. 在 GitHub 點右上角頭像 → **Settings** → **Billing & licensing** → **Overview**。找 **Included usage** 的 **Actions**，查看已用額度與每月上限。
2. 要查各 repo 的用量，開 **Usage**，期間選本月，產品篩選 **Actions**，repo 篩選 `travel-map-tiles`。帳號的**剩餘**額度以所有私人 repo 的 Actions 用量合計計算。
3. 若畫面以金額呈現，先算每月包含額度減去已用額度，再除以畫面所示的 2 核 Linux runner 每分鐘費率。換算為該 runner 的剩餘分鐘數。下一個月的額度於 UTC 月初重置。[GitHub 用量畫面](https://docs.github.com/en/billing/how-tos/products/view-productlicense-use) · [Actions 計費](https://docs.github.com/en/billing/concepts/product-billing/github-actions)

## 存檔後部署失敗

打包或刪除已完成 **Save maps**，但後續部署步驟失敗時，可以直接重新部署目前的清單。

請勿按 GitHub 的 **Re-run jobs**。它會沿用同一個執行編號，若地圖檔已上傳，重新執行會因檔名重複而失敗。請依下列步驟以 `publish` 重新部署，或重新送出打包請求。

1. 在私人 repo `travel-map-tiles` 開啟 **Actions**，選 **Maps**，按 **Run workflow**。[GitHub 手動執行工作流程](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)
2. 分支選 `main`。在 PowerShell 執行 `[guid]::NewGuid().ToString()`，把結果填入 **id**。
3. 在 **request** 填入 `{"kind":"publish"}`，保留 **max_bytes** 預設值，按選單內的 **Run workflow**。
4. 打開新執行，確認 **Publish map site** 成功。回 App 重新開啟 **準備離線** 或 **帳號設定 → 離線地圖** 核對結果。先前已存檔的打包與刪除會一併發布。

如果失敗發生在 **Save maps** 成功前，依工作失敗原因處理後，回 App 按 **重試打包**，或在地圖那一列再選 **重新打包** 或 **從主機刪除**。

## 免金鑰部署失效

1. 先在私人 repo 的 **Actions → Maps** 打開失敗的執行，展開 **Authenticate to Firebase Hosting**。如果驗證失敗，到 Google Cloud Console 的 **IAM 與管理 → Workload Identity Federation**，選現有 GitHub pool 與 `map-tiles` provider，核對 provider 啟用狀態、GitHub repo 編號的對應與條件。
2. 核對專用 `map-deployer` 服務帳號允許該私人 repo 的身分透過 Workload Identity Federation 使用。若錯誤發生在 **Publish map site**，在 Firebase Console 的 **Hosting** 核對 `travel-map-ba5ce-tiles` 網站仍存在，並檢查服務帳號的 Hosting 權限。
3. 修正後依上節用 **publish** 復原，使用 GitHub Actions 換取短效憑證。[Google GitHub Actions 驗證排錯](https://github.com/google-github-actions/auth/blob/main/docs/TROUBLESHOOTING.md) · [Firebase CLI 與 ADC](https://firebase.google.com/docs/cli)

## 錯誤對照

| HTTP 或代碼 | App 顯示 | 處理方式 |
|---|---|---|
| 401 `invalid_token`、403 `forbidden` | 打包失敗，請稍後重試 | 檢查是否以允許名單內的 Google 帳號登入，再重試。 |
| 403 `origin_denied`、405 `method_denied`、400 `invalid_request` | 打包失敗，請稍後重試 | 從正式 App 開啟 **準備離線** 後再試。若仍失敗，查看帳號設定的 **同步診斷**。 |
| 409 `busy` | 正在打包其他地圖／處理中 | 等目前工作完成再按。手動工作可到私人 repo 的 **Actions → Maps** 查看。 |
| 503 `auth_unavailable`、`github_unavailable`、網路中斷或逾時 | 暫時連不上打包服務，請稍後重試 | 先重新開啟 **準備離線** 確認原工作是否已送出，再視狀態重試。 |
| 503 `not_configured`、`token_invalid` | 打包服務的鑰匙失效，請依操作手冊更換 | 檢查 Cloudflare 的 secret，確認 GitHub 鑰匙可存取私人 repo 且 **Actions** 有 **Read and write** 權限。依上文更換。 |
| `minutes_exhausted` | 本月打包時間已用完，〈日期〉恢復 | 在 GitHub 帳單確認 Actions 額度，等畫面日期再按 **重試打包**。這個原因會在工作失敗且沒有步驟執行時推定。 |
| `too_large` | 地圖太大，重試會分成兩張／新版地圖太大，無法取代；舊地圖仍可使用 | 缺少的地圖按 **重試打包**，App 會分張。重新打包太大時，舊檔仍能用。實際檔案大小可在同步診斷查到。 |
| `name_conflict`、`failed` | 打包失敗，請稍後重試／重新打包失敗，舊地圖仍可使用／刪除失敗，請稍後重試 | 先重開 App 畫面再試。若仍失敗，到私人 repo 的 **Actions → Maps** 看第一個失敗步驟。同名衝突時查對網站清單與範圍。已存檔的工作依上文重新發布。 |
| 下載 HTTP 509 | 本月下載額度已用完，下個月初恢復 | 依本手冊的 **Hosting 額度用完** 處理。 |
| 下載主機錯誤 | 地圖主機暫時無法下載，請稍後再試。若一直失敗，可能是本月額度已用完，下個月初恢復 | 稍後按 **繼續下載**，仍失敗就查看 Hosting 本月傳輸量。這兩種主機訊息也會請旅伴告知擁有者。 |
| 下載中斷或空間不足 | 下載中斷，有網路時按繼續下載／裝置空間不足，還需要約 N MB | 恢復網路或釋放畫面所需的空間，回 **準備離線** 按 **繼續下載**。 |
| 下載 HTTP 404 | 這張地圖已從主機刪除 | 重新開啟 **準備離線** 更新清單。仍需要該範圍時，請行程擁有者補打包。 |
