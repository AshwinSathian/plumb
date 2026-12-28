import uuid

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse

from . import config, db
from .security import require_user

router = APIRouter()
ORDER = {"newest": "created_at DESC, id DESC", "reference": "reference, id"}
carrier = httpx.AsyncClient(base_url="https://api.carrier.example", timeout=5)


@router.get("/v1/parcels")
async def list_parcels(sort: str = "newest", limit: int = Query(50, ge=1, le=100), user_id: int = Depends(require_user)):
    if sort not in ORDER:
        raise HTTPException(422, "sort: newest or reference")
    rows = await db.pool.fetch(
        "SELECT id, reference, status, created_at FROM parcels WHERE owner_id = $1 ORDER BY " + ORDER[sort] + " LIMIT $2",
        user_id, limit,
    )
    return {"data": [dict(r) for r in rows]}


@router.get("/v1/parcels/{parcel_id}/position")
async def position(parcel_id: int, user_id: int = Depends(require_user)):
    reference = await db.pool.fetchval("SELECT reference FROM parcels WHERE id = $1 AND owner_id = $2", parcel_id, user_id)
    if reference is None:
        raise HTTPException(404, "No such parcel")
    answer = await carrier.get("/positions", params={"reference": reference})
    if answer.status_code != 200:
        raise HTTPException(502, "The carrier did not answer")
    return {"position": answer.json()["position"]}


@router.get("/v1/proofs/{proof_id}")
async def proof(proof_id: uuid.UUID, user_id: int = Depends(require_user)):
    name = await db.pool.fetchval(
        "SELECT p.name FROM proofs p JOIN parcels c ON c.id = p.parcel_id WHERE p.id = $1 AND c.owner_id = $2", proof_id, user_id,
    )
    if name is None:
        raise HTTPException(404, "No such proof")
    path = (config.PROOF_DIR / f"{proof_id}.jpg").resolve()
    if not path.is_relative_to(config.PROOF_DIR):
        raise HTTPException(404, "No such proof")
    return FileResponse(path, media_type="image/jpeg", filename="proof.jpg")
