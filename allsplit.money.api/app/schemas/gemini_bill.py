from typing import Any, Dict, List

from pydantic import BaseModel, Field


class GeminiBillItem(BaseModel):
    name: str
    qty: float = 1
    rate: float = 0
    amount: float = 0


class GeminiBillResult(BaseModel):
    """Predefined JSON shape Gemini must return for every scanned bill."""

    merchant: str = ""
    bill_date: str = ""
    currency: str = ""
    items: List[GeminiBillItem] = Field(default_factory=list)
    subtotal: float = 0
    tax: float = 0
    service_charge: float = 0
    discount: float = 0
    total: float = 0


def _obj(properties: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "type": "object",
        "properties": properties,
        "required": list(properties),
    }


def _num(description: str) -> Dict[str, str]:
    return {"type": "number", "description": description}


def _str(description: str) -> Dict[str, str]:
    return {"type": "string", "description": description}


GEMINI_BILL_SCHEMA: Dict[str, Any] = _obj({
    "merchant": _str("Shop or restaurant name, or empty string"),
    "bill_date": _str("Bill date as YYYY-MM-DD, or empty string"),
    "currency": _str("ISO currency code such as INR, or empty string"),
    "items": {
        "type": "array",
        "items": _obj({
            "name": _str("Item name"),
            "qty": _num("Quantity"),
            "rate": _num("Unit price"),
            "amount": _num("Line total"),
        }),
    },
    "subtotal": _num("Sum of items before tax and charges"),
    "tax": _num("Total tax added on top of item prices"),
    "service_charge": _num("Service, packing and other extra charges"),
    "discount": _num("Bill-level discount as a positive number"),
    "total": _num("Final amount payable"),
})
