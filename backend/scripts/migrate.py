"""Apply supabase/migrations/*.sql in order, once each. Use when not using the Supabase CLI.

    python backend/scripts/migrate.py            # uses DATABASE_URL
Each file runs in its own transaction and is recorded in public.schema_migrations.
"""
import os
import sys
from pathlib import Path

import psycopg

MIGRATIONS = Path(__file__).resolve().parents[2] / "supabase" / "migrations"


def main() -> None:
    url = os.environ.get("DATABASE_URL") or sys.exit("DATABASE_URL is not set")
    with psycopg.connect(url) as conn:
        conn.execute("create table if not exists public.schema_migrations "
                     "(name text primary key, applied_at timestamptz not null default now())")
        conn.commit()
        done = {r[0] for r in conn.execute("select name from public.schema_migrations")}
        for f in sorted(MIGRATIONS.glob("*.sql")):
            if f.name in done:
                continue
            with conn.transaction():
                conn.execute(f.read_text(encoding="utf8"))
                conn.execute("insert into public.schema_migrations (name) values (%s)", (f.name,))
            print("applied", f.name)
    print("migrations up to date")


if __name__ == "__main__":
    main()
