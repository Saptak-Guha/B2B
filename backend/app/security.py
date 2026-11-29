import hashlib
import hmac
import re
import threading
import time
from collections import defaultdict, deque

from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException, Request, status

from .config import get_settings


class RateLimiter:
    """Sliding-window limiter keyed by arbitrary strings.

    ponytail: in-process memory; with >1 API instance move counters to Redis/Postgres.
    """

    def __init__(self) -> None:
        self._hits: dict[str, deque] = defaultdict(deque)
        self._lock = threading.Lock()

    def hit(self, key: str, limit: int, window_seconds: int) -> bool:
        now = time.monotonic()
        with self._lock:
            q = self._hits[key]
            while q and q[0] <= now - window_seconds:
                q.popleft()
            if len(q) >= limit:
                return False
            q.append(now)
            if len(self._hits) > 50_000:  # crude memory bound
                self._hits = defaultdict(deque, {k: v for k, v in self._hits.items() if v})
            return True

    def enforce(self, key: str, limit: int, window_seconds: int) -> None:
        if not self.hit(key, limit, window_seconds):
            raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many requests, please slow down")


limiter = RateLimiter()


def client_ip(request: Request) -> str:
    # Behind a single trusted reverse proxy (Caddy/Render/Railway) the left-most XFF entry is the client.
    xff = request.headers.get("x-forwarded-for")
    if xff:
        return xff.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _fernet() -> Fernet:
    return Fernet(get_settings().encryption_key.encode())


def encrypt(value: str) -> str:
    return _fernet().encrypt(value.encode()).decode()


def decrypt(token: str) -> str:
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken as e:
        raise RuntimeError("Cannot decrypt integration secret (ENCRYPTION_KEY changed?)") from e


def verify_meta_signature(body: bytes, header: str | None) -> bool:
    secret = get_settings().wa_app_secret
    if not secret or not header or not header.startswith("sha256="):
        return False
    expected = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, header[7:])


_digits = re.compile(r"\D+")


def normalize_phone(raw: str | None, default_cc: str = "91") -> str | None:
    """Return E.164 (+919876543210) or None if it doesn't look like a phone number."""
    if not raw:
        return None
    has_plus = raw.strip().startswith("+")
    d = _digits.sub("", raw)
    if not has_plus:
        d = d.lstrip("0")
        if len(d) == 10:
            d = default_cc + d
    if not 8 <= len(d) <= 15 or d[0] == "0":
        return None
    return "+" + d


_email_re = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_phone_re = re.compile(r"\+?\d[\d\s-]{8,}\d")


def redact(text: str) -> str:
    """Strip emails/phone numbers before text goes to logs."""
    return _phone_re.sub("[phone]", _email_re.sub("[email]", text or ""))


def origin_allowed(origin: str | None, allowed_domains: list[str]) -> bool:
    """Widget origin check: exact host or subdomain match. Empty list = deny."""
    if not origin or not allowed_domains:
        return False
    host = re.sub(r"^https?://", "", origin).split("/")[0].split(":")[0].lower()
    for d in allowed_domains:
        d = d.lower().strip().lstrip(".")
        if host == d or host.endswith("." + d):
            return True
    return False


def sign_token(value: str) -> str:
    """Opaque widget session token: '<value>.<hmac>'. Binds a browser to one conversation."""
    sig = hmac.new(get_settings().encryption_key.encode(), value.encode(), hashlib.sha256).hexdigest()[:32]
    return f"{value}.{sig}"


def verify_token(token: str | None) -> str | None:
    if not token or "." not in token:
        return None
    value, _ = token.rsplit(".", 1)
    return value if hmac.compare_digest(sign_token(value), token) else None
