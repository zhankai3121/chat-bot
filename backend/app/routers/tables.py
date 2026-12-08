import csv
import io
from typing import List

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import DynamicRow, DynamicTable, User
from app.schemas import RowCreate, RowOut, RowUpdate, TableCreate, TableOut, TableUpdate
from app.security import get_current_user, log_audit, require_roles

router = APIRouter(prefix="/api/tables", tags=["tables"])


def _can_edit_table_rows(user: User, table: DynamicTable) -> bool:
    if user.role in {"admin", "editor"}:
        return True
    # Front-desk agents can update appointment confirmation rows
    if user.role == "agent" and table.slug == "appointments":
        return True
    return False


@router.get("", response_model=List[TableOut])
def list_tables(
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    tables = db.query(DynamicTable).order_by(DynamicTable.id.asc()).all()
    results = []
    for t in tables:
        count = db.query(DynamicRow).filter(DynamicRow.table_id == t.id).count()
        results.append(
            TableOut(
                id=t.id,
                slug=t.slug,
                name=t.name,
                description=t.description,
                columns_schema=t.columns_schema or [],
                is_system=t.is_system,
                ai_readable=t.ai_readable,
                row_count=count,
                updated_at=t.updated_at,
            )
        )
    return results


@router.post("", response_model=TableOut, status_code=201)
def create_table(
    payload: TableCreate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_roles("admin")),
):
    if db.query(DynamicTable).filter(DynamicTable.slug == payload.slug).first():
        raise HTTPException(status_code=400, detail="資料表代碼 (slug) 已存在")
    tbl = DynamicTable(
        slug=payload.slug,
        name=payload.name,
        description=payload.description,
        columns_schema=[c.model_dump() for c in payload.columns_schema],
        is_system=False,
        ai_readable=payload.ai_readable,
    )
    db.add(tbl)
    db.commit()
    db.refresh(tbl)
    log_audit(
        db,
        admin,
        "table.create",
        f"table:{tbl.slug}",
        f"建立自訂資料表「{tbl.name}」",
        before_data=None,
        after_data={"slug": tbl.slug, "name": tbl.name, "description": tbl.description, "ai_readable": tbl.ai_readable},
    )
    return TableOut(
        id=tbl.id,
        slug=tbl.slug,
        name=tbl.name,
        description=tbl.description,
        columns_schema=tbl.columns_schema or [],
        is_system=tbl.is_system,
        ai_readable=tbl.ai_readable,
        row_count=0,
        updated_at=tbl.updated_at,
    )


@router.patch("/{table_id}", response_model=TableOut)
def update_table(
    table_id: int,
    payload: TableUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_roles("admin")),
):
    tbl = db.query(DynamicTable).filter(DynamicTable.id == table_id).first()
    if not tbl:
        raise HTTPException(status_code=404, detail="找不到資料表")
    before = {"name": tbl.name, "description": tbl.description, "ai_readable": tbl.ai_readable}
    if payload.name is not None:
        tbl.name = payload.name
    if payload.description is not None:
        tbl.description = payload.description
    if payload.columns_schema is not None:
        tbl.columns_schema = [c.model_dump() for c in payload.columns_schema]
    if payload.ai_readable is not None:
        if tbl.slug == "appointments" and payload.ai_readable is True:
            raise HTTPException(status_code=400, detail="基於病患個資保護，「預約與回電登記表」不可開放給 AI 讀取")
        tbl.ai_readable = payload.ai_readable
    db.commit()
    db.refresh(tbl)
    log_audit(
        db,
        admin,
        "table.update",
        f"table:{tbl.slug}",
        f"修改資料表「{tbl.name}」設定",
        before_data=before,
        after_data={"name": tbl.name, "description": tbl.description, "ai_readable": tbl.ai_readable},
    )
    count = db.query(DynamicRow).filter(DynamicRow.table_id == tbl.id).count()
    return TableOut(
        id=tbl.id,
        slug=tbl.slug,
        name=tbl.name,
        description=tbl.description,
        columns_schema=tbl.columns_schema or [],
        is_system=tbl.is_system,
        ai_readable=tbl.ai_readable,
        row_count=count,
        updated_at=tbl.updated_at,
    )


@router.delete("/{table_id}")
def delete_table(
    table_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(require_roles("admin")),
):
    tbl = db.query(DynamicTable).filter(DynamicTable.id == table_id).first()
    if not tbl:
        raise HTTPException(status_code=404, detail="找不到資料表")
    if tbl.is_system:
        raise HTTPException(status_code=400, detail="系統預設資料表不可刪除")
    before = {"slug": tbl.slug, "name": tbl.name, "description": tbl.description}
    slug, name = tbl.slug, tbl.name
    db.delete(tbl)
    db.commit()
    log_audit(db, admin, "table.delete", f"table:{slug}", f"刪除資料表「{name}」", before_data=before, after_data=None)
    return {"ok": True}


@router.get("/{table_id}/rows", response_model=List[RowOut])
def list_rows(
    table_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    tbl = db.query(DynamicTable).filter(DynamicTable.id == table_id).first()
    if not tbl:
        raise HTTPException(status_code=404, detail="找不到資料表")
    return db.query(DynamicRow).filter(DynamicRow.table_id == table_id).order_by(DynamicRow.id.desc()).all()


@router.post("/{table_id}/rows", response_model=RowOut, status_code=201)
def create_row(
    table_id: int,
    payload: RowCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    tbl = db.query(DynamicTable).filter(DynamicTable.id == table_id).first()
    if not tbl:
        raise HTTPException(status_code=404, detail="找不到資料表")
    if not _can_edit_table_rows(user, tbl):
        raise HTTPException(status_code=403, detail="您目前的角色無權限修改此資料表")
    row = DynamicRow(table_id=table_id, data=payload.data)
    db.add(row)
    db.commit()
    db.refresh(row)
    log_audit(
        db,
        user,
        "row.create",
        f"table:{tbl.slug}#row:{row.id}",
        f"於「{tbl.name}」新增一筆資料",
        before_data=None,
        after_data=dict(row.data or {}),
    )
    return row


@router.put("/{table_id}/rows/{row_id}", response_model=RowOut)
def update_row(
    table_id: int,
    row_id: int,
    payload: RowUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    tbl = db.query(DynamicTable).filter(DynamicTable.id == table_id).first()
    if not tbl:
        raise HTTPException(status_code=404, detail="找不到資料表")
    if not _can_edit_table_rows(user, tbl):
        raise HTTPException(status_code=403, detail="您目前的角色無權限修改此資料表")
    row = db.query(DynamicRow).filter(DynamicRow.id == row_id, DynamicRow.table_id == table_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="找不到該筆資料")
    before = dict(row.data or {})
    row.data = payload.data
    db.commit()
    db.refresh(row)
    log_audit(
        db,
        user,
        "row.update",
        f"table:{tbl.slug}#row:{row.id}",
        f"更新「{tbl.name}」資料列 #{row.id}",
        before_data=before,
        after_data=dict(row.data or {}),
    )
    return row


@router.delete("/{table_id}/rows/{row_id}")
def delete_row(
    table_id: int,
    row_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "editor")),
):
    tbl = db.query(DynamicTable).filter(DynamicTable.id == table_id).first()
    if not tbl:
        raise HTTPException(status_code=404, detail="找不到資料表")
    row = db.query(DynamicRow).filter(DynamicRow.id == row_id, DynamicRow.table_id == table_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="找不到該筆資料")
    before = dict(row.data or {})
    db.delete(row)
    db.commit()
    log_audit(
        db,
        user,
        "row.delete",
        f"table:{tbl.slug}#row:{row_id}",
        f"刪除「{tbl.name}」資料列 #{row_id}",
        before_data=before,
        after_data=None,
    )
    return {"ok": True}


@router.get("/{table_id}/export-csv")
def export_csv(
    table_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    tbl = db.query(DynamicTable).filter(DynamicTable.id == table_id).first()
    if not tbl:
        raise HTTPException(status_code=404, detail="找不到資料表")
    rows = db.query(DynamicRow).filter(DynamicRow.table_id == table_id).order_by(DynamicRow.id.asc()).all()
    cols = tbl.columns_schema or []
    buf = io.StringIO()
    # UTF-8 BOM for Excel on Windows
    buf.write("\ufeff")
    writer = csv.writer(buf)
    writer.writerow([c["label"] for c in cols])
    for r in rows:
        writer.writerow([r.data.get(c["key"], "") for c in cols])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{tbl.slug}.csv"'},
    )
