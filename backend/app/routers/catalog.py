"""Courses, batches and the AI knowledge base."""
import csv
import io
from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from psycopg import errors
from pydantic import BaseModel, Field

from .. import db
from ..ai import retrieval
from ..auth import Member, any_member, owner_only
from ..services import activity

router = APIRouter(tags=["catalog"])
MAX_CSV_BYTES = 1_000_000

Mode = Literal["online", "offline", "hybrid"]
Category = Literal["course", "fees", "batch", "faq", "admission", "refund", "contact", "offer", "other"]


class CourseIn(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    description: str = Field("", max_length=4000)
    duration: str = Field("", max_length=120)
    fee_amount: Decimal | None = Field(None, ge=0, le=10_000_000)
    fee_notes: str = Field("", max_length=1000)
    eligibility: str = Field("", max_length=1000)
    mode: Mode = "offline"
    branch_id: UUID | None = None
    is_active: bool = True


class CoursePatch(BaseModel):
    name: str | None = Field(None, min_length=2, max_length=160)
    description: str | None = Field(None, max_length=4000)
    duration: str | None = Field(None, max_length=120)
    fee_amount: Decimal | None = Field(None, ge=0, le=10_000_000)
    fee_notes: str | None = Field(None, max_length=1000)
    eligibility: str | None = Field(None, max_length=1000)
    mode: Mode | None = None
    branch_id: UUID | None = None
    is_active: bool | None = None


class BatchIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    schedule: str = Field("", max_length=200)
    start_date: date | None = None
    seats_total: int | None = Field(None, ge=0, le=100000)
    seats_available: int | None = Field(None, ge=0, le=100000)
    is_active: bool = True


class BatchPatch(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=120)
    schedule: str | None = Field(None, max_length=200)
    start_date: date | None = None
    seats_total: int | None = Field(None, ge=0, le=100000)
    seats_available: int | None = Field(None, ge=0, le=100000)
    is_active: bool | None = None


def _update(table: str, row_id: UUID, institute_id: UUID, data: dict, conn=None) -> dict:
    """Generic partial update; `table` and column names come from code/pydantic models only."""
    if not data:
        row = db.one(f"select * from {table} where id = %s and institute_id = %s", (row_id, institute_id), conn)
    else:
        sets = ", ".join(f"{k} = %s" for k in data)
        row = db.one(f"update {table} set {sets} where id = %s and institute_id = %s returning *",
                     (*data.values(), row_id, institute_id), conn)
    if not row:
        raise HTTPException(404, "Not found")
    return row


# ---------------------------------------------------------------- courses
@router.get("/institutes/{institute_id}/courses")
def list_courses(m: Member = Depends(any_member)):
    return db.all_(
        "select c.*, coalesce(json_agg(b.* order by b.start_date) filter (where b.id is not null), '[]') as batches "
        "from courses c left join batches b on b.course_id = c.id "
        "where c.institute_id = %s group by c.id order by c.name", (m.institute_id,))


@router.post("/institutes/{institute_id}/courses", status_code=201)
def create_course(body: CourseIn, m: Member = Depends(owner_only)):
    try:
        with db.tx() as conn:
            row = db.one(
                "insert into courses (institute_id, branch_id, name, description, duration, fee_amount, fee_notes, "
                "eligibility, mode, is_active) values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) returning *",
                (m.institute_id, body.branch_id, body.name, body.description, body.duration, body.fee_amount,
                 body.fee_notes, body.eligibility, body.mode, body.is_active), conn)
            activity.audit(conn, action="course.created", entity_type="course", entity_id=row["id"],
                           institute_id=m.institute_id, actor_id=m.user.id)
        return row
    except errors.UniqueViolation:
        raise HTTPException(409, "A course with this name already exists") from None


@router.patch("/institutes/{institute_id}/courses/{course_id}")
def update_course(course_id: UUID, body: CoursePatch, m: Member = Depends(owner_only)):
    try:
        with db.tx() as conn:
            row = _update("courses", course_id, m.institute_id, body.model_dump(exclude_unset=True), conn)
            activity.audit(conn, action="course.updated", entity_type="course", entity_id=course_id,
                           institute_id=m.institute_id, actor_id=m.user.id)
        return row
    except errors.UniqueViolation:
        raise HTTPException(409, "A course with this name already exists") from None


@router.delete("/institutes/{institute_id}/courses/{course_id}", status_code=204)
def delete_course(course_id: UUID, m: Member = Depends(owner_only)):
    with db.tx() as conn:
        if not db.run("delete from courses where id = %s and institute_id = %s", (course_id, m.institute_id), conn):
            raise HTTPException(404, "Course not found")
        activity.audit(conn, action="course.deleted", entity_type="course", entity_id=course_id,
                       institute_id=m.institute_id, actor_id=m.user.id)


def _read_csv(file: UploadFile) -> list[dict]:
    raw = file.file.read(MAX_CSV_BYTES + 1)
    if len(raw) > MAX_CSV_BYTES:
        raise HTTPException(413, "CSV must be under 1 MB")
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise HTTPException(422, "CSV must be UTF-8 encoded") from None
    rows = list(csv.DictReader(io.StringIO(text)))
    if len(rows) > 2000:
        raise HTTPException(422, "Maximum 2000 rows per import")
    return [{(k or "").strip().lower(): (v or "").strip() for k, v in r.items()} for r in rows]


@router.post("/institutes/{institute_id}/courses/import-csv")
def import_courses(file: UploadFile = File(...), m: Member = Depends(owner_only)):
    """Columns: name, description, duration, fee_amount, fee_notes, eligibility, mode"""
    created, errors_ = 0, []
    with db.tx() as conn:
        for i, r in enumerate(_read_csv(file), start=2):
            try:
                body = CourseIn(name=r.get("name", ""), description=r.get("description", ""),
                                duration=r.get("duration", ""),
                                fee_amount=Decimal(r["fee_amount"].replace(",", "")) if r.get("fee_amount") else None,
                                fee_notes=r.get("fee_notes", ""), eligibility=r.get("eligibility", ""),
                                mode=r.get("mode") or "offline")
            except (ValueError, InvalidOperation) as e:
                errors_.append({"row": i, "error": str(e).splitlines()[0][:200]})
                continue
            n = db.run("insert into courses (institute_id, name, description, duration, fee_amount, fee_notes, "
                       "eligibility, mode) values (%s,%s,%s,%s,%s,%s,%s,%s) on conflict do nothing",
                       (m.institute_id, body.name, body.description, body.duration, body.fee_amount,
                        body.fee_notes, body.eligibility, body.mode), conn)
            if n:
                created += 1
            else:
                errors_.append({"row": i, "error": "duplicate course name"})
        activity.audit(conn, action="course.imported", entity_type="course", institute_id=m.institute_id,
                       actor_id=m.user.id, metadata={"created": created})
    return {"created": created, "errors": errors_}


# ---------------------------------------------------------------- batches
@router.post("/institutes/{institute_id}/courses/{course_id}/batches", status_code=201)
def create_batch(course_id: UUID, body: BatchIn, m: Member = Depends(owner_only)):
    if not db.one("select 1 as x from courses where id = %s and institute_id = %s", (course_id, m.institute_id)):
        raise HTTPException(404, "Course not found")
    return db.one(
        "insert into batches (institute_id, course_id, name, schedule, start_date, seats_total, seats_available, "
        "is_active) values (%s,%s,%s,%s,%s,%s,%s,%s) returning *",
        (m.institute_id, course_id, body.name, body.schedule, body.start_date, body.seats_total,
         body.seats_available, body.is_active))


@router.patch("/institutes/{institute_id}/batches/{batch_id}")
def update_batch(batch_id: UUID, body: BatchPatch, m: Member = Depends(owner_only)):
    return _update("batches", batch_id, m.institute_id, body.model_dump(exclude_unset=True))


@router.delete("/institutes/{institute_id}/batches/{batch_id}", status_code=204)
def delete_batch(batch_id: UUID, m: Member = Depends(owner_only)):
    if not db.run("delete from batches where id = %s and institute_id = %s", (batch_id, m.institute_id)):
        raise HTTPException(404, "Batch not found")


# ---------------------------------------------------------------- knowledge base
class DocIn(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    category: Category = "faq"
    content: str = Field(min_length=1, max_length=50000)
    is_published: bool = True
    valid_until: date | None = None


class DocPatch(BaseModel):
    title: str | None = Field(None, min_length=2, max_length=200)
    category: Category | None = None
    content: str | None = Field(None, min_length=1, max_length=50000)
    is_published: bool | None = None
    valid_until: date | None = None


@router.get("/institutes/{institute_id}/knowledge")
def list_docs(m: Member = Depends(any_member)):
    return db.all_("select d.*, (select count(*) from knowledge_chunks c where c.document_id = d.id) as chunks "
                   "from knowledge_documents d where institute_id = %s order by category, title", (m.institute_id,))


def _save_doc(conn, institute_id: UUID, user_id: UUID, body: DocIn, source: str = "manual") -> dict:
    doc = db.one("insert into knowledge_documents (institute_id, title, category, content, is_published, "
                 "valid_until, source, created_by) values (%s,%s,%s,%s,%s,%s,%s,%s) returning *",
                 (institute_id, body.title, body.category, body.content, body.is_published, body.valid_until,
                  source, user_id), conn)
    retrieval.reindex_document(conn, institute_id, doc["id"], doc["title"], doc["content"])
    return doc


@router.post("/institutes/{institute_id}/knowledge", status_code=201)
def create_doc(body: DocIn, m: Member = Depends(owner_only)):
    with db.tx() as conn:
        doc = _save_doc(conn, m.institute_id, m.user.id, body)
        activity.audit(conn, action="knowledge.created", entity_type="knowledge_document", entity_id=doc["id"],
                       institute_id=m.institute_id, actor_id=m.user.id)
    return doc


@router.patch("/institutes/{institute_id}/knowledge/{doc_id}")
def update_doc(doc_id: UUID, body: DocPatch, m: Member = Depends(owner_only)):
    with db.tx() as conn:
        doc = _update("knowledge_documents", doc_id, m.institute_id, body.model_dump(exclude_unset=True), conn)
        retrieval.reindex_document(conn, m.institute_id, doc_id, doc["title"], doc["content"])
        activity.audit(conn, action="knowledge.updated", entity_type="knowledge_document", entity_id=doc_id,
                       institute_id=m.institute_id, actor_id=m.user.id)
    return doc


@router.delete("/institutes/{institute_id}/knowledge/{doc_id}", status_code=204)
def delete_doc(doc_id: UUID, m: Member = Depends(owner_only)):
    with db.tx() as conn:
        if not db.run("delete from knowledge_documents where id = %s and institute_id = %s",
                      (doc_id, m.institute_id), conn):
            raise HTTPException(404, "Document not found")
        activity.audit(conn, action="knowledge.deleted", entity_type="knowledge_document", entity_id=doc_id,
                       institute_id=m.institute_id, actor_id=m.user.id)


@router.post("/institutes/{institute_id}/knowledge/import-csv")
def import_docs(file: UploadFile = File(...), m: Member = Depends(owner_only)):
    """Columns: title, category, content (FAQ style: title=question, content=answer)"""
    created, errs = 0, []
    with db.tx() as conn:
        for i, r in enumerate(_read_csv(file), start=2):
            try:
                body = DocIn(title=r.get("title") or r.get("question", ""),
                             category=r.get("category") or "faq",
                             content=r.get("content") or r.get("answer", ""))
            except ValueError as e:
                errs.append({"row": i, "error": str(e).splitlines()[0][:200]})
                continue
            _save_doc(conn, m.institute_id, m.user.id, body, source="csv")
            created += 1
    return {"created": created, "errors": errs}


class SearchTest(BaseModel):
    question: str = Field(min_length=2, max_length=500)


@router.post("/institutes/{institute_id}/knowledge/search")
def test_search(body: SearchTest, m: Member = Depends(any_member)):
    """Shows exactly what the AI would retrieve for a question — for debugging answers."""
    with db.tx() as conn:
        return {"chunks": retrieval.search_knowledge(conn, m.institute_id, body.question),
                "courses": retrieval.course_catalogue(conn, m.institute_id)}
