from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, DeclarativeBase
from config import settings

# AI-чат держит сессию на время вызова модели; без запаса пула остальные API «висят».
engine = create_engine(
    settings.database_url,
    pool_pre_ping=True,
    pool_size=20,
    max_overflow=30,
    pool_timeout=30,
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

class Base(DeclarativeBase):
    pass

async def get_db():
    # Async generator so the dependency cleanup does not wait for a worker
    # thread from the sync endpoint threadpool. Sync cleanup can deadlock when
    # a burst of sync requests fills the threadpool while waiting for DB
    # connections that are only returned by those cleanups.
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()