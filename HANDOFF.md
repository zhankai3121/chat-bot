# DentFlow AI — 專案交接明細（AI / 開發者接手必讀）

> **最後更新**：2026-12-21
> **維護原則**：之後每次功能或架構改動，**必須同步更新本文件底部的「變更與交接紀錄」**，並確認「FastAPI 後端」與「Cloudflare Pages Functions 後端」兩端邏輯保持一致。
> **資安提醒**：本文件可能進入版控，**嚴禁寫入任何真實密碼、JWT Secret、LINE/FB 金鑰或 Cloudflare API Token**（所有密鑰一律存於 `.env` 與 Cloudflare Pages Encrypted Secrets）。

---

## 1. 專案目標與商業背景

- **專案名稱**：DentFlow AI — 牙醫診所智能客服與預約中台
- **商業模式**：**客戶買斷制（牙醫診所）**，同時保留通用動態資料表與可抽換 AI 引擎架構，方便日後換範本賣給其他診所或中小企業。
- **版權要求**：**100% 自主程式碼 + 純 MIT / Apache 2.0 / PostgreSQL 授權依賴**，刻意避開 Dify（Modified Apache 2.0 多租戶/去 Logo 限制）與 NocoDB（Fair-Code SUL 限制商業轉售）等版權地雷。
- **核心功能**：
  1. 後台人員認證與 RBAC 三級權限（`admin` / `editor` / `agent`），無公開註冊；每個帳號可自助修改顯示名稱與變更密碼，管理員可編輯帳號並一鍵產生高強度隨機密碼重設。
  2. 獨立的**安全稽核日誌**頁面：記錄變更前（`before_data`）與變更後（`after_data`）實際資料對照（敏感欄位遮罩），支援依帳號、動作類別、開始／結束日期篩選。
  3. **可視化動態資料表**（類 Excel 編輯、CSV 匯出、自訂資料表）：預設內建牙醫 4 表（`doctors_schedule`、`treatments`、`clinic_faq`、`appointments`），修改後 AI 即時讀到最新資料。
  4. **衛教知識庫**：支援新增／編輯／開關／匯入 `.txt`、`.md`。
  5. **可抽換 AI 引擎 + 醫療回答邊界**：內建免 Key 離線規則引擎（支援多輪預約收集寫入 `appointments`），後台可無縫切換 Google Gemini API 或 OpenAI 相容 API；所有回覆一律強制清除 Markdown（禁 `**` 殘留）。
  6. **牙科急症護欄 + AI ↔ 真人接管**：觸發急症／客訴／轉真人／查無資料時升級「待真人處理」並**強制靜音 AI**，櫃檯於即時收件匣接手回覆後可一鍵交還 AI。
  7. **LINE / FB Messenger Webhook**：LINE 優先採用免費 `replyToken`（Reply API），逾時或真人回覆才用 Push API；預設 Fail-Closed（未設 Secret 拒絕請求）。
  8. **全站 RWD 響應式設計**：針對繁體中文閱讀優化字級（`xs=13.5px`, `sm=15px`），手機、平板、桌機皆完整支援。

---

## 2. 雙軌部署架構（重要！改後端務必兩邊同步）

本專案採**單一 React/Vite 前端**，同時支援兩套執行環境：

| 運行環境 | 用途 | 後端程式碼位置 | 資料庫 | 即時更新機制 | 網址 |
|---|---|---|---|---|---|
| **雲端展示版（Cloudflare Pages）** | 24 小時在線固定網址（本機關機也能開） | `frontend/functions/api/[[path]].ts`<br>`frontend/functions/_lib/*.ts` | Cloudflare D1（詳見本機 `wrangler.toml`） | 前端自動降級為 3 秒輪詢 | `https://<your-project>.pages.dev` |
| **本機 / 買斷交付版（Docker Compose）** | 整包一鍵交付給診所主機或 VPS | `backend/app/**/*.py` | PostgreSQL 16 (`pg_data`) | WebSocket (`/ws`) | `http://localhost:8090` |

> **接手鐵則**：凡新增／修改 API 路由、資料庫欄位、AI 邏輯或權限規則，**必須同時更新 `backend/app/`（Python FastAPI）與 `frontend/functions/`（TypeScript Cloudflare Pages Functions）**，並同步更新 `cloudflare/schema.sql` 與 `backend/app/main.py` 的輕量遷移。

---

## 3. 專案目錄與檔案地圖

```text
chat-robot/
├── HANDOFF.md                             # 本交接文件（每次改動必更新）
├── README.md                              # 專案簡介與快速啟動指引
├── docker-compose.yml                     # 一鍵啟動 db(pg16) + backend + web(port 8090) + 選配 cloudflared
├── .env.example                           # 環境變數範本（實際 .env 已在 .gitignore）
├── cloudflare/
│   └── schema.sql                         # Cloudflare D1 SQLite 完整 Schema
├── backend/                               # Python FastAPI 後端（Docker / 買斷版）
│   ├── Dockerfile
│   ├── requirements.txt                   # 注意 sqlalchemy 鎖 <2.1 以利相容
│   └── app/
│       ├── main.py                        # FastAPI 進入點、CORS、/ws、啟動自動輕量遷移、DEMO_MODE 控制 /docs
│       ├── config.py                      # pydantic-settings 環境設定
│       ├── database.py                    # SQLAlchemy Engine（支援 PostgreSQL / SQLite）
│       ├── models.py                      # User, AuditLog(含before/after), DynamicTable, DynamicRow, KnowledgeDoc, Conversation, Message, SystemSetting
│       ├── schemas.py                     # Pydantic Request/Response 定義
│       ├── security.py                    # scrypt 密碼雜湊、JWT、RBAC、log_audit(含 before_data/after_data)
│       ├── seed.py                        # 沐晴牙醫診所預設資料與預設系統設定
│       ├── ws.py                          # WebSocket 廣播管理器
│       ├── services/
│       │   ├── ai_engine.py               # 規則引擎 + Gemini/OpenAI 呼叫 + strip_markdown + 強制引用驗證 + 混合雙軌模式
│       │   ├── chat_service.py            # 統一收發與 AI↔真人狀態機（needs_human/human_active 強制靜音 AI）
│       │   └── channels.py                # LINE (HMAC + Reply/Push) & FB (HMAC + Send API)
│       └── routers/
│           ├── auth.py                    # 登入(IP限流5次/15分)、個人改名/改密碼、帳號 CRUD、稽核日誌查詢篩選
│           ├── tables.py                  # 動態表 CRUD（appointments 強制鎖定不可給 AI 讀）、CSV 匯出
│           ├── knowledge.py               # 知識庫 CRUD + .txt/.md 上傳
│           ├── conversations.py           # 總覽統計、收件匣、接手/交還AI/結案、模擬器發訊
│           ├── settings.py                # AI/回答邊界開關、LINE/FB 金鑰讀寫（回傳遮罩）
│           └── webhooks.py                # /api/webhooks/line, /api/webhooks/facebook（Fail-Closed）
└── frontend/                              # React 18 + Vite + TypeScript + Tailwind CSS
    ├── Dockerfile                         # Node 22 build -> Nginx 1.27 Alpine
    ├── nginx.conf                         # 反向代理 /api/ 與 /ws、HTTP 安全標頭、server_tokens off
    ├── wrangler.example.toml              # Cloudflare Pages + D1 範本（實際 wrangler.toml 已入 .gitignore）
    ├── tailwind.config.js                 # 放大版繁體中文舒適字級設定 (xs=13.5px, sm=15px)
    ├── public/_headers                    # Cloudflare Pages HTTP 安全標頭
    ├── functions/                         # Cloudflare Pages Functions（雲端版後端）
    │   ├── _lib/
    │   │   ├── types.ts                   # D1 / Pages Env 型別定義
    │   │   ├── crypto.ts                  # Web Crypto PBKDF2 / HMAC-SHA256 JWT / LINE & FB 簽章驗證
    │   │   ├── seed.ts                    # D1 首次啟動自動初始化（密碼由 Encrypted Secrets 注入）
    │   │   └── ai.ts                      # 與 backend/app/services/ai_engine.py 同步的 AI 引擎與護欄
    │   └── api/[[path]].ts                # 完整 REST API 路由（含 D1 登入防暴力破解與稽核前後快照）
    └── src/
        ├── App.tsx                        # 主殼層、RWD 行動版頂部列、WebSocket/輪詢切換、ProfileModal
        ├── types.ts                       # 前端 TypeScript 型別
        ├── api/client.ts                  # Fetch 封裝（自動帶 Bearer Token、401 自動登出）
        ├── context/AuthContext.tsx        # 登入狀態與 refreshUser
        ├── components/
        │   ├── Sidebar.tsx                # 桌機側邊欄 + 手機抽屜選單（拆分「帳號權限管理」與「安全稽核日誌」）
        │   ├── StatusBadge.tsx            # 對話狀態、渠道與角色徽章（防斷行）
        │   └── ProfileModal.tsx           # 所有角色自助修改顯示名稱與變更密碼彈窗
        └── pages/
            ├── LoginPage.tsx              # 登入頁（嚴禁放預設帳密或一鍵登入按鈕）
            ├── DashboardPage.tsx          # 營運總覽 KPI 與急症警示
            ├── InboxPage.tsx              # RWD 即時客服收件匣（手機列表↔對話切換）
            ├── SimulatorPage.tsx          # 雙視角病患互動模擬器（手機分頁切換）
            ├── TablesPage.tsx             # 類 Excel 可視化資料表 + 單表 AI 可讀開關
            ├── KnowledgePage.tsx          # 衛教知識庫管理
            ├── SettingsPage.tsx           # AI 模型、醫療安全護欄、強制引用驗證/混合雙軌開關、Webhook 設定
            ├── UsersPage.tsx              # 管理員帳號管理（新增、編輯、一鍵產生高強度密碼重設、停權）
            └── AuditLogsPage.tsx          # 安全稽核日誌（帳號/動作/日期篩選 + 變更前後紅綠雙欄對照）
```

---

## 4. 不可破壞的資安與業務紅線

1. **無公開註冊與零硬編碼帳密**：`LoginPage.tsx` 不可寫入預設帳密；所有測試帳號已換為高強度隨機密碼；Cloudflare 端以 Pages Encrypted Secrets（`JWT_SECRET`、`INIT_*_PASSWORD`）儲存。
2. **登入防暴力破解**：同一真實 IP（優先讀 `CF-Connecting-IP`）15 分鐘內失敗 5 次鎖定回傳 `429`。
3. **Webhook 預設 Fail-Closed**：未設定 `line_channel_secret` / `fb_app_secret` 時直接回 `503`，絕不接受未簽章請求。
4. **病患個資隔離**：`appointments`（預約與回電登記表）**強制鎖定 `ai_readable = false`**，雙端 API 皆拒絕將其開放給 AI 讀取（回傳 `400`）。
5. **AI 輸出純文字**：所有回覆（規則模式與外部 LLM）皆經過 `stripMarkdown` / `strip_markdown`，確保 LINE / FB 不出現 `**`、`###` 等殘留。
6. **稽核日誌遮罩**：寫入 `before_data` / `after_data` 時，密碼一律記為 `******`，API Key / Channel Secret 一律遮罩。
7. **轉真人靜音**：對話狀態為 `needs_human` 或 `human_active` 時，AI 必須保持靜音不搶話。

---

## 5. 本機開發環境與部署注意事項（Windows 避坑指南）

1. **Windows 應用程式控制原則（Smart App Control）**：
   - 本機 Windows 會封鎖 `frontend/node_modules/@rollup/rollup-win32-x64-msvc` 等未簽署原生 `.node` 檔，因此**不要在本機直接跑 `vite build`**，一律用 `node:22-alpine` Docker 容器編譯與部署；純 JS 的 TypeScript 型別檢查可直接在本機跑。
2. **Port 佔用避讓**：
   - 本機 Docker 已有其他 Laravel 專案佔用 `8080`、`8000`、`5173`，**本專案固定使用 `8090`**（已設定於 `docker-compose.yml`）。
3. **常用驗證與部署指令（於專案根目錄執行）**：
   - **TypeScript 嚴格檢查（前端 + Cloudflare Functions）**：
     ```powershell
     node frontend\node_modules\typescript\bin\tsc -b frontend
     node frontend\node_modules\typescript\bin\tsc --noEmit --target ES2022 --lib ES2022,DOM --module ESNext --moduleResolution bundler --strict "frontend\functions\api\[[path]].ts"
     ```
   - **重建並啟動本機 Docker 版（`http://localhost:8090`）**：
     ```powershell
     docker compose up -d --build
     ```
   - **編譯並部署至 Cloudflare Pages（需先由 `wrangler.example.toml` 建立本機 `wrangler.toml`，且 `.env` 含 `CLOUDFLARE_API_TOKEN` 與 `CLOUDFLARE_ACCOUNT_ID`）**：
     ```powershell
     docker run --rm --env-file .env -v "${PWD}/frontend:/src:ro" node:22-alpine sh -c "mkdir -p /work && cp -r /src/package.json /src/index.html /src/vite.config.ts /src/tsconfig.json /src/tailwind.config.js /src/postcss.config.js /src/wrangler.toml /src/src /src/public /src/functions /work/ && cd /work && npm install --no-audit --no-fund && npm run build && npx --yes wrangler pages deploy dist --project-name <your-project> --branch main --commit-dirty=true"
     ```
   - **D1 結構異動提醒**：若新增欄位或資料表，除更新 `cloudflare/schema.sql` 外，需透過 Cloudflare D1 Query API 或 `wrangler d1 execute <your-d1-db> --remote` 遷移既有遠端資料庫（D1 UUID 存於不入版控的本機 `frontend/wrangler.toml`）。

---

## 6. 變更與交接紀錄（Changelog）

### v1.9 — 2026-12-21｜README 定位調整為跨領域智能客服與收單中台
- **改動項目**：移除 `README.md` 中的「買斷」字眼，重新撰寫專案簡介為「降低第一線人力負載、優化顧客溝通與訂單／預約流程的跨領域智能客服中台」，並明確說明牙醫診所僅為內建示範應用之一；同步補齊近期新增之 RWD、稽核前後對照、回答邊界開關與 LINE 體驗優化說明。
- **異動檔案**：`README.md`、`HANDOFF.md`。

### v1.8 — 2026-12-16｜自動抓取 LINE 暱稱 & 貼圖／圖片／語音非文字友善提示
- **改動項目**：
  1. **LINE Profile API 自動抓暱稱**：首次收到真實 LINE 使用者（或原名稱為 `LINE 病患 (...)`）訊息時，自動呼叫 `GET https://api.line.me/v2/bot/profile/{userId}` 寫入真實顯示名稱，並於失敗時優雅降級不影響主流程。
  2. **非文字訊息友善引導（LINE + FB 雙平台）**：支援處理 `sticker`、`image`、`video`、`audio`、`file`、`location` 訊息，於收件匣清楚標註（如 `【傳送了一張貼圖】`、`【傳送了一張圖片】`）；AI 服務中時透過免費 `replyToken` 回覆醫療安全純文字引導（圖片／影片特別提醒口腔患部照宜由專業人員確認），真人接管中則維持靜音。
- **異動檔案**：`backend/app/services/channels.py`、`backend/app/services/chat_service.py`、`backend/app/routers/webhooks.py`、`frontend/functions/api/[[path]].ts`、`HANDOFF.md`。

### v1.7 — 2026-12-08｜GitHub 開源／備份上架前資安脫敏與 Ignore 強化
- **改動項目**：
  1. 將含真實 D1 `database_id` 的 `frontend/wrangler.toml` 加入 `.gitignore`，新增脫敏範本 `frontend/wrangler.example.toml`。
  2. 移除 `backend/app/seed.py`、`config.py`、`docker-compose.yml` 與 `README.md` 內所有寫死預設密碼，全面改由環境變數 `INIT_*_PASSWORD` 與隨機備援取代。
  3. 脫敏 `HANDOFF.md` 中的個人公開展示網址與 D1 名稱，並強化 `.gitignore` 防止 `.env.*`、本機 DB 與建置快取入庫。
- **異動檔案**：`.gitignore`、`.env.example`、`frontend/wrangler.example.toml`、`docker-compose.yml`、`backend/app/{config.py,seed.py}`、`README.md`、`HANDOFF.md`。

### v1.6 — 2026-12-07｜建立標準交接文件
- **改動項目**：建立 `HANDOFF.md` 並在 `README.md` 加上接手指引。
- **異動檔案**：`HANDOFF.md`、`README.md`。
- **備註**：之後所有改動均須追加本節紀錄。

### v1.5 — 2026-12-07｜全站繁中閱讀字級放大與排版微調
- **改動項目**：提升全站字體階梯（`xs: 13.5px`, `sm: 15px`, `base: 16.5px`, `xl: 22px`）與行高字距；側邊欄放寬至 `272px`、收件匣放寬至 `340px`，徽章與按鈕全面防斷行，確保 RWD 不跑版。
- **異動檔案**：`frontend/tailwind.config.js`、`frontend/src/index.css`、`frontend/src/components/StatusBadge.tsx`、`frontend/src/components/Sidebar.tsx`、`frontend/src/pages/InboxPage.tsx`、`frontend/src/pages/SimulatorPage.tsx`、`frontend/src/pages/TablesPage.tsx`、`frontend/src/pages/KnowledgePage.tsx`、`frontend/src/pages/AuditLogsPage.tsx`、`frontend/src/pages/UsersPage.tsx`、`frontend/src/pages/SettingsPage.tsx`。
- **部署與驗證**：`tsc -b` 通過；已同步部署至 Cloudflare Pages 雲端版與本機 Docker。

### v1.4 — 2026-12-07｜拆分「帳號權限管理」與「安全稽核日誌」、加入變更前後對照與篩選器
- **改動項目**：
  1. 資料庫 `audit_logs` 新增 `before_data`、`after_data` 欄位（已遷移遠端 D1，FastAPI 啟動自動遷移 Postgres/SQLite）。
  2. 雙後端所有帳號／資料表／知識庫／設定／對話接管異動皆記錄變更前後快照（密碼與金鑰自動遮罩）；`/api/auth/audit-logs` 新增 `username`、`action`、`date_from`、`date_to` 篩選參數。
  3. 前端側邊欄拆為獨立「帳號權限管理」與「安全稽核日誌」兩頁；新增 `AuditLogsPage.tsx` 具帳號／動作／日期篩選與紅綠高亮雙欄對照（手機版上下堆疊）。
- **異動檔案**：`backend/app/models.py`、`backend/app/schemas.py`、`backend/app/security.py`、`backend/app/main.py`、`backend/app/routers/{auth,tables,knowledge,settings,conversations}.py`、`cloudflare/schema.sql`、`frontend/functions/api/[[path]].ts`、`frontend/src/types.ts`、`frontend/src/components/Sidebar.tsx`、`frontend/src/App.tsx`、`frontend/src/pages/UsersPage.tsx`、`frontend/src/pages/AuditLogsPage.tsx`。
- **部署與驗證**：遠端 D1 遷移成功；線上實測修改醫師門診表產生精準 `before_data`/`after_data`，且帳號與日期區間篩選皆通過。

### v1.3 — 2026-12-07｜管理員可勾選醫療回答邊界護欄 & 單表 AI 可讀開關
- **改動項目**：
  1. 新增 `strict_citation_gate`（強制引用驗證，無法提供合法 `[ROW-...]`/`[DOC-...]` 編號則攔截轉真人）與 `hybrid_hard_data_mode`（排班與費用硬數據直出原話不經 LLM 改寫），於「AI 與渠道設定」提供管理員勾選開關。
  2. 於「可視化資料表」提供管理員點擊切換單張表 `ai_readable`，並於雙後端強制鎖定 `appointments` 不可開放 AI 讀取。
- **異動檔案**：`backend/app/{schemas,seed}.py`、`backend/app/services/ai_engine.py`、`backend/app/routers/tables.py`、`frontend/functions/_lib/{seed,ai}.ts`、`frontend/functions/api/[[path]].ts`、`frontend/src/pages/{SettingsPage,TablesPage}.tsx`。
- **部署與驗證**：已部署並線上驗證開關讀寫持久化與 `appointments` 個資鎖定回傳 `400`。

### v1.2 — 2026-12-06｜移除機器人回覆 Markdown 語法殘留
- **改動項目**：清除內建回覆所有 `**` 語法，於雙後端加入 `stripMarkdown`／`strip_markdown` 過濾層，並在預設 System Prompt 禁止輸出 Markdown。
- **異動檔案**：`backend/app/{seed.py,services/ai_engine.py}`、`frontend/functions/_lib/{seed.ts,ai.ts}`。
- **部署與驗證**：線上實測排班、費用 FAQ 與預約引導皆為純文字零殘留。

### v1.1 — 2026-12-06｜全站 RWD 響應式改版 + 帳號自助改名改密碼 & 管理員重設密碼
- **改動項目**：新增 `PATCH /api/auth/me` 與 `POST /api/auth/change-password`；新增 `ProfileModal.tsx`；強化 `UsersPage.tsx` 編輯帳號與一鍵產生高強度隨機密碼重設；全站改為手機抽屜選單、收件匣列表↔對話切換、模擬器手機雙分頁。
- **異動檔案**：`backend/app/{schemas.py,routers/auth.py}`、`frontend/functions/api/[[path]].ts`、`frontend/src/{App.tsx,context/AuthContext.tsx,components/Sidebar.tsx,components/ProfileModal.tsx,pages/*.tsx}`。
- **部署與驗證**：線上實測自助改名、錯誤舊密碼 `400` 攔截、自行改密碼與管理員重設密碼皆通過。

### v1.0 — 2026-12-06｜初版 MVP 建置、資安強化與 Cloudflare Pages + D1 上線
- **改動項目**：建立完整 FastAPI + PostgreSQL + React/Vite 牙醫智能客服中台與 Docker Compose（Port `8090`）；完成資安強化（移除預設登入帳密、關閉生產 `/docs`、登入 IP 限流、Webhook Fail-Closed、Nginx/`_headers` 安全標頭、強隨機密碼輪換）；建立 Cloudflare Pages + Pages Functions + D1 雲端版並部署上線。
