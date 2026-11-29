"""Tenant-isolated retrieval: structured course catalogue + full-text knowledge chunks.

Every query is filtered by institute_id — retrieval can never cross tenants.
"""
import logging
import re
from uuid import UUID

from psycopg import Connection

from .. import db
from ..config import get_settings
from . import providers

log = logging.getLogger("admitflow")

_STOP = {"the", "and", "for", "what", "is", "are", "how", "much", "can", "you", "your", "about", "with",
         "please", "tell", "me", "i", "a", "an", "of", "to", "in", "do", "does", "any", "kya", "hai", "ki", "ka"}


def chunk_text(text: str, size: int = 900) -> list[str]:
    paras = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    chunks, cur = [], ""
    for p in paras:
        while len(p) > size:  # hard-split very long paragraphs
            chunks.append(p[:size])
            p = p[size:]
        if len(cur) + len(p) + 2 > size and cur:
            chunks.append(cur)
            cur = p
        else:
            cur = f"{cur}\n\n{p}" if cur else p
    if cur:
        chunks.append(cur)
    return chunks


def _has_vector(conn: Connection) -> bool:
    return db.one("select 1 as x from information_schema.columns where table_name='knowledge_chunks' "
                  "and column_name='embedding'", conn=conn) is not None


def reindex_document(conn: Connection, institute_id: UUID, document_id: UUID, title: str, content: str) -> int:
    db.run("delete from knowledge_chunks where document_id = %s", (document_id,), conn)
    chunks = chunk_text(f"{title}\n\n{content}")
    use_vec = get_settings().ai_embeddings and _has_vector(conn)
    for i, c in enumerate(chunks):
        emb = None
        if use_vec:
            try:
                emb = str(providers.embed(c))
            except Exception as e:  # keep FTS working if embeddings fail
                log.warning("embedding failed, FTS only: %s", type(e).__name__)
        if emb:
            db.run("insert into knowledge_chunks (institute_id, document_id, chunk_index, content, embedding) "
                   "values (%s,%s,%s,%s,%s::vector)", (institute_id, document_id, i, c, emb), conn)
        else:
            db.run("insert into knowledge_chunks (institute_id, document_id, chunk_index, content) "
                   "values (%s,%s,%s,%s)", (institute_id, document_id, i, c), conn)
    return len(chunks)


def search_knowledge(conn: Connection, institute_id: UUID, query: str, limit: int = 6) -> list[str]:
    words = [w for w in re.findall(r"\w+", query.lower()) if len(w) > 1 and w not in _STOP][:12]
    if not words:
        return []
    tsq = " | ".join(f"'{w}'" for w in words)
    rows = db.all_(
        """
        select c.content,
               ts_rank(c.tsv, to_tsquery('simple', %(q)s)) + similarity(c.content, %(raw)s) as score
        from knowledge_chunks c
        join knowledge_documents d on d.id = c.document_id
        where c.institute_id = %(inst)s and d.is_published
          and (d.valid_until is null or d.valid_until >= (now() at time zone 'Asia/Kolkata')::date)
          and (c.tsv @@ to_tsquery('simple', %(q)s) or c.content %% %(raw)s)
        order by score desc
        limit %(lim)s
        """,
        {"q": tsq, "raw": query[:300], "inst": institute_id, "lim": limit}, conn,
    )
    found = [r["content"] for r in rows]
    if get_settings().ai_embeddings and _has_vector(conn):
        try:
            qv = str(providers.embed(query))
            sem = db.all_(
                "select c.content from knowledge_chunks c join knowledge_documents d on d.id = c.document_id "
                "where c.institute_id = %s and d.is_published and c.embedding is not null "
                "and (d.valid_until is null or d.valid_until >= current_date) "
                "order by c.embedding <=> %s::vector limit %s", (institute_id, qv, limit), conn)
            found = list(dict.fromkeys([r["content"] for r in sem] + found))[:limit]
        except Exception as e:
            log.warning("semantic search failed, FTS only: %s", type(e).__name__)
    return found


def course_catalogue(conn: Connection, institute_id: UUID, limit: int = 40) -> str:
    rows = db.all_(
        """
        select c.name, c.description, c.duration, c.fee_amount, c.fee_currency, c.fee_notes, c.eligibility, c.mode,
               coalesce(string_agg(b.name || ': ' || b.schedule
                 || coalesce(' (starts ' || to_char(b.start_date, 'DD Mon YYYY') || ')', '')
                 || coalesce(', seats left ' || b.seats_available, ''), '; ' order by b.start_date), '') as batches
        from courses c
        left join batches b on b.course_id = c.id and b.is_active
        where c.institute_id = %s and c.is_active
        group by c.id order by c.name limit %s
        """,
        (institute_id, limit), conn,
    )
    lines = []
    for r in rows:
        fee = (f"{r['fee_currency']} {r['fee_amount']:,.0f}" if r["fee_amount"] is not None else "fee not published")
        parts = [f"Course: {r['name']}", f"Mode: {r['mode']}", f"Fee: {fee}"]
        for k, label in (("duration", "Duration"), ("fee_notes", "Fee notes"), ("eligibility", "Eligibility"),
                         ("description", "About"), ("batches", "Batches")):
            if r[k]:
                parts.append(f"{label}: {r[k]}")
        lines.append(" | ".join(parts))
    return "\n".join(lines)
