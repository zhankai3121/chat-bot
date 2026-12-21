# DentFlow AI — 跨領域智能客服與預約收單中台

> **交接與接手指引**：任何新接手的 AI 模型或開發者，請先閱讀 [HANDOFF.md](./HANDOFF.md) 以掌握雙軌架構、資安紅線、本機避坑事項與完整變更紀錄。

這是一套致力於**降低第一線人力負載、優化顧客溝通效率與標準化訂單／預約流程**的全自主智能客服機器人中台。透過高度彈性的「**可視化資料表＋知識庫＋可抽換 AI 引擎＋真人無縫接管**」架構，第一線團隊能將重複性高的問答、報價查詢與表單收集交由機器人即時處理，把寶貴人力專注在真正需要專人判斷與高價值的服務上。

本系統**不限產業與應用領域**——目前內建的「**牙醫診所排班與預約**」僅為其中一個示範應用情境；只要透過後台調整資料表結構、知識文件與安全規則，即可快速套用於**電商售前售後、餐飲與旅宿訂位、美容美業預約、補教課程諮詢、各科診所或企業內部服務台**等多元場景。

---

## 核心功能亮點

1. **可視化資料表（類 Excel 編輯，改完即刻同步 AI）**
   - 非技術人員可直接在網頁維護商品／服務價目、班表、FAQ 與訂單／預約登記表，並支援自由建立自訂資料表、單表 AI 可讀權限開關與 CSV 匯出。
   - 內建「牙醫診所」範例範本作為開箱展示（醫師排班、診療項目、FAQ、預約登記），可依業務需求任意替換。
2. **多輪對話收單與預約資訊收集**
   - 機器人會自然引導顧客提供必要聯絡與需求欄位（例如項目、時段、姓名、電話等），整理完成後自動寫入後台登記表供專人核對確認，大幅減少來回私訊漏單與人工謄寫錯誤。
3. **安全護欄、可控回答邊界 & AI ↔ 真人無縫接管**
   - 支援管理員自訂**高優先警示關鍵字**、**轉真人關鍵字**、**查無依據自動轉真人**、**強制引用驗證（Grounded Citation Gate）**與**混合雙軌模式（敏感硬數據直出資料庫原話）**。
   - 一旦轉入真人處理，**AI 強制靜音不搶話**；客服人員透過即時收件匣接手回覆後，可一鍵結案或交還 AI 繼續服務。
4. **多渠道整合（LINE / FB Messenger）與貼心互動**
   - 支援 **LINE 官方帳號**（優先使用免費 `replyToken` Reply API 節省訊息費、自動抓取 LINE 暱稱）與 **Facebook 粉專 Messenger**，並對貼圖／圖片／語音／檔案提供友善純文字引導（嚴格過濾 Markdown 避免通訊軟體出現 `**` 殘留）。
5. **可抽換 AI 核心（零綁定、免 Key 亦可運作）**
   - 內建免 API Key 規則引擎（無額外 AI 月費即可運作），後台亦支援隨時切換 **Google Gemini API** 或 **OpenAI 相容 API（OpenAI / DeepSeek / Ollama）**。
6. **企業級認證授權（RBAC）、全站 RWD 與變更前後稽核日誌**
   - 關閉公開註冊，支援 `admin`／`editor`／`agent` 三級權限、每帳號自助改名與變更密碼、管理員一鍵產生高強度隨機密碼重設、登入防暴力破解限流。
   - 獨立的**安全稽核日誌**頁面完整記錄關鍵操作的**變更前／變更後實際資料對照**（敏感金鑰自動遮罩），並支援依日期區間、操作帳號與動作類別篩選；全站支援手機／平板／桌機 RWD 響應式介面。

---

## 初始帳號與密碼設定（安全機制）

本系統不開放公開註冊，亦不在原始碼中寫死預設密碼。首次啟動前請複製 `.env.example` 為 `.env`，並設定以下環境變數（或於 Cloudflare Pages 設定 Encrypted Secrets）：

- `SECRET_KEY`（或 Cloudflare 端 `JWT_SECRET`）：64 字元以上隨機金鑰
- `INIT_ADMIN_PASSWORD`：系統管理員（`admin`）初始密碼
- `INIT_EDITOR_PASSWORD`：資料維護人員（`editor`）初始密碼
- `INIT_AGENT_PASSWORD`：一線客服人員（`agent`）初始密碼

> 若部署至 Cloudflare Pages，另需將 `frontend/wrangler.example.toml` 複製為 `frontend/wrangler.toml` 並填入你自己的 D1 `database_id`（`wrangler.toml` 已加入 `.gitignore` 避免外洩）。

---

## 一鍵部署（Docker Compose）

```bash
cp .env.example .env
docker compose up -d --build
```

啟動後開啟瀏覽器前往：`http://localhost:8090`

---

## 透過 Cloudflare Tunnel 公開上線（自動 HTTPS，可接 LINE / FB Webhook）

### 方式 A：綁定你自己的 Cloudflare 網域（固定網址）
1. 登入 [Cloudflare Zero Trust](https://one.dash.cloudflare.com/) → **Networks** → **Tunnels** → 建立新 Tunnel（選 `Cloudflared`）。
2. 複製 Tunnel Token，貼到專案根目錄 `.env` 的 `CF_TUNNEL_TOKEN=`。
3. 在該 Tunnel 的 **Public Hostname** 新增子網域，Service 設為 **`HTTP`**、URL 填 **`web:80`**。
4. 啟動 Tunnel 容器：
   ```powershell
   docker compose --profile tunnel up -d
   ```

### 方式 B：免設定快速產生臨時 HTTPS 測試網址（Quick Tunnel）
不需先申請 Token，立即產生一組 `https://xxxx.trycloudflare.com` 網址：
```powershell
docker compose --profile quick-tunnel up -d
docker compose logs cloudflared-quick
```

---

## 本機開發啟動（免 Docker）

### 1. 啟動後端（FastAPI，預設使用 SQLite 免裝資料庫）
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

### 2. 啟動前端（React + Vite）
```powershell
cd frontend
npm install
npm run dev
```

啟動後開啟瀏覽器前往：`http://localhost:5173`
