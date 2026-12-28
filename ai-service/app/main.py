from fastapi import FastAPI

from app.routers.documents import router as documents_router
from app.routers.health import router as health_router

app = FastAPI(title="CareerPilot AI", version="0.1.0")
app.include_router(health_router)
app.include_router(documents_router)
