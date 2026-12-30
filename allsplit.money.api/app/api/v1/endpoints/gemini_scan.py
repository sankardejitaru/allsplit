import logging
from typing import Optional

from fastapi import APIRouter, Depends, File, UploadFile

from app.api.deps import require_auth
from app.services.gemini_bill_service import GeminiScanError, run_gemini_bill_scan
from app.utils.audit_helpers import audit_event

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/gemini", tags=["Gemini"])


@router.post("/scan")
async def scan_bill(
    file: UploadFile = File(...),
    _: Optional[str] = Depends(require_auth),
):
    try:
        result = await run_gemini_bill_scan(file)
    except Exception as exc:
        if isinstance(exc, GeminiScanError):
            message = str(exc)
        else:
            logger.exception("Gemini bill scan failed")
            message = "Bill scan failed. Try again or add items manually."
        audit_event(
            action="scan.gemini",
            category="scan",
            status="failure",
            message=message,
            details={"filename": file.filename},
        )
        return {"success": False, "message": message, "items": []}

    items = result["items"]
    meta = result["parse_meta"]
    audit_event(
        action="scan.gemini",
        category="scan",
        status="success" if items else "failure",
        message="Bill scanned via Gemini" if items else "Gemini found no line items",
        details={
            "filename": file.filename,
            "items_count": len(items),
            "model": meta.get("model"),
            "usage": meta.get("usage"),
        },
    )
    return {
        "success": bool(items),
        "message": (
            "Bill scanned successfully"
            if items
            else "Could not detect line items. Try a clearer photo."
        ),
        **result,
    }
