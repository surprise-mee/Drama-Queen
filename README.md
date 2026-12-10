# 戲精押注所 Drama Queen

115-1 遊戲式數位學習・第五組「考試全都對」的多人網頁遊戲。看表演、讀線索、押排名。

## 網址（GitHub Pages 開好後）

| 用途 | 網址 |
|---|---|
| 主持人（電腦投影） | https://surprise-mee.github.io/Drama-Queen/host.html |
| 玩家（手機掃 QR Code） | https://surprise-mee.github.io/Drama-Queen/ |
| 試玩台（一個人模擬全部手機） | https://surprise-mee.github.io/Drama-Queen/lab/ |

主持人開始畫面也有「🧪 模擬試玩」按鈕，可以直接進試玩台。

## 第一次設定（只要做一次）

1. **開 GitHub Pages**：repo → Settings → Pages → Source 選 `Deploy from a branch`，Branch 選 `main`、資料夾 `/ (root)` → Save。等 1～2 分鐘。
2. **建 Firestore 資料庫**：Firebase 主控台 → 專案 drama-queen → Build → Firestore Database → 建立資料庫，位置選 `asia-east1（台灣）`，模式選正式版（production）。
3. **貼安全規則**：Firestore → 規則（Rules）→ 把 `firestore.rules` 的內容整段貼上 → 發布。

## 運作方式

- 每個房間是 Firestore 裡的一份文件 `rooms/房號`，所有手機即時同步。
- 遊戲規則都在 `engine.js`；每次操作用 Firestore 交易（transaction）更新，多人同時按也不會互相蓋掉。
- 試玩台（`lab/`）和網址加 `?mock=1` 時不連 Firebase，資料只存在這台電腦。

## 檔案

- `host.html` 主持人畫面　`index.html` 玩家手機　`lab/index.html` 試玩台
- `engine.js` 遊戲規則　`shared.js` 設定與連線（Firebase 設定在最上面）
- `style.css` `sound.js` `heartbeat.mp3` `img/` `qrcode.min.js`
- `firestore.rules` 資料庫安全規則
