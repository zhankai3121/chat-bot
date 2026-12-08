import secrets
from sqlalchemy.orm import Session

from app.config import settings
from app.models import (
    Conversation,
    DynamicRow,
    DynamicTable,
    KnowledgeDoc,
    Message,
    SystemSetting,
    User,
)
from app.security import hash_password

DEFAULT_AI_SETTINGS = {
    "provider": "demo",
    "clinic_name": "沐晴牙醫診所",
    "clinic_phone": "02-2771-8899",
    "clinic_address": "台北市大安區忠孝東路四段128號3樓（捷運忠孝敦化站3號出口步行2分鐘）",
    "system_prompt": (
        "你是沐晴牙醫診所的智能客服助理。請使用親切、專業的台灣繁體中文回答病患問題。\n"
        "【嚴格醫療安全規範】\n"
        "1. 只能依據診所提供的「資料表」與「衛教知識庫」內容回答，嚴禁自行捏造價格、醫師班表或療程效果。\n"
        "2. 絕對不可代替醫師進行醫療診斷、開立處方或保證療效；自費項目須強調實際費用以醫師現場評估為準。\n"
        "3. 若病患提及術後持續出血、劇烈疼痛、臉部腫脹、發燒、過敏、投訴或要求找真人/櫃檯，必須立即轉接櫃檯真人。\n"
        "4. 若病患想預約看診，請依序收集：姓名、聯絡電話、初診/複診、看診項目/症狀簡述、偏好時段或醫師，並告知將由櫃檯確認後才算完成掛號。\n"
        "5. 請一律使用純文字回覆，嚴禁使用任何 Markdown 語法（如 **粗體**、### 標題、反引號等），可使用【】與換行分段排版。"
    ),
    "gemini_api_key": "",
    "gemini_model": "gemini-2.5-flash",
    "openai_base_url": "https://api.openai.com/v1",
    "openai_api_key": "",
    "openai_model": "gpt-4o-mini",
    "urgent_keywords": [
        "流血",
        "出血",
        "止不住血",
        "劇痛",
        "痛到睡不著",
        "臉腫",
        "腫起來",
        "發燒",
        "呼吸困難",
        "過敏",
        "急診",
        "化膿",
    ],
    "handoff_keywords": [
        "找真人",
        "轉真人",
        "找櫃檯",
        "轉櫃檯",
        "人工客服",
        "客訴",
        "投訴",
        "改時間",
        "取消預約",
        "找護理師",
    ],
    "handoff_on_unknown": True,
    "strict_citation_gate": True,
    "hybrid_hard_data_mode": True,
}

DEFAULT_CHANNEL_SETTINGS = {
    "line_channel_secret": "",
    "line_channel_access_token": "",
    "fb_verify_token": "dentflow_fb_verify_2026",
    "fb_app_secret": "",
    "fb_page_access_token": "",
}


def seed_initial_data(db: Session) -> None:
    # 1. Seed default RBAC users (passwords read from env or randomly generated; never hardcoded)
    if db.query(User).count() == 0:
        admin_pw = settings.INIT_ADMIN_PASSWORD or secrets.token_urlsafe(12)
        editor_pw = settings.INIT_EDITOR_PASSWORD or secrets.token_urlsafe(12)
        agent_pw = settings.INIT_AGENT_PASSWORD or secrets.token_urlsafe(12)
        users = [
            User(
                username="admin",
                display_name="林院長（系統管理員）",
                role="admin",
                password_hash=hash_password(admin_pw),
                is_active=True,
            ),
            User(
                username="editor",
                display_name="陳行政（資料維護）",
                role="editor",
                password_hash=hash_password(editor_pw),
                is_active=True,
            ),
            User(
                username="agent",
                display_name="張護理師（櫃檯客服）",
                role="agent",
                password_hash=hash_password(agent_pw),
                is_active=True,
            ),
        ]
        db.add_all(users)
        db.commit()

    # 2. Seed System Settings
    if not db.query(SystemSetting).filter(SystemSetting.key == "ai_settings").first():
        db.add(SystemSetting(key="ai_settings", value=DEFAULT_AI_SETTINGS))
    if not db.query(SystemSetting).filter(SystemSetting.key == "channel_settings").first():
        db.add(SystemSetting(key="channel_settings", value=DEFAULT_CHANNEL_SETTINGS))
    db.commit()

    # 3. Seed Dental Dynamic Tables
    if db.query(DynamicTable).count() == 0:
        t_doctors = DynamicTable(
            slug="doctors_schedule",
            name="醫師門診與排班表",
            description="即時維護醫師看診時段、專長與休診/代診異動，修改後 AI 立即同步回答。",
            is_system=True,
            ai_readable=True,
            columns_schema=[
                {"key": "doctor_name", "label": "醫師姓名", "type": "text", "required": True},
                {"key": "specialty", "label": "專長項目", "type": "text", "required": True},
                {"key": "schedule", "label": "看診時段", "type": "text", "required": True},
                {"key": "status", "label": "出診狀態", "type": "select", "options": ["正常看診", "本週休診", "僅接受預約"], "required": True},
                {"key": "note", "label": "異動備註", "type": "text", "required": False},
            ],
        )
        t_treatments = DynamicTable(
            slug="treatments",
            name="診療與自費項目表",
            description="維護洗牙、補牙、植牙、矯正等療程說明與收費政策。",
            is_system=True,
            ai_readable=True,
            columns_schema=[
                {"key": "item_name", "label": "診療項目", "type": "text", "required": True},
                {"key": "category", "label": "健保/自費", "type": "select", "options": ["健保給付", "自費療程", "健保/自費皆有"], "required": True},
                {"key": "fee_info", "label": "費用說明", "type": "text", "required": True},
                {"key": "duration", "label": "預估時間", "type": "text", "required": False},
                {"key": "description", "label": "療程說明與注意事項", "type": "textarea", "required": False},
            ],
        )
        t_faq = DynamicTable(
            slug="clinic_faq",
            name="常見問題 FAQ",
            description="櫃檯最常被問到的初診須知、交通停車、掛號費與保險收據等標準回覆。",
            is_system=True,
            ai_readable=True,
            columns_schema=[
                {"key": "category", "label": "分類", "type": "select", "options": ["掛號與費用", "交通與停車", "診療與衛教", "其他"], "required": True},
                {"key": "question", "label": "常見問題", "type": "text", "required": True},
                {"key": "answer", "label": "標準回覆內容", "type": "textarea", "required": True},
                {"key": "keywords", "label": "檢索關鍵字", "type": "text", "required": False},
            ],
        )
        t_appointments = DynamicTable(
            slug="appointments",
            name="預約與回電登記表",
            description="由 AI 自動收集病患預約資訊後寫入，供櫃檯核對 HIS 並聯絡確認。",
            is_system=True,
            ai_readable=False,
            columns_schema=[
                {"key": "patient_name", "label": "病患姓名", "type": "text", "required": True},
                {"key": "phone", "label": "聯絡電話", "type": "phone", "required": True},
                {"key": "visit_type", "label": "初診/複診", "type": "select", "options": ["初診", "複診"], "required": True},
                {"key": "treatment", "label": "看診項目/症狀", "type": "text", "required": True},
                {"key": "preferred_time", "label": "偏好醫師與時段", "type": "text", "required": True},
                {"key": "channel", "label": "來源渠道", "type": "select", "options": ["LINE", "FB 粉專", "網頁模擬", "櫃檯手動"], "required": True},
                {"key": "confirm_status", "label": "櫃檯確認狀態", "type": "select", "options": ["待櫃檯確認", "已確認掛號", "已聯絡改期", "已取消"], "required": True},
                {"key": "note", "label": "櫃檯備註", "type": "text", "required": False},
            ],
        )
        db.add_all([t_doctors, t_treatments, t_faq, t_appointments])
        db.flush()

        # Seed rows: Doctors
        for row in [
            {
                "doctor_name": "林柏宇 院長",
                "specialty": "微創植牙、全口重建、複雜智齒拔除",
                "schedule": "週一、週三、週五 早診(09:30-12:30) / 午診(14:00-17:30)",
                "status": "正常看診",
                "note": "植牙評估建議提前預約",
            },
            {
                "doctor_name": "蘇雅婷 醫師",
                "specialty": "隱形矯正（隱適美）、兒童牙科、美學貼片",
                "schedule": "週二、週四 午診(14:00-17:30) / 晚診(18:30-21:00)；週六早診",
                "status": "正常看診",
                "note": "週六門診名額較緊，建議提早一週預約",
            },
            {
                "doctor_name": "陳冠廷 醫師",
                "specialty": "一般牙科、顯微根管治療、洗牙與牙周照護",
                "schedule": "週一至週五 晚診(18:30-21:00)；週六午診(14:00-17:30)",
                "status": "正常看診",
                "note": "本週四晚診進修休診，由蘇醫師代診",
            },
        ]:
            db.add(DynamicRow(table_id=t_doctors.id, data=row))

        # Seed rows: Treatments
        for row in [
            {
                "item_name": "健保洗牙與口腔檢查",
                "category": "健保給付",
                "fee_info": "健保掛號費 200 元（滿 13 歲每半年可享一次健保洗牙）",
                "duration": "約 30 分鐘",
                "description": "含全口超音波洗牙、牙周檢查與蛀牙篩檢，請攜帶健保卡。",
            },
            {
                "item_name": "一般補牙 / 蛀牙治療",
                "category": "健保給付",
                "fee_info": "健保掛號費 200 元（若蛀牙範圍較大需陶瓷嵌體則屬自費，現場說明）",
                "duration": "約 30-45 分鐘",
                "description": "依蛀牙深度以樹脂填補，醫師會先拍攝 X 光確認牙神經狀況。",
            },
            {
                "item_name": "隱形矯正（隱適美）諮詢",
                "category": "自費療程",
                "fee_info": "首次口掃諮詢費 1,000 元（確定療程可全額折抵）；整體療程費用須由醫師口掃評估後報價",
                "duration": "約 45-60 分鐘",
                "description": "包含 3D 數位口內掃描與初步矯正計畫說明，由蘇雅婷醫師親自評估。",
            },
            {
                "item_name": "人工植牙評估",
                "category": "自費療程",
                "fee_info": "含 3D 電腦斷層評估，實際植牙費用依骨質條件與植體品牌由院長現場評估報價",
                "duration": "約 45 分鐘",
                "description": "評估缺牙區齒槽骨厚度、是否需補骨粉，並提供完整治療期程說明。",
            },
            {
                "item_name": "智齒拔除（含水平阻生智齒）",
                "category": "健保/自費皆有",
                "fee_info": "單純拔牙屬健保給付（掛號費 200 元）；膠原蛋白等輔助敷料為自費選配",
                "duration": "約 30-60 分鐘",
                "description": "複雜水平智齒建議預約林柏宇院長門診，術前會先拍全口 X 光評估神經位置。",
            },
        ]:
            db.add(DynamicRow(table_id=t_treatments.id, data=row))

        # Seed rows: FAQ
        for row in [
            {
                "category": "掛號與費用",
                "question": "初診需要帶什麼？掛號費多少？",
                "answer": "初診請攜帶【健保卡】與【身分證】（兒童請帶戶口名簿或健保卡），並建議提前 10 分鐘到診所填寫初診資料表。一般健保門診掛號費為 200 元（無額外部分負擔）。",
                "keywords": "初診,健保卡,掛號費,帶什麼,費用",
            },
            {
                "category": "交通與停車",
                "question": "診所地址在哪裡？附近好停車嗎？",
                "answer": "沐晴牙醫診所位於台北市大安區忠孝東路四段128號3樓（捷運忠孝敦化站3號出口步行2分鐘）。開車可停放於斜對面「敦南地下停車場」或後方嘟嘟房停車場，步行約3分鐘。",
                "keywords": "地址,停車,捷運,交通,怎麼去,在哪",
            },
            {
                "category": "掛號與費用",
                "question": "營業時間與休診日是什麼時候？",
                "answer": "看診時間為週一至週五 09:30-12:30、14:00-17:30、18:30-21:00；週六 09:30-12:30、14:00-17:30；週日及國定假日固定休診。",
                "keywords": "營業時間,看診時間,幾點開,休診,週日,週六",
            },
            {
                "category": "其他",
                "question": "可以用刷卡或 LINE Pay 嗎？",
                "answer": "可以！本診所支援現金、信用卡（VISA/Master/JCB）、Apple Pay 與 LINE Pay，自費療程亦可提供分期方案說明。",
                "keywords": "刷卡,付款,LINE Pay,現金,分期",
            },
        ]:
            db.add(DynamicRow(table_id=t_faq.id, data=row))

        # Seed rows: Appointments
        for row in [
            {
                "patient_name": "李佳穎",
                "phone": "0912-345-678",
                "visit_type": "初診",
                "treatment": "健保洗牙與右側後牙偶爾敏感檢查",
                "preferred_time": "本週五晚診（陳冠廷醫師）",
                "channel": "LINE",
                "confirm_status": "待櫃檯確認",
                "note": "AI 收集完成，待櫃檯致電確認時段",
            },
            {
                "patient_name": "張志豪",
                "phone": "0988-221-456",
                "visit_type": "複診",
                "treatment": "隱形矯正（隱適美）口掃評估",
                "preferred_time": "下週二晚診（蘇雅婷醫師）",
                "channel": "FB 粉專",
                "confirm_status": "已確認掛號",
                "note": "已登錄 HIS 並傳送提醒",
            },
        ]:
            db.add(DynamicRow(table_id=t_appointments.id, data=row))

        db.commit()

    # 4. Seed Knowledge Base Docs
    if db.query(KnowledgeDoc).count() == 0:
        docs = [
            KnowledgeDoc(
                title="拔牙與植牙術後照護須知",
                category="術後衛教",
                content=(
                    "1. 咬緊紗布 40-60 分鐘止血，期間口水請直接吞嚥，切勿用力吐口水或使用吸管，以免血塊脫落造成再次出血。\n"
                    "2. 術後 48 小時內可間歇冰敷臉頰（冰敷 15 分鐘、休息 15 分鐘）減緩腫脹；48 小時後改為溫熱敷。\n"
                    "3. 請按醫師指示按時服用消炎止痛藥與抗生素，切勿自行停藥。\n"
                    "4. 術後一週內避免吸菸、飲酒、食用過熱或辛辣刺激食物，刷牙時避開傷口並保持口腔清潔。\n"
                    "5. 若出現紗布咬滿 2 小時仍大量鮮血不止、劇烈疼痛吃藥無法緩解、發燒或臉部嚴重腫大，請立即聯繫診所或前往急診。"
                ),
            ),
            KnowledgeDoc(
                title="兒童塗氟與健保牙科補助說明",
                category="健保衛教",
                content=(
                    "1. 未滿 6 歲兒童每半年可享一次健保免費塗氟，請攜帶健保卡與兒童健康手冊。\n"
                    "2. 國小一至六年級學童享有第一大臼齒「窩溝封填」健保補助，有助預防臼齒蛀牙。\n"
                    "3. 孕婦每 90 天可享一次健保洗牙與牙周照護，建議懷孕中期安排檢查。\n"
                    "4. 本診所蘇雅婷醫師專精兒童牙科，看診溫柔耐心，歡迎提前預約。"
                ),
            ),
            KnowledgeDoc(
                title="隱形矯正（隱適美）常見問答與流程",
                category="療程衛教",
                content=(
                    "1. 流程：初診口內掃描與 X 光檢查 → 醫師製作 3D 模擬動畫（ClinCheck）→ 討論確認後客製牙套 → 每 6-8 週回診追蹤一次。\n"
                    "2. 配戴時間：每日需配戴 20-22 小時，僅進食與刷牙時取下，清潔容易且外觀自然。\n"
                    "3. 療程時間依齒列複雜度約 1 年至 2 年半不等，實際費用與期程需由醫師現場評估報價。"
                ),
            ),
        ]
        db.add_all(docs)
        db.commit()

    # 5. Seed Sample Conversations so Inbox immediately shows realistic workflow
    if db.query(Conversation).count() == 0:
        c1 = Conversation(
            channel="line",
            external_user_id="U_demo_line_001",
            patient_name="李佳穎",
            status="ai_active",
            priority="normal",
            unread_count=0,
            last_message_preview="已幫您登記預約資料！櫃檯人員核對門診空檔後將與您聯繫確認。",
        )
        c2 = Conversation(
            channel="facebook",
            external_user_id="FB_demo_002",
            patient_name="陳建宏",
            status="needs_human",
            priority="urgent",
            handoff_reason="觸發牙科急症安全護欄（關鍵字：流血、臉腫）",
            unread_count=1,
            last_message_preview="我昨天下午拔完右下智齒，今天早上起來傷口還在流血而且臉腫很大",
        )
        db.add_all([c1, c2])
        db.flush()

        db.add_all([
            Message(
                conversation_id=c1.id,
                sender_type="patient",
                sender_name="李佳穎",
                content="請問洗牙要多少錢？初診要帶什麼？",
            ),
            Message(
                conversation_id=c1.id,
                sender_type="ai",
                sender_name="沐晴 AI 助理",
                content=(
                    "您好！健保洗牙與口腔檢查屬於健保給付項目，掛號費為 200 元（滿 13 歲每半年可享一次健保洗牙，約 30 分鐘）。\n"
                    "初診請攜帶【健保卡】與【身分證】，並建議提前 10 分鐘到診所填寫資料表。\n"
                    "請問需要幫您協助登記預約洗牙時段嗎？"
                ),
                meta={"sources": ["診療與自費項目表", "常見問題 FAQ"]},
            ),
            Message(
                conversation_id=c2.id,
                sender_type="patient",
                sender_name="陳建宏",
                content="我昨天下午拔完右下智齒，今天早上起來傷口還在流血而且臉腫很大",
            ),
            Message(
                conversation_id=c2.id,
                sender_type="system",
                sender_name="系統安全護欄",
                content="偵測到牙科急症關鍵字（流血、臉腫），已自動升級為【高優先待真人處理】並暫停 AI 自動回覆。",
            ),
            Message(
                conversation_id=c2.id,
                sender_type="ai",
                sender_name="沐晴 AI 助理",
                content=(
                    "陳先生您好，聽到您拔牙後仍有出血與明顯腫脹，這需要由專業人員優先為您確認狀況！\n"
                    "我已立刻通知櫃檯護理人員為您接手處理（AI 將先靜音避免干擾）。\n"
                    "若目前鮮血大量湧出無法止血，請先咬緊無菌紗布並直接撥打診所專線 02-2771-8899，必要時請儘速就醫。"
                ),
                meta={"handoff": True, "priority": "urgent"},
            ),
        ])
        db.commit()
