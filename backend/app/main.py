from contextlib import asynccontextmanager

from fastapi import FastAPI, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import inspect, text

from app.config import settings
from app.database import Base, SessionLocal, engine
from app.routers import auth, conversations, knowledge, settings as settings_router, tables, webhooks
from app.security import decode_access_token
from app.seed import seed_initial_data
from app.ws import ws_manager


def _run_lightweight_migrations() -> None:
    insp = inspect(engine)
    if "audit_logs" in insp.get_table_names():
        cols = {c["name"] for c in insp.get_columns("audit_logs")}
        col_type = "JSON" if engine.dialect.name == "postgresql" else "TEXT"
        with engine.begin() as conn:
            if "before_data" not in cols:
                conn.execute(text(f"ALTER TABLE audit_logs ADD COLUMN before_data {col_type}"))
            if "after_data" not in cols:
                conn.execute(text(f"ALTER TABLE audit_logs ADD COLUMN after_data {col_type}"))


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(bind=engine)
    _run_lightweight_migrations()
    db = SessionLocal()
    try:
        seed_initial_data(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    lifespan=lifespan,
    docs_url="/docs" if settings.DEMO_MODE else None,
    redoc_url="/redoc" if settings.DEMO_MODE else None,
    openapi_url="/openapi.json" if settings.DEMO_MODE else None,
)

origins = [o.strip() for o in settings.CORS_ORIGINS.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(tables.router)
app.include_router(knowledge.router)
app.include_router(conversations.router)
app.include_router(settings_router.router)
app.include_router(webhooks.router)


@app.get("/api/health")
def health_check():
    return {"status": "ok", "app": settings.APP_NAME, "demo_mode": settings.DEMO_MODE}


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket, token: str = Query(default="")):
    try:
        decode_access_token(token)
    except Exception:
        await websocket.close(code=1008)
        return

    await ws_manager.connect(websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket)
