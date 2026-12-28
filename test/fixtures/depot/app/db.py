import asyncpg

from . import config

pool: asyncpg.Pool | None = None


async def connect() -> None:
    global pool
    pool = await asyncpg.create_pool(config.DATABASE_URL, min_size=1, max_size=10, command_timeout=5)


async def close() -> None:
    if pool:
        await pool.close()
