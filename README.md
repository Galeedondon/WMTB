# WMTB · Node.js / PostgreSQL

## 公開靜態網站（GitHub Pages）

網站：**https://galeedondon.github.io/WMTB/**

GitHub Pages 使用 `.github/workflows/pages.yml`，每次推送至 `main` 時，會以 Node.js 24 執行 `scripts/build-static.mjs`、檢查內部連結及 JavaScript 語法，再發布 `_site/`。可在 Actions 手動執行。Pages 的 Source 應設為 **GitHub Actions**；無需資料庫、密碼或額外部署金鑰。

靜態版保留原始 EJS 版型、八件商品、搜尋與分類、商品圖片、尺寸表、品牌故事、部落格和影片。購物袋僅為展示，儲存在目前瀏覽器的 localStorage；不建立訂單、不登入、不付款、不寄送資料。會員、密碼重設與結帳網址會顯示展示版說明；客服留言及電子報表單不收集資料。商品資料使用與初始種子相同的展示內容；若要更新靜態商品，請修改匯出程式中的 products。

本機產生靜態檔：

```sh
npm ci
node scripts/build-static.mjs
```

預設資源前綴為 `/WMTB`；部署到其他路徑時設定 `BASE_PATH`。請以 HTTP 靜態伺服器預覽，並將 `_site` 掛在對應路徑。產物包含必要的前端與媒體檔，不發布 `server/`、環境設定或資料庫。原本 Node.js / PostgreSQL 版本的啟動方式與功能如下。


原本的 WMTB 多媒體商店已重建為 **Node.js 24 + Express 5 + EJS + PostgreSQL 17（pg）**。前端由 Node.js 伺服器產生 HTML，搭配原生 JavaScript ES modules 與 CSS；不再依賴 jQuery、Bootstrap 或第三方影片背景服務。這種架構不需要額外前端 build。

保留原本黑白、薄荷綠、商品圖、人物照片及影片，重新整理響應式排版、導覽、商品瀏覽和會員流程。新版 WMTB 使用自行繪製的 SVG 字標與編輯式標題。資料夾已移除舊 HTML、jQuery／Bootstrap 範例、未使用的字體與素材；實際網站由 `views/`、`public/`、`server/` 提供，舊網址仍會導向對應的新頁面。

## 首頁視覺與多媒體更新

- 新 Logo：`public/brand/logo.svg`（深色字標）、`logo-light.svg`（淺色字標）與 `mark.svg`（網站圖示）。向量路徑不依賴外部字體。
- HOT ITEMS 改為 HOT PICKS 編輯式字樣，搭配描邊大字、薄荷綠 Top 05 標章、統一段落編號與新版首頁標題。
- 商品圖使用單一完整圖片與 `object-fit: contain`，移除 hover 放大、前後圖重疊及裁切；前後角度仍可於商品詳情頁切換。
- 回復原站的小賈斯汀 Calvin Klein 影片（`SrugNpFB3Ps`），加入靜音循環背景、完整影片視窗與原本三支本地影片選單。原影片：[Calvin Klein 官方來源](https://www.youtube.com/watch?v=SrugNpFB3Ps)。封面為同支影片的 YouTube 縮圖。
- 品牌照片恢復隨捲動移動的視差，聯絡區照片以不同方向小幅挪動，並加入無縫移動的品牌字帶。首頁提供暫停動態效果按鈕。
- 系統減少動態效果或節省流量時，預設不自動載入背景影片。影片離開畫面、頁籤隱藏或開啟影片視窗時會暫停背景；關閉視窗會停止影片聲音。

YouTube 播放需要網路，並受瀏覽器自動播放設定、外部服務和嵌入限制影響。無法播放時保留靜態封面、原站連結及本地影片選擇。CSP 僅允許必要的 YouTube API script 與 youtube-nocookie iframe；以 `strict-origin-when-cross-origin` 提供播放器需要的來源資訊。實作依據：[官方嵌入參數](https://developers.google.com/youtube/player_parameters)、[IFrame API](https://developers.google.com/youtube/iframe_api_reference)。

## 本機啟動（Windows，現有 PostgreSQL 17）

需要 Node.js 22.9 以上（建議 24）及 `C:\Program Files\PostgreSQL\17`。

```powershell
npm.cmd ci
Copy-Item .env.example .env  # 已有 .env 時不要覆蓋
npm.cmd run db:local
npm.cmd run dev
```

開啟 **http://127.0.0.1:3000**。伺服器啟動時會建立資料表並載入原始八件商品；已有資料不會被覆寫。正式啟動可用 `npm.cmd start`。

`db:local` 只操作本專案 `.local/postgres` 的獨立 cluster，監聽 `127.0.0.1:55439`，不變更現有 PostgreSQL Windows 服務。本機 cluster 使用 loopback trust 驗證，只適合個人開發；`.env` 中的預設密碼供 Docker 環境使用。

停止這個獨立資料庫（保留資料）：

```powershell
& 'C:\Program Files\PostgreSQL\17\bin\pg_ctl.exe' -D (Join-Path $PWD '.local/postgres') stop
```

若 55439 已被其他服務使用，修改 `scripts/local-db.ps1` 的埠號與 `.env` 的 `DATABASE_URL`，勿停止其他專案的資料庫。

## Docker 啟動

已提供 `Dockerfile`、`.dockerignore` 與 `compose.yaml`，包含 web 與具持久化 volume 的 PostgreSQL。此工作環境沒有可用 Docker daemon，因此 Docker 流程尚未實際執行；本機 PostgreSQL 流程已驗證。

先建立 `.env`（不要覆寫既有檔案），將 `SESSION_SECRET` 設成至少 32 字元的隨機值，再執行：

```powershell
docker compose up --build -d
docker compose logs -f web
```

網址同樣為 http://127.0.0.1:3000。Compose 的 db 對外埠為 55439；若已啟動本機獨立 cluster，先停止該 cluster，或修改 Compose 的 host port。只跑容器資料庫時可用 `docker compose up -d db`，再執行 `npm.cmd run dev`。

停止容器但保留資料：`docker compose down`。不要加 `-v`，除非確定要刪除專案資料庫。

## 已實作

- 商品列表：八件原始商品、分類、搜尋、價格排序、前後圖片、尺寸、數量與尺寸表。
- PostgreSQL 購物車：訪客 session 隔離、跨頁保留、增減與移除、登入／註冊保留訪客購物車。
- 會員：註冊、登入、登出、修改姓名與信箱、密碼重設、個人訂單紀錄。
- 結帳：伺服器查詢商品價格、資料庫交易、訂單項目快照、冪等 request key、防止重複下單、成功後清空購物車。
- 客服留言、電子報訂閱存入 PostgreSQL，訂閱信箱去重。
- 首頁、品牌故事、部落格、客服資訊、舊 HTML 網址轉址、本地影片播放。
- apple-design：即時按壓回饋、可中斷的臨界阻尼彈簧購物袋、水平拖曳追蹤與速度投影、原生觸控商品捲動、半透明 sticky 導覽、鍵盤操作、對話框焦點管理，以及 reduced motion / transparency / contrast 偏好。

## 資料與實際營運界線

原始專案沒有既有後端、資料庫或可遷移的會員／訂單資料。初始商品名稱依原圖辨識性補上，價格統一使用原商品詳情頁的 200 元展示價格；原購物車的 `$10` 是範例占位值。正式營運前應確認商品名稱、價格、材質、分類、尺碼和實際供貨。

訂單目前為 **pending 待確認**，不串接金流、不扣款、不建立物流。客服留言與訂閱僅保存資料，沒有自動通知或行銷寄信。原始客服信箱、店址與營業時間保留供參考，頁面也提示先聯繫確認。

訪客購物車跟隨瀏覽器 session（7 天 cookie），不會在不同裝置間同步；登出會換成新的訪客 session，已下單資料保留在會員帳戶中。

## 密碼重設郵件

開發模式未設定 SMTP 時，重設連結會在請求頁面顯示，標示為 **Local preview**，方便本機驗證；正式環境不會回傳此連結。正式啟用需設定：

```dotenv
NODE_ENV=production
SESSION_SECRET=<至少32字元隨機值>
COOKIE_SECURE=true
APP_URL=https://your-domain.example
SMTP_URL=smtps://username:password@smtp.example:465
MAIL_FROM=WMTB <hello@your-domain.example>
```

正式環境需使用 HTTPS；在受信任的單層反向代理後才設 `TRUST_PROXY=1`。SMTP 密碼若包含特殊字元，需 URL encode。密碼重設 token 僅保存 SHA-256 雜湊，30 分鐘過期且一次性有效；成功後會撤銷既有登入 session。

預設開發模式與 Compose HTTP 模式只供本機測試，不可直接當成公開正式服務。

## 驗證

```powershell
npm.cmd test
```

測試會在實際 PostgreSQL 上建立臨時測試帳戶、訂單與留言，使用隨機 `qa-…@example.test` 信箱，最後只清除本次建立的資料。請連到本機開發資料庫執行；不要指向正式資料庫。

涵蓋各頁 HTML 與資源、商品圖、舊網址、CSRF、輸入驗證、檔案隔離、購物車持久性與隔離、密碼雜湊與 session 輪替、結帳金額、防重複訂單、訂單隱私、XSS escaping、訂閱去重、客服保存、密碼重設與登出權限。

另有媒體生命週期單元測試：暫停／恢復背景、關閉影片時停止播放、減少動態效果的預設行為，以及 YouTube 延遲載入不覆蓋使用者已切換的本地影片。合計 12 項測試；媒體測試使用模擬播放器，不代表已驗證 YouTube 服務的實際播放。

本次受瀏覽器工具限制，未完成桌面／手機實際畫面與動畫的人工驗收。建議在瀏覽器以 390px、768px、1440px 檢查首頁、商品、購物袋、會員和結帳，並確認 Tab／Escape 焦點、手機橫向拖曳與系統「減少動態效果」。

## 專案結構

```text
server/             Express 頁面、JSON API、pg pool、schema / seed
views/              EJS 頁面與共用元件
public/             原生前端 JS 與新版 CSS
scripts/local-db.ps1 獨立本機 PostgreSQL 啟動工具
test/               Node test runner + 真實 PostgreSQL 整合測試
image/, ck/         目前頁面與商品所需圖片
video/              原始影片
compose.yaml        本機 Node.js + PostgreSQL 容器
```

安全措施包含 scrypt 密碼雜湊、PostgreSQL session store、HttpOnly / SameSite cookie、session 輪替、CSRF token、參數化 SQL、Zod 驗證、Helmet CSP 與登入／表單頻率限制。

參考：[Express 靜態資源](https://expressjs.com/en/5x/starter/static-files/)、[node-postgres 交易](https://node-postgres.com/features/transactions)。
