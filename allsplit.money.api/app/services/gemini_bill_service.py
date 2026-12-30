import asyncio
import base64
import json
import logging
import math
import re
import urllib.error
import urllib.request
from io import BytesIO
from typing import Any, Dict, Optional, Tuple
from urllib.parse import quote

from fastapi import UploadFile

from app.core.config import get_settings
from app.schemas.gemini_bill import GEMINI_BILL_SCHEMA, GeminiBillItem, GeminiBillResult

logger = logging.getLogger(__name__)

_API_ROOT = "https://generativelanguage.googleapis.com/v1beta/models"
_MAX_UPLOAD_BYTES = 10 * 1024 * 1024
_THINKING_LEVELS = {"minimal", "low", "medium", "high"}

_INSTRUCTIONS = (
    "Extract the bill or receipt in this document into the given JSON schema. "
    "Use only what is printed; never invent items. "
    "items holds purchased products, food and services only. "
    "Put taxes, service or packing charges, and discounts in their own fields, not in items. "
    "tax is only tax added on top of item prices; use 0 when prices already include tax. "
    "Use qty 1 when no quantity is printed. "
    "If rate or amount is missing, derive it from the other and qty. "
    "Use empty strings and 0 for anything not shown. "
    "Return an empty items list if the document is not a readable bill."
)


class GeminiScanError(Exception):
    """Error whose message is safe to show to the app user."""


def _prepare_document(data: bytes, max_side: int) -> Tuple[bytes, str]:
    if data[:5] == b"%PDF-":
        return data, "application/pdf"

    from PIL import Image, ImageOps

    try:
        with Image.open(BytesIO(data)) as source:
            image = ImageOps.exif_transpose(source).convert("RGB")
    except Exception as exc:
        raise GeminiScanError("Unsupported file. Use a photo or PDF of the bill.") from exc

    image.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    buffer = BytesIO()
    image.save(buffer, format="JPEG", quality=82, optimize=True)
    return buffer.getvalue(), "image/jpeg"


def _build_request(data: bytes, mime: str, settings) -> Dict[str, Any]:
    generation_config: Dict[str, Any] = {
        "responseMimeType": "application/json",
        "responseJsonSchema": GEMINI_BILL_SCHEMA,
        "maxOutputTokens": settings.gemini_max_output_tokens,
    }
    level = (settings.gemini_thinking_level or "").strip().lower()
    if level in _THINKING_LEVELS:
        generation_config["thinkingConfig"] = {"thinkingLevel": level.upper()}

    return {
        "systemInstruction": {"parts": [{"text": _INSTRUCTIONS}]},
        "contents": [
            {
                "role": "user",
                "parts": [
                    {
                        "inlineData": {
                            "mimeType": mime,
                            "data": base64.b64encode(data).decode("ascii"),
                        }
                    },
                    {"text": "Extract this bill."},
                ],
            }
        ],
        "generationConfig": generation_config,
    }


def _call_gemini(payload: Dict[str, Any], settings) -> Dict[str, Any]:
    model = quote(settings.gemini_model.strip(), safe="")
    request = urllib.request.Request(
        f"{_API_ROOT}/{model}:generateContent",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": settings.gemini_api_key.strip(),
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=settings.gemini_timeout_seconds) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")[:500]
        logger.error("Gemini API error %s: %s", exc.code, body)
        if exc.code == 429:
            raise GeminiScanError("Bill scanning is busy. Try again in a minute.") from exc
        raise GeminiScanError("Bill scanning service failed. Try again or add items manually.") from exc
    except (urllib.error.URLError, TimeoutError) as exc:
        logger.error("Gemini API unreachable: %s", exc)
        raise GeminiScanError("Could not reach the bill scanning service. Try again.") from exc


def _parse_response(response: Dict[str, Any]) -> GeminiBillResult:
    candidates = response.get("candidates") or []
    if not candidates:
        logger.warning("Gemini returned no candidates: %s", response.get("promptFeedback"))
        raise GeminiScanError("Could not read this bill. Try a clearer photo.")

    candidate = candidates[0]
    if candidate.get("finishReason") == "MAX_TOKENS":
        logger.warning("Gemini output hit GEMINI_MAX_OUTPUT_TOKENS")
        raise GeminiScanError("This bill was too long to read. Try again or add items manually.")

    parts = (candidate.get("content") or {}).get("parts") or []
    text = "".join(part.get("text", "") for part in parts if not part.get("thought"))
    if not text.strip():
        raise GeminiScanError("Could not read this bill. Try a clearer photo.")

    try:
        return GeminiBillResult.model_validate_json(text)
    except ValueError as exc:
        logger.error("Gemini returned invalid bill JSON: %s", exc)
        raise GeminiScanError("Could not read this bill. Try a clearer photo.") from exc


def _positive(value: float) -> float:
    return value if math.isfinite(value) and value > 0 else 0.0


def _normalize_item(raw: GeminiBillItem) -> Optional[Dict[str, Any]]:
    name = re.sub(r"\s+", " ", raw.name).strip()
    qty = _positive(raw.qty) or 1.0
    rate = _positive(raw.rate)
    amount = _positive(raw.amount)

    if not name or (rate <= 0 and amount <= 0):
        return None

    if amount <= 0:
        amount = qty * rate
    # The app recomputes totals as qty * rate, so keep them consistent.
    if rate <= 0 or abs(qty * rate - amount) > 0.05:
        rate = amount / qty

    return {
        "name": name,
        "qty": qty,
        "rate": round(rate, 2),
        "amount": round(amount, 2),
    }


def _run_gemini_sync(data: bytes) -> Dict[str, Any]:
    settings = get_settings()
    if not settings.gemini_api_key.strip():
        logger.error("GEMINI_API_KEY is not configured")
        raise GeminiScanError("Bill scanning is not set up yet. Add items manually.")

    document, mime = _prepare_document(data, settings.gemini_max_image_side)
    response = _call_gemini(_build_request(document, mime, settings), settings)
    bill = _parse_response(response)

    items = [item for item in map(_normalize_item, bill.items) if item]
    usage = response.get("usageMetadata") or {}

    parse_meta = {
        "strategy": "gemini_structured_output",
        "header_detected": True,
        "items_found": len(items),
        "model": settings.gemini_model,
        "merchant": bill.merchant.strip(),
        "bill_date": bill.bill_date.strip(),
        "currency": bill.currency.strip(),
        "subtotal": round(_positive(bill.subtotal), 2),
        "tax": round(_positive(bill.tax), 2),
        "service_charge": round(_positive(bill.service_charge), 2),
        "discount": round(abs(bill.discount), 2) if math.isfinite(bill.discount) else 0.0,
        "total": round(_positive(bill.total), 2),
        "usage": {
            "input_tokens": usage.get("promptTokenCount"),
            "output_tokens": usage.get("candidatesTokenCount"),
            "thinking_tokens": usage.get("thoughtsTokenCount"),
            "total_tokens": usage.get("totalTokenCount"),
        },
    }

    logger.info(
        "Gemini bill scan parsed %s items with %s tokens=%s",
        len(items),
        settings.gemini_model,
        parse_meta["usage"],
    )
    return {"items": items, "parse_meta": parse_meta, "source": "gemini"}


async def run_gemini_bill_scan(file: UploadFile) -> Dict[str, Any]:
    data = await file.read(_MAX_UPLOAD_BYTES + 1)
    if not data:
        raise GeminiScanError("Uploaded file is empty")
    if len(data) > _MAX_UPLOAD_BYTES:
        raise GeminiScanError("File is too large. Use a file under 10 MB.")
    return await asyncio.to_thread(_run_gemini_sync, data)
