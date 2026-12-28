from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import accounts, config, db, parcels


@asynccontextmanager
async def lifespan(_: FastAPI):
    await db.connect()
    yield
    await db.close()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(CORSMiddleware, allow_origins=[config.SITE_ORIGIN], allow_methods=["GET", "POST"], allow_headers=["Authorization", "Content-Type"])
app.include_router(accounts.router)
app.include_router(parcels.router)
