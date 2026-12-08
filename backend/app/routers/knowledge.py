from typing import List

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import KnowledgeDoc, User
from app.schemas import KnowledgeCreate, KnowledgeOut, KnowledgeUpdate
from app.security import get_current_user, log_audit, require_roles

router = APIRouter(prefix="/api/knowledge", tags=["knowledge"])


@router.get("", response_model=List[KnowledgeOut])
def list_docs(
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    return db.query(KnowledgeDoc).order_by(KnowledgeDoc.id.desc()).all()


@router.post("", response_model=KnowledgeOut, status_code=201)
def create_doc(
    payload: KnowledgeCreate,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "editor")),
):
    doc = KnowledgeDoc(
        title=payload.title.strip(),
        category=payload.category.strip(),
        content=payload.content.strip(),
        is_enabled=payload.is_enabled,
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)
    log_audit(
        db,
        user,
        "knowledge.create",
        f"doc:{doc.id}",
        f"新增知識文件「{doc.title}」",
        before_data=None,
        after_data={"title": doc.title, "category": doc.category, "is_enabled": doc.is_enabled, "content": doc.content},
    )
    return doc


@router.post("/upload", response_model=KnowledgeOut, status_code=201)
async def upload_doc(
    file: UploadFile = File(...),
    category: str = Form("衛教須知"),
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "editor")),
):
    raw = await file.read()
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        try:
            text = raw.decode("cp950")
        except UnicodeDecodeError:
            raise HTTPException(status_code=400, detail="目前支援 UTF-8 / Big5 純文字 (.txt / .md) 檔案匯入")
    title = (file.filename or "未命名文件").rsplit(".", 1)[0]
    doc = KnowledgeDoc(title=title, category=category, content=text.strip(), is_enabled=True)
    db.add(doc)
    db.commit()
    db.refresh(doc)
    log_audit(
        db,
        user,
        "knowledge.upload",
        f"doc:{doc.id}",
        f"匯入知識檔案「{file.filename}」",
        before_data=None,
        after_data={"title": doc.title, "category": doc.category, "is_enabled": doc.is_enabled, "content": doc.content},
    )
    return doc


@router.patch("/{doc_id}", response_model=KnowledgeOut)
def update_doc(
    doc_id: int,
    payload: KnowledgeUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "editor")),
):
    doc = db.query(KnowledgeDoc).filter(KnowledgeDoc.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="找不到該知識文件")
    before = {"title": doc.title, "category": doc.category, "is_enabled": doc.is_enabled, "content": doc.content}
    if payload.title is not None:
        doc.title = payload.title.strip()
    if payload.category is not None:
        doc.category = payload.category.strip()
    if payload.content is not None:
        doc.content = payload.content.strip()
    if payload.is_enabled is not None:
        doc.is_enabled = payload.is_enabled
    db.commit()
    db.refresh(doc)
    log_audit(
        db,
        user,
        "knowledge.update",
        f"doc:{doc.id}",
        f"更新知識文件「{doc.title}」",
        before_data=before,
        after_data={"title": doc.title, "category": doc.category, "is_enabled": doc.is_enabled, "content": doc.content},
    )
    return doc


@router.delete("/{doc_id}")
def delete_doc(
    doc_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "editor")),
):
    doc = db.query(KnowledgeDoc).filter(KnowledgeDoc.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="找不到該知識文件")
    before = {"title": doc.title, "category": doc.category, "is_enabled": doc.is_enabled, "content": doc.content}
    title = doc.title
    db.delete(doc)
    db.commit()
    log_audit(db, user, "knowledge.delete", f"doc:{doc_id}", f"刪除知識文件「{title}」", before_data=before, after_data=None)
    return {"ok": True}
