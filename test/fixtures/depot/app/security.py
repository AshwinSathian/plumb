import hashlib
import secrets
import time

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Header, HTTPException, Request

from . import config, db

hasher = PasswordHasher()
# Checked when the address has no account, so both cases take the same time.
DECOY_HASH = hasher.hash(secrets.token_urlsafe(16))
WINDOW_S, MAX_TRIES, MAX_KEYS = 60, 10, 10_000
_tries: dict[str, tuple[int, float]] = {}


def digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def password_matches(stored: str | None, given: str) -> bool:
    try:
        hasher.verify(stored or DECOY_HASH, given)
    except VerifyMismatchError:
        return False
    return stored is not None


def rate_limit(request: Request) -> None:
    now, key = time.monotonic(), request.client.host
    if len(_tries) > MAX_KEYS:
        _tries.clear()
    count, since = _tries.get(key, (0, now))
    if now - since > WINDOW_S:
        count, since = 0, now
    if count >= MAX_TRIES:
        raise HTTPException(429, "Too many tries", headers={"Retry-After": str(WINDOW_S)})
    _tries[key] = (count + 1, since)


async def open_session(user_id: int) -> str:
    token = secrets.token_urlsafe(32)
    await db.pool.execute(
        "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(hours => $3))",
        digest(token), user_id, config.SESSION_HOURS,
    )
    return token


async def require_user(authorization: str = Header()) -> int:
    token = authorization.removeprefix("Bearer ")
    user_id = await db.pool.fetchval("SELECT user_id FROM sessions WHERE token_hash = $1 AND expires_at > now()", digest(token))
    if user_id is None:
        raise HTTPException(401, "Sign in first")
    return user_id
