# CLAUDE.md

GuideMap：給 1–3 人使用的旅遊規劃地圖 PWA，主要在 iPhone 主畫面使用，需支援離線。介面、文件、PR 說明用繁體中文；程式碼與 commit message 用英文。

## 開始工作前必讀

1. [AGENTS.md](AGENTS.md)：工作規則、換頁規則、安全規則、外部服務規則。Claude 與 Codex 都要遵守；其中的 STATUS 寫入分工依各自角色執行。
2. [docs/STATUS.md](docs/STATUS.md)：只讀「目前階段」最上面一段、「下一步」與「環境資訊」。其餘是歷史紀錄。
3. [docs/architecture.md](docs/architecture.md)：程式分區、資料流、測試、部署、退版。
4. [docs/data-contract.md](docs/data-contract.md)：資料欄位、權限、新增資料時要一起改的地方。
5. [docs/pitfalls.md](docs/pitfalls.md)：看程式碼看不出來的限制。

改功能前，另外讀 [docs/SPEC.md](docs/SPEC.md) 中對應的章節。SPEC 是功能與驗收的依據。

## 需要時才查

| 要查什麼 | 文件 |
|---|---|
| 為什麼這樣設計、哪些做法沒採用 | `docs/SPEC.md` §12 |
| 畫面長相、用語、各種狀態 | `docs/design.md` |
| 使用者怎麼操作、日常維護、故障排除 | `docs/manual.md` |
| 離線地圖打包、額度、換鑰匙 | `docs/offline-maps-ops.md` |
| 搜尋與短網址服務的開關 | `worker/README.md` |
| 最初的實機驗證結果 | `docs/spike-report.md` |
| 某次修改的細節 | `docs/STATUS.md` 歷史紀錄、`docs/tasks/` |

`docs/remote-rebuild.md` 是舊流程，`spike/` 是驗證用程式，兩者都不是現行做法。

## 不可違反

- 設計或功能變更要先經擁有者同意，再改 SPEC。
- 不直接 push 到 `main`，不 force push；一律開 PR，由擁有者同意後合併。
- 部署前要有擁有者核准。
- 本 repo 是公開的：不放真實行程、個人 email、密鑰或私人專案的內容。
- 改 `firestore.rules` 必須附測試並全部通過。

## 文件更新

程式、Rules 或流程改變時，在同一個 PR 更新受影響的文件。發現文件與程式不一致時，先查證再修正，並在 PR 說明寫出來。
