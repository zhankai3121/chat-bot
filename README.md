# DentFlow AI — 牙醫診所智能客服與預約中台（MVP 雛型）

> **交接與接手指引**：任何新接手的 AI 模型或開發者，請先閱讀 [HANDOFF.md](./HANDOFF.md) 以掌握雙軌架構、資安紅線、本機避坑事項與完整變更紀錄。

專為**牙醫診所買斷交付**設計的全自主智能客服中台（100% 商業清白、無 Source-Available/Fair-Code 版權地雷），整合 **LINE / FB Webhook、可抽換 AI 模型、醫療安全轉真人護欄、多輪預約資訊收集、類 Excel 可視化資料表與 RBAC 權限管理**。

## 核心功能亮點

1. **認證授權（RBAC，不開放公開註冊）**
   - 支援 `admin`（院長/系統管理）、`editor`（行政資料維護）、`agent`（櫃檯客服）三級權限。
   - 所有登入與資料異動皆寫入安全稽核日誌（Audit Logs）。
2. **可視化資料表（修改即刻同步 AI）**
   - 內建牙醫四大範本：`醫師門診與排班表`、`診療與自費項目表`、`常見問題 FAQ`、`預約與回電登記表`，並支援管理員自由新增自訂資料表與匯出 CSV。
3. **牙科醫療安全護欄 & AI ↔ 真人接管**
   - 偵測流血、臉腫、劇痛、客訴或查無依據時，自動升級為「待真人處理」並**強制靜音 AI**；櫃檯接手回覆後，可一鍵交還 AI。
4. **多輪預約資訊收集**
   - AI 自動引導病患提供看診項目、偏好時段/醫師、初複診、姓名與電話，寫入後台「預約與回電登記表（待櫃檯確認）」。
5. **可抽換 AI 引擎 & LINE 免費 Reply API**
   - 預設內建離線模擬引擎（免 API Key 即可完整 Demo 查資料表與預約），後台可隨時切換 **Google Gemini API** 或 **OpenAI 相容 API（OpenAI / DeepSeek / Ollama）**。
   - LINE Webhook 優先採用免費 `replyToken` 回覆，節省診所官方帳號訊息月費。

## 初始帳號與密碼設定（安全機制）

本系統不開放公開註冊，亦不在原始碼中寫死預設密碼。首次啟動前請複製 `.env.example` 為 `.env`，並設定以下環境變數（或於 Cloudflare Pages 設定 Encrypted Secrets）：

- `SECRET_KEY`（或 Cloudflare 端 `JWT_SECRET`）：64 字元以上隨機金鑰
- `INIT_ADMIN_PASSWORD`：院長／管理員（`admin`）初始密碼
- `INIT_EDITOR_PASSWORD`：行政維護（`editor`）初始密碼
- `INIT_AGENT_PASSWORD`：櫃檯客服（`agent`）初始密碼

> 若部署至 Cloudflare Pages，另需將 `frontend/wrangler.example.toml` 複製為 `frontend/wrangler.toml` 並填入你自己的 D1 `database_id`（`wrangler.toml` 已加入 `.gitignore` 避免外洩）。

## 一鍵部署（Docker Compose）

```bash
cp .env.example .env
docker compose up -d --build
```

啟動後開啟瀏覽器前往：`http://localhost:8090`

## 透過 Cloudflare Tunnel 公開上線（自動 HTTPS，可接 LINE / FB Webhook）

### 方式 A：綁定你自己的 Cloudflare 網域（正式 / 固定網址）
1. 登入 [Cloudflare Zero Trust](https://one.dash.cloudflare.com/) → **Networks** → **Tunnels** → 建立新 Tunnel（選 `Cloudflared`）。
2. 複製 Tunnel Token，貼到專案根目錄 `.env` 的 `CF_TUNNEL_TOKEN=`。
3. 在該 Tunnel 的 **Public Hostname** 新增子網域（例如 `dental.yourdomain.com`），Service 設為 **`HTTP`**、URL 填 **`web:80`**。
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
