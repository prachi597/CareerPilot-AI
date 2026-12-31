from dotenv import load_dotenv
from fastapi import FastAPI

load_dotenv()

from app.routers.documents import router as documents_router
from app.routers.health import router as health_router
from app.routers.job_matching import router as job_matching_router
from app.routers.resume_analysis import router as resume_analysis_router

app = FastAPI(title="CareerPilot AI", version="0.1.0")
app.include_router(health_router)
app.include_router(documents_router)
app.include_router(resume_analysis_router)
app.include_router(job_matching_router)
