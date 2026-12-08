import json
import re
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple

import httpx
from sqlalchemy.orm import Session

from app.models import Conversation, DynamicRow, DynamicTable, KnowledgeDoc, Message, SystemSetting
from app.seed import DEFAULT_AI_SETTINGS


@dataclass
class AIResponseResult:
    reply_text: str
    should_handoff: bool = False
    priority: str = "normal"  # normal, urgent
    handoff_reason: str = ""
    sources: List[str] = field(default_factory=list)
    updated_intake_state: Optional[Dict[str, Any]] = None
    created_appointment: Optional[Dict[str, Any]] = None


def get_ai_settings(db: Session) -> Dict[str, Any]:
    row = db.query(SystemSetting).filter(SystemSetting.key == "ai_settings").first()
    merged = dict(DEFAULT_AI_SETTINGS)
    if row and isinstance(row.value, dict):
        merged.update(row.value)
    return merged


def _build_clinic_context(
    db: Session,
) -> Tuple[str, Dict[str, List[Dict[str, Any]]], List[KnowledgeDoc], Dict[str, str]]:
    tables = db.query(DynamicTable).filter(DynamicTable.ai_readable.is_(True)).all()
    table_map: Dict[str, List[Dict[str, Any]]] = {}
    valid_citations: Dict[str, str] = {}
    sections: List[str] = []

    for tbl in tables:
        rows = db.query(DynamicRow).filter(DynamicRow.table_id == tbl.id).all()
        row_dicts = [r.data for r in rows]
        table_map[tbl.slug] = row_dicts
        col_labels = {c["key"]: c["label"] for c in (tbl.columns_schema or [])}
        lines = [f"### 資料表：{tbl.name} ({tbl.slug})"]
        for r in rows:
            cite_id = f"ROW-{tbl.slug}-{r.id}"
            valid_citations[cite_id] = f"{tbl.name} #{r.id}"
            parts = [f"{col_labels.get(k, k)}: {v}" for k, v in (r.data or {}).items() if str(v or "").strip()]
            lines.append(f"[{cite_id}] " + " | ".join(parts))
        sections.append("\n".join(lines))

    docs = db.query(KnowledgeDoc).filter(KnowledgeDoc.is_enabled.is_(True)).all()
    for doc in docs:
        cite_id = f"DOC-{doc.id}"
        valid_citations[cite_id] = f"知識庫：{doc.title}"
        sections.append(f"### [{cite_id}] 知識文件：{doc.title}（{doc.category}）\n{doc.content}")

    return "\n\n".join(sections), table_map, docs, valid_citations


def strip_markdown(text: str) -> str:
    """Ensure chatbot replies are clean plain text suitable for LINE / FB Messenger."""
    out = text
    out = re.sub(r"```[\w]*\n?", "", out)
    out = re.sub(r"`([^`]+)`", r"\1", out)
    out = re.sub(r"\*\*([^*]+)\*\*", r"\1", out)
    out = re.sub(r"__([^_]+)__", r"\1", out)
    out = re.sub(r"(?m)^\s{0,3}#{1,6}\s+", "", out)
    out = re.sub(r"\[([^\]]+)\]\((https?://[^)]+)\)", r"\1 (\2)", out)
    out = out.replace("**", "")
    return out.strip()


def _check_guardrails(text: str, ai_cfg: Dict[str, Any]) -> Optional[AIResponseResult]:
    clinic_phone = ai_cfg.get("clinic_phone", "02-2771-8899")
    urgent_hits = [kw for kw in ai_cfg.get("urgent_keywords", []) if kw and kw in text]
    if urgent_hits:
        return AIResponseResult(
            reply_text=(
                f"您好，偵測到您提到「{'、'.join(urgent_hits)}」等需要優先關注的口腔/術後狀況！\n"
                "基於醫療安全考量，我已立刻將對話標記為【高優先】並轉接給診所櫃檯與護理人員親自協助您（AI 將先靜音避免干擾）。\n"
                f"若目前症狀劇烈或持續大量出血，請立即致電診所專線 {clinic_phone}，必要時請儘速前往急診就醫。"
            ),
            should_handoff=True,
            priority="urgent",
            handoff_reason=f"觸發牙科急症安全護欄（關鍵字：{'、'.join(urgent_hits)}）",
            sources=["牙科醫療安全護欄"],
        )

    handoff_hits = [kw for kw in ai_cfg.get("handoff_keywords", []) if kw and kw in text]
    if handoff_hits:
        return AIResponseResult(
            reply_text=(
                "沒問題！我已經為您轉接給診所櫃檯真人人員，接下來將由專人在此為您服務（AI 會先暫停自動回覆）。\n"
                f"若較緊急也歡迎直接致電 {clinic_phone}。"
            ),
            should_handoff=True,
            priority="normal",
            handoff_reason=f"病患要求或觸發轉真人規則（關鍵字：{'、'.join(handoff_hits)}）",
            sources=["轉真人規則"],
        )
    return None


def _save_appointment_row(db: Session, conv: Conversation, intake: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    tbl = db.query(DynamicTable).filter(DynamicTable.slug == "appointments").first()
    if not tbl:
        return None
    channel_label = {"line": "LINE", "facebook": "FB 粉專", "simulator": "網頁模擬"}.get(conv.channel, "LINE")
    row_data = {
        "patient_name": intake.get("patient_name") or conv.patient_name,
        "phone": intake.get("phone", ""),
        "visit_type": intake.get("visit_type", "初診"),
        "treatment": intake.get("treatment", ""),
        "preferred_time": intake.get("preferred_time", ""),
        "channel": channel_label,
        "confirm_status": "待櫃檯確認",
        "note": f"AI 自動收集（對話 #{conv.id}）",
    }
    row = DynamicRow(table_id=tbl.id, data=row_data)
    db.add(row)
    db.flush()
    return {"id": row.id, **row_data}


def _extract_intake_fields(text: str, current: Dict[str, Any]) -> Dict[str, Any]:
    updated = dict(current)
    phone_match = re.search(r"(09\d{2}[-\s]?\d{3}[-\s]?\d{3}|0\d{1,2}[-\s]?\d{7,8})", text)
    if phone_match:
        updated["phone"] = phone_match.group(1)

    if "初診" in text or "第一次" in text:
        updated["visit_type"] = "初診"
    elif "複診" in text or "來看過" in text or "回診" in text:
        updated["visit_type"] = "複診"

    # Extract treatment keywords if present
    treatment_kws = ["洗牙", "補牙", "蛀牙", "植牙", "矯正", "隱適美", "拔牙", "智齒", "根管", "抽神經", "牙痛", "敏感", "檢查", "美白", "貼片", "兒童塗氟"]
    matched_treatments = [k for k in treatment_kws if k in text]
    if matched_treatments and not updated.get("treatment"):
        updated["treatment"] = "、".join(matched_treatments)

    # Extract preferred time if present
    time_patterns = [
        r"(?:下週|這週|週|禮拜)[一二三四五六日天](?:早診|午診|晚診|早上|上午|下午|晚上)?(?:\d{1,2}點)?",
        r"(?:今天|明天|後天)(?:早診|午診|晚診|早上|上午|下午|晚上)?(?:\d{1,2}點)?",
        r"\d{1,2}[/月]\d{1,2}日?(?:早診|午診|晚診|早上|上午|下午|晚上)?(?:\d{1,2}點)?",
    ]
    for pat in time_patterns:
        m = re.search(pat, text)
        if m and m.group(0).strip():
            candidate = m.group(0).strip()
            if len(candidate) >= 2 and not updated.get("preferred_time"):
                updated["preferred_time"] = candidate
                break

    # Extract explicit name patterns (excluding visit_type phrases like 我是初診 / 我是複診)
    name_match = re.search(r"(?:我叫|我是|姓名[：:\s]*|名字[：:\s]*)([\u4e00-\u9fff]{2,4})", text)
    if name_match:
        cand_name = name_match.group(1)
        if cand_name not in {"初診", "複診", "第一次", "回診", "病患", "患者", "客人"} and not any(
            bad in cand_name for bad in ("初診", "複診", "預約", "洗牙", "掛號")
        ):
            updated["patient_name"] = cand_name

    return updated


def _handle_demo_appointment_flow(
    db: Session,
    conv: Conversation,
    text: str,
    ai_cfg: Dict[str, Any],
) -> Optional[AIResponseResult]:
    state = dict(conv.intake_state or {})
    in_flow = bool(state.get("active"))
    booking_trigger = any(k in text for k in ["預約", "掛號", "約診", "想看牙", "想約"])

    if not in_flow and not booking_trigger:
        return None

    if in_flow and any(k in text for k in ["取消登記", "不用了", "先不用", "算了"]):
        return AIResponseResult(
            reply_text="好的，已為您取消本次預約登記流程。若之後有任何看診需求或問題，歡迎隨時告訴我！",
            updated_intake_state={},
            sources=["預約收集流程"],
        )

    if not in_flow:
        state = {"active": True, "awaiting": None}

    awaiting = state.get("awaiting")
    state = _extract_intake_fields(text, state)

    # If the user directly answered the specific field we asked for
    cleaned = text.strip()
    if awaiting == "patient_name" and not state.get("patient_name"):
        if 2 <= len(cleaned) <= 12 and not any(ch.isdigit() for ch in cleaned):
            state["patient_name"] = cleaned
    elif awaiting == "phone" and not state.get("phone"):
        digits = re.sub(r"[^\d-]", "", cleaned)
        if len(digits) >= 8:
            state["phone"] = digits
    elif awaiting == "visit_type" and not state.get("visit_type"):
        if "初" in cleaned:
            state["visit_type"] = "初診"
        elif "複" in cleaned or "回" in cleaned:
            state["visit_type"] = "複診"
    elif awaiting == "treatment" and not state.get("treatment"):
        if len(cleaned) >= 2:
            state["treatment"] = cleaned
    elif awaiting == "preferred_time" and not state.get("preferred_time"):
        if len(cleaned) >= 2:
            state["preferred_time"] = cleaned

    # Check which required fields are still missing
    required_order = [
        ("treatment", "請問您這次主要想預約的「看診項目或牙齒狀況」是什麼呢？（例如：健保洗牙、補牙、智齒評估、隱形矯正諮詢等）"),
        ("preferred_time", "請問您偏好的「看診日期、時段或指定醫師」？（例如：下週三下午、林院長早診、或週六午診）"),
        ("visit_type", "請問您是第一次來本診所的「初診」，還是曾經看診過的「複診」呢？"),
        ("patient_name", "請問怎麼稱呼您？（請留下病患大名以便櫃檯核對）"),
        ("phone", "最後請留下您的聯絡手機號碼，方便櫃檯確認空檔後與您聯繫！"),
    ]

    for field_key, prompt_q in required_order:
        if not state.get(field_key):
            state["awaiting"] = field_key
            collected_summary = []
            labels = {
                "treatment": "看診項目",
                "preferred_time": "偏好時段",
                "visit_type": "初/複診",
                "patient_name": "姓名",
                "phone": "電話",
            }
            for k, lbl in labels.items():
                if state.get(k):
                    collected_summary.append(f"• {lbl}：{state[k]}")
            prefix = "好的，我來協助您登記預約資訊！\n"
            if collected_summary:
                prefix += "目前已記錄：\n" + "\n".join(collected_summary) + "\n\n"
            return AIResponseResult(
                reply_text=prefix + prompt_q,
                updated_intake_state=state,
                sources=["預約收集流程"],
            )

    # All required fields collected -> write to appointments table!
    created = _save_appointment_row(db, conv, state)
    clinic_name = ai_cfg.get("clinic_name", "沐晴牙醫診所")
    reply = (
        f"感謝您！已將您的預約登記資訊寫入【{clinic_name}】後台預約表：\n"
        f"• 病患姓名：{state['patient_name']}\n"
        f"• 聯絡電話：{state['phone']}\n"
        f"• 初診/複診：{state['visit_type']}\n"
        f"• 看診項目：{state['treatment']}\n"
        f"• 偏好時段/醫師：{state['preferred_time']}\n\n"
        "📌 提醒您：目前為「待櫃檯確認」狀態，櫃檯人員核對醫師門診空檔後將盡快與您確認才算正式完成掛號喔！"
    )
    return AIResponseResult(
        reply_text=reply,
        updated_intake_state={},
        created_appointment=created,
        sources=["預約與回電登記表"],
    )


def _demo_retrieve_and_answer(
    db: Session,
    conv: Conversation,
    user_text: str,
    ai_cfg: Dict[str, Any],
) -> AIResponseResult:
    # 1. Appointment intake flow
    intake_res = _handle_demo_appointment_flow(db, conv, user_text, ai_cfg)
    if intake_res is not None:
        return intake_res

    # 2. Live query of Visual Tables & Knowledge Docs
    _, table_map, docs, _ = _build_clinic_context(db)
    clinic_name = ai_cfg.get("clinic_name", "沐晴牙醫診所")
    text_lower = user_text.lower()

    # Greetings
    if any(g in text_lower for g in ["你好", "您好", "哈囉", "hello", "hi", "請問在嗎"]) and len(user_text.strip()) <= 10:
        return AIResponseResult(
            reply_text=(
                f"您好！歡迎來到【{clinic_name}】智能客服 🦷\n"
                "我可以即時協助您查詢：\n"
                "1️⃣ 醫師門診與休診排班\n"
                "2️⃣ 洗牙、補牙、智齒、矯正與植牙等診療與費用說明\n"
                "3️⃣ 初診須知、交通停車與術後衛教\n"
                "4️⃣ 協助登記預約看診（或轉接櫃檯真人人員）\n\n"
                "請問今天想了解哪方面呢？"
            ),
            sources=["診所歡迎引導"],
        )

    matched_parts: List[str] = []
    sources: List[str] = []

    # Check Doctors Schedule
    doctors = table_map.get("doctors_schedule", [])
    doc_hits = []
    asks_schedule = any(k in user_text for k in ["醫師", "醫生", "院長", "看診", "門診", "排班", "休診", "代診", "有看嗎", "時段"])
    for d in doctors:
        name = str(d.get("doctor_name", ""))
        surname = name[:1] if name else ""
        specialty = str(d.get("specialty", ""))
        if (
            (name and name[:2] in user_text)
            or (surname and f"{surname}醫" in user_text)
            or (surname and f"{surname}院" in user_text)
            or any(seg.strip() and seg.strip() in user_text for seg in re.split(r"[、，,\s（）()]", specialty) if len(seg.strip()) >= 2)
        ):
            doc_hits.append(d)
    if not doc_hits and asks_schedule:
        doc_hits = doctors
    if doc_hits:
        lines = ["📅 【醫師門診與排班資訊】（即時同步自診所排班表）"]
        for d in doc_hits:
            note = f"｜備註：{d.get('note')}" if d.get("note") else ""
            lines.append(f"• {d.get('doctor_name')}（{d.get('status', '正常看診')}）\n  專長：{d.get('specialty')}\n  時段：{d.get('schedule')}{note}")
        matched_parts.append("\n".join(lines))
        sources.append("醫師門診與排班表")

    # Check Treatments
    treatments = table_map.get("treatments", [])
    tr_hits = []
    asks_treatment_all = any(k in user_text for k in ["項目", "價目", "收費", "多少錢", "費用"]) and len(matched_parts) == 0
    for tr in treatments:
        item_name = str(tr.get("item_name", ""))
        desc = str(tr.get("description", ""))
        tokens = [t.strip() for t in re.split(r"[、，,\s（）()/]", item_name) if len(t.strip()) >= 2]
        if any(t in user_text for t in tokens) or any(k in user_text and k in (item_name + desc) for k in ["洗牙", "補牙", "蛀牙", "矯正", "隱適美", "植牙", "智齒", "拔牙"]):
            tr_hits.append(tr)
    if not tr_hits and asks_treatment_all and "掛號費" not in user_text:
        tr_hits = treatments[:4]
    if tr_hits:
        lines = ["🦷 【診療項目與費用說明】"]
        for tr in tr_hits:
            lines.append(
                f"• {tr.get('item_name')}（{tr.get('category', '')}）\n"
                f"  費用：{tr.get('fee_info')}\n"
                f"  說明：{tr.get('description', '')}（預估時間：{tr.get('duration', '依現場評估')}）"
            )
        matched_parts.append("\n".join(lines))
        sources.append("診療與自費項目表")

    # Check FAQ
    faqs = table_map.get("clinic_faq", [])
    faq_hits = []
    for fq in faqs:
        kws = [k.strip() for k in str(fq.get("keywords", "")).split(",") if k.strip()]
        q_text = str(fq.get("question", ""))
        if any(k.lower() in text_lower for k in kws) or (len(q_text) >= 4 and any(seg in user_text for seg in re.split(r"[？?、，,\s]", q_text) if len(seg) >= 2)):
            faq_hits.append(fq)
    if faq_hits:
        lines = ["💡 【診所常見問題說明】"]
        for fq in faq_hits[:3]:
            lines.append(f"• {fq.get('question')}\n  {fq.get('answer')}")
        matched_parts.append("\n".join(lines))
        sources.append("常見問題 FAQ")

    # Check custom user-created tables too!
    for slug, rows in table_map.items():
        if slug in {"doctors_schedule", "treatments", "clinic_faq", "appointments"}:
            continue
        custom_hits = []
        for r in rows:
            blob = " ".join(str(v) for v in r.values())
            # Match any 2+ char CJK/alphanumeric substring overlap
            words = re.findall(r"[\u4e00-\u9fff]{2,}|[a-zA-Z0-9]{2,}", user_text)
            if any(w.lower() in blob.lower() for w in words):
                custom_hits.append(r)
        if custom_hits:
            tbl_obj = db.query(DynamicTable).filter(DynamicTable.slug == slug).first()
            tbl_name = tbl_obj.name if tbl_obj else slug
            lines = [f"📋 【{tbl_name} 查詢結果】"]
            for r in custom_hits[:3]:
                lines.append("• " + "｜".join(f"{k}: {v}" for k, v in r.items() if str(v or "").strip()))
            matched_parts.append("\n".join(lines))
            sources.append(tbl_name)

    # Check Knowledge Docs
    doc_matches = []
    query_tokens = [w for w in re.findall(r"[\u4e00-\u9fff]{2,}|[a-zA-Z0-9]{2,}", user_text) if w not in {"請問", "可以", "怎麼", "什麼", "一下", "需要"}]
    for doc in docs:
        score = sum(2 if t in doc.title else (1 if t in doc.content else 0) for t in query_tokens)
        if score >= 2:
            doc_matches.append((score, doc))
    doc_matches.sort(key=lambda x: x[0], reverse=True)
    if doc_matches:
        top_doc = doc_matches[0][1]
        matched_parts.append(f"📄 【參考衛教文件：{top_doc.title}】\n{top_doc.content}")
        sources.append(f"知識庫：{top_doc.title}")

    if matched_parts:
        reply = "\n\n".join(matched_parts) + "\n\n如果需要幫您登記預約看診，或希望轉接櫃檯人員，請直接告訴我喔！"
        return AIResponseResult(reply_text=reply, sources=list(dict.fromkeys(sources)))

    # Unknown question -> follow safety setting
    if ai_cfg.get("handoff_on_unknown", True):
        return AIResponseResult(
            reply_text=(
                "抱歉，我在診所目前的公開資料表與衛教知識庫中找不到確切的回覆依據。\n"
                "為了確保醫療資訊正確，我已自動將您的問題轉交給診所櫃檯人員親自為您回覆（AI 將先靜音）。"
            ),
            should_handoff=True,
            priority="normal",
            handoff_reason="知識庫與資料表查無確切依據，依安全規則自動轉真人",
            sources=["防幻覺轉真人保護"],
        )

    return AIResponseResult(
        reply_text=(
            "不好意思，目前這個問題需要由診所人員為您確認。您可以回覆「找櫃檯」由專人為您處理，"
            f"或致電 {ai_cfg.get('clinic_phone', '02-2771-8899')} 洽詢。"
        ),
        sources=["標準導引回覆"],
    )


async def _call_gemini(
    api_key: str,
    model: str,
    system_instruction: str,
    history_messages: List[Dict[str, str]],
) -> str:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    contents = []
    for msg in history_messages:
        role = "user" if msg["role"] == "user" else "model"
        contents.append({"role": role, "parts": [{"text": msg["content"]}]})

    payload = {
        "system_instruction": {"parts": [{"text": system_instruction}]},
        "contents": contents,
        "generationConfig": {"temperature": 0.2},
    }
    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.post(url, params={"key": api_key}, json=payload)
        resp.raise_for_status()
        data = resp.json()
        return data["candidates"][0]["content"]["parts"][0]["text"]


async def _call_openai_compatible(
    base_url: str,
    api_key: str,
    model: str,
    system_instruction: str,
    history_messages: List[Dict[str, str]],
) -> str:
    url = base_url.rstrip("/") + "/chat/completions"
    messages = [{"role": "system", "content": system_instruction}] + history_messages
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.post(
            url,
            headers=headers,
            json={"model": model, "messages": messages, "temperature": 0.2},
        )
        resp.raise_for_status()
        data = resp.json()
        return data["choices"][0]["message"]["content"]


async def generate_ai_reply(
    db: Session,
    conv: Conversation,
    user_text: str,
) -> AIResponseResult:
    ai_cfg = get_ai_settings(db)

    # Step 1: Always run deterministic dental safety guardrails FIRST regardless of LLM provider
    guardrail_res = _check_guardrails(user_text, ai_cfg)
    if guardrail_res is not None:
        return guardrail_res

    provider = ai_cfg.get("provider", "demo")

    # Step 2: If Demo provider or API key missing -> run built-in live-table dental engine
    if provider == "demo":
        res = _demo_retrieve_and_answer(db, conv, user_text, ai_cfg)
        res.reply_text = strip_markdown(res.reply_text)
        return res

    if provider == "gemini" and not ai_cfg.get("gemini_api_key"):
        res = _demo_retrieve_and_answer(db, conv, user_text, ai_cfg)
        res.reply_text = strip_markdown(res.reply_text)
        res.sources.append("未填 Gemini Key，自動降級為內建引擎")
        return res

    if provider == "openai_compatible" and not ai_cfg.get("openai_base_url"):
        res = _demo_retrieve_and_answer(db, conv, user_text, ai_cfg)
        res.reply_text = strip_markdown(res.reply_text)
        res.sources.append("未填 API URL，自動降級為內建引擎")
        return res

    # Step 2.5: Hybrid Hard-Data Mode — serve verbatim schedule/pricing directly from DB without LLM rewriting
    hybrid_mode = bool(ai_cfg.get("hybrid_hard_data_mode", True))
    is_booking_active = bool((conv.intake_state or {}).get("active")) or any(
        k in user_text for k in ["預約", "掛號", "約診", "想看牙", "想約"]
    )
    if hybrid_mode and not is_booking_active:
        hard_data_kws = ["醫師", "醫生", "院長", "門診", "排班", "休診", "代診", "掛號費", "多少錢", "費用", "價目", "收費", "洗牙", "植牙", "矯正", "隱適美"]
        if any(k in user_text for k in hard_data_kws):
            direct_res = _demo_retrieve_and_answer(db, conv, user_text, ai_cfg)
            if not direct_res.should_handoff:
                direct_res.reply_text = strip_markdown(direct_res.reply_text)
                direct_res.sources.append("混合雙軌模式（硬數據直出原話）")
                return direct_res

    # Step 3: Build live context for external LLM
    clinic_context, _, _, valid_citations = _build_clinic_context(db)
    strict_gate = bool(ai_cfg.get("strict_citation_gate", True))
    citation_rule = (
        "- 【強制引用驗證已開啟】若你的回覆引用了上方資料表或知識文件，務必在回覆最後一行附上：CITED_IDS:[ID1,ID2]（僅可填入上方中括號內真實存在的 [ROW-...] 或 [DOC-...] 編號）；若為純打招呼或引導預約留資料請附上 CITED_IDS:[GREETING_OR_BOOKING]；若資料表與知識庫完全找不到依據，請勿自行推論並附上 [HANDOFF_REQUIRED]。\n"
        if strict_gate
        else ""
    )
    system_prompt = (
        f"{ai_cfg.get('system_prompt', '')}\n\n"
        f"診所名稱：{ai_cfg.get('clinic_name')}\n"
        f"診所電話：{ai_cfg.get('clinic_phone')}\n"
        f"診所地址：{ai_cfg.get('clinic_address')}\n\n"
        "以下是診所即時同步的資料表與衛教知識庫，請嚴格依據以下資料回答：\n"
        f"{clinic_context}\n\n"
        "【特別輸出規則】\n"
        "- 若病患提供了完整的預約資料（姓名、電話、初/複診、看診項目、偏好時段），請在回覆最後附上一行純 JSON（不要加 markdown code fence）：\n"
        '  BOOKING_JSON:{"patient_name":"...","phone":"...","visit_type":"初診或複診","treatment":"...","preferred_time":"..."}\n'
        f"{citation_rule}"
        "- 請一律使用純文字回覆，嚴禁輸出任何 Markdown 語法（例如 **粗體**、### 標題、反引號等）。\n"
        "- 若查無資料且需轉真人，請在回覆最後加上：[HANDOFF_REQUIRED]"
    )

    recent = (
        db.query(Message)
        .filter(Message.conversation_id == conv.id, Message.sender_type.in_(["patient", "ai"]))
        .order_by(Message.id.desc())
        .limit(10)
        .all()
    )
    history = [
        {"role": "user" if m.sender_type == "patient" else "assistant", "content": m.content}
        for m in reversed(recent)
    ]

    try:
        if provider == "gemini":
            raw_text = await _call_gemini(
                ai_cfg["gemini_api_key"],
                ai_cfg.get("gemini_model", "gemini-2.5-flash"),
                system_prompt,
                history,
            )
            src_label = f"Gemini ({ai_cfg.get('gemini_model', 'gemini-2.5-flash')})"
        else:
            raw_text = await _call_openai_compatible(
                ai_cfg["openai_base_url"],
                ai_cfg.get("openai_api_key", ""),
                ai_cfg.get("openai_model", "gpt-4o-mini"),
                system_prompt,
                history,
            )
            src_label = f"OpenAI 相容 ({ai_cfg.get('openai_model', 'gpt-4o-mini')})"
    except Exception as exc:
        fallback = _demo_retrieve_and_answer(db, conv, user_text, ai_cfg)
        fallback.sources.append(f"外部 LLM 呼叫失敗，自動降級（{type(exc).__name__}）")
        return fallback

    should_handoff = False
    handoff_reason = ""
    created_appointment = None

    if "[HANDOFF_REQUIRED]" in raw_text:
        raw_text = raw_text.replace("[HANDOFF_REQUIRED]", "").strip()
        should_handoff = True
        handoff_reason = "AI 模型判定需由診所櫃檯人員接手處理"

    cited_sources: List[str] = []
    cite_match = re.search(r"CITED_IDS:\s*\[([^\]]*)\]", raw_text)
    has_valid_citation = False
    is_greeting_or_booking = False
    if cite_match:
        raw_ids = [x.strip().strip('"').strip("'") for x in cite_match.group(1).split(",") if x.strip()]
        raw_text = re.sub(r"CITED_IDS:\s*\[[^\]]*\]", "", raw_text).strip()
        for cid in raw_ids:
            if cid == "GREETING_OR_BOOKING":
                is_greeting_or_booking = True
            elif cid in valid_citations:
                has_valid_citation = True
                cited_sources.append(valid_citations[cid])

    booking_match = re.search(r"BOOKING_JSON:(\{.*\})", raw_text)
    if booking_match:
        try:
            parsed = json.loads(booking_match.group(1))
            created_appointment = _save_appointment_row(db, conv, parsed)
            raw_text = raw_text[: booking_match.start()].strip()
            is_greeting_or_booking = True
        except Exception:
            pass

    # Grounded Citation Gate enforcement
    if strict_gate and not should_handoff and not has_valid_citation and not is_greeting_or_booking:
        return AIResponseResult(
            reply_text=(
                "抱歉，為了確保醫療資訊 100% 準確，本系統未在診所審核資料中找到對應的引用依據。\n"
                "我已自動將您的問題轉交給診所櫃檯人員親自為您回覆（AI 將先靜音）。"
            ),
            should_handoff=True,
            priority="normal",
            handoff_reason="強制引用驗證未通過（AI 無法提供合法資料庫來源編號），已攔截並轉真人",
            sources=["強制引用驗證護欄"],
        )

    return AIResponseResult(
        reply_text=strip_markdown(raw_text),
        should_handoff=should_handoff,
        handoff_reason=handoff_reason,
        sources=[src_label] + (cited_sources if cited_sources else ["即時診所資料表與知識庫"]),
        created_appointment=created_appointment,
    )
