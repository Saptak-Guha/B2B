import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response

from . import db, worker
from .config import get_settings
from .routers import account, admin, analytics, catalog, conversations, institutes, leads, public, scheduling
from .security import redact

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("admitflow")
STATIC = Path(__file__).resolve().parent.parent / "static"
PUBLIC_PREFIX = "/api/v1/public/"


@asynccontextmanager
async def lifespan(app: FastAPI):
    s = get_settings()
    if s.is_production and s.ai_provider == "mock":
        raise RuntimeError("AI_PROVIDER=mock is not allowed in production")
    db.open_pool()
    stop = worker.start() if s.run_worker else None
    yield
    if stop:
        stop.set()
    db.close_pool()


settings = get_settings()
app = FastAPI(title="AdmitFlow AI API", version="1.0.0", lifespan=lifespan,
              docs_url=None if settings.is_production else "/docs",
              redoc_url=None, openapi_url=None if settings.is_production else "/openapi.json")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
    allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
    allow_headers=["authorization", "content-type"],
    max_age=600,
)


@app.middleware("http")
async def public_cors_and_headers(request: Request, call_next):
    """Widget endpoints are called from customers' websites: reflect the origin here; the endpoint
    itself enforces the institute's domain allow-list. Dashboard routes use the strict CORS above."""
    origin = request.headers.get("origin")
    is_public = request.url.path.startswith(PUBLIC_PREFIX)
    if is_public and request.method == "OPTIONS":
        resp = Response(status_code=204)
    else:
        resp = await call_next(request)
    if is_public and origin:
        resp.headers["Access-Control-Allow-Origin"] = origin
        resp.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        resp.headers["Access-Control-Allow-Headers"] = "content-type"
        resp.headers["Vary"] = "Origin"
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    if not request.url.path.endswith("widget.js"):
        resp.headers["X-Frame-Options"] = "DENY"
    if settings.is_production:
        resp.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return resp


@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception):
    log.error("unhandled %s on %s: %s", type(exc).__name__, request.url.path, redact(str(exc))[:500])
    return JSONResponse({"detail": "Internal server error"}, status_code=500)


for r in (institutes.router, catalog.router, leads.router, conversations.router, scheduling.router,
          analytics.router, account.router, public.router, admin.router):
    app.include_router(r, prefix="/api/v1")


@app.get("/health")
def health():
    db.one("select 1 as ok")
    return {"status": "ok"}


@app.get("/widget.js")
def widget_js():
    return FileResponse(STATIC / "widget.js", media_type="application/javascript",
                        headers={"Cache-Control": "public, max-age=300"})
