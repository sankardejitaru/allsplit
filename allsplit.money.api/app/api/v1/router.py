from fastapi import APIRouter

from app.api.v1.endpoints import (
    admin,
    audit,
    auth,
    contacts,
    gemini_scan,
    health,
    otp,
    profile,
    site,
    splits,
)

api_router = APIRouter()
api_router.include_router(site.router)
api_router.include_router(health.router)
api_router.include_router(admin.router)
api_router.include_router(otp.router)
api_router.include_router(auth.router)
api_router.include_router(profile.router)
api_router.include_router(gemini_scan.router)
api_router.include_router(splits.router)
api_router.include_router(contacts.router)
api_router.include_router(audit.router)
