from fastapi import APIRouter, Depends, Header, HTTPException, Response
from pydantic import BaseModel, Field

from . import db
from .security import digest, hasher, open_session, password_matches, rate_limit, require_user

router = APIRouter()


class SignIn(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=200)


class ResetConfirm(BaseModel):
    token: str = Field(max_length=100)
    password: str = Field(min_length=12, max_length=200)


@router.post("/v1/login", dependencies=[Depends(rate_limit)])
async def login(body: SignIn):
    user = await db.pool.fetchrow("SELECT id, password_hash FROM users WHERE email = $1", body.email.lower())
    if not password_matches(user and user["password_hash"], body.password):
        raise HTTPException(401, "Email or password is wrong")
    return {"session": await open_session(user["id"])}


@router.post("/v1/logout", status_code=204, dependencies=[Depends(require_user)])
async def logout(authorization: str = Header()):
    await db.pool.execute("DELETE FROM sessions WHERE token_hash = $1", digest(authorization.removeprefix("Bearer ")))
    return Response(status_code=204)


@router.post("/v1/password-reset/confirm", status_code=204, dependencies=[Depends(rate_limit)])
async def confirm_reset(body: ResetConfirm):
    async with db.pool.acquire() as conn, conn.transaction():
        user_id = await conn.fetchval("DELETE FROM reset_tokens WHERE token_hash = $1 AND expires_at > now() RETURNING user_id", digest(body.token))
        if user_id is None:
            raise HTTPException(400, "This link has expired or was already used")
        await conn.execute("UPDATE users SET password_hash = $1 WHERE id = $2", hasher.hash(body.password), user_id)
        await conn.execute("DELETE FROM sessions WHERE user_id = $1", user_id)
    return Response(status_code=204)
