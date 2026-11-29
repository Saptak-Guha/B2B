"""Thin psycopg3 layer. All SQL is parameterised; never interpolate user input."""
from contextlib import contextmanager
from typing import Any, Iterator

from psycopg import Connection
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool

from .config import get_settings

_pool: ConnectionPool | None = None


def open_pool() -> ConnectionPool:
    global _pool
    if _pool is None:
        s = get_settings()
        # prepare_threshold=None keeps us compatible with Supabase's transaction pooler (pgbouncer)
        _pool = ConnectionPool(
            s.database_url, min_size=1, max_size=s.db_pool_max, open=True,
            kwargs={"row_factory": dict_row, "prepare_threshold": None, "autocommit": False},
        )
    return _pool


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


@contextmanager
def tx() -> Iterator[Connection]:
    """One transaction. Commits on success, rolls back on any exception."""
    with open_pool().connection() as conn:
        with conn.transaction():
            yield conn


def one(sql: str, params: Any = None, conn: Connection | None = None) -> dict | None:
    if conn is not None:
        return conn.execute(sql, params).fetchone()
    with tx() as c:
        return c.execute(sql, params).fetchone()


def all_(sql: str, params: Any = None, conn: Connection | None = None) -> list[dict]:
    if conn is not None:
        return conn.execute(sql, params).fetchall()
    with tx() as c:
        return c.execute(sql, params).fetchall()


def run(sql: str, params: Any = None, conn: Connection | None = None) -> int:
    if conn is not None:
        return conn.execute(sql, params).rowcount
    with tx() as c:
        return c.execute(sql, params).rowcount


__all__ = ["tx", "one", "all_", "run", "Jsonb", "open_pool", "close_pool"]
