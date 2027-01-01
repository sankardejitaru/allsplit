import { apiMultipart } from "./apiClient";
import { buildScanUpload, prepareBillImage } from "../utils/billImageUtils";

const SCAN_ENDPOINTS = ["/gemini/scan"];

function toNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function resolveUnitPrice(entry) {
  const qty = toNumber(entry.qty, 1) || 1;
  const rate = toNumber(entry.rate, 0);
  const amount = toNumber(entry.amount ?? entry.price, 0);

  if (rate > 0) {
    return rate;
  }

  if (amount > 0 && qty > 0) {
    return Number((amount / qty).toFixed(2));
  }

  return 0;
}

function resolveLineTotal(entry, unitPrice) {
  const amount = toNumber(entry.amount ?? entry.price, 0);
  if (amount > 0) {
    return amount;
  }

  const qty = toNumber(entry.qty, 1);
  return Number((qty * unitPrice).toFixed(2));
}

export function normalizeScanItems(items = []) {
  return items
    .map((entry) => {
      const name = String(entry.name || entry.item || "").trim();
      const qty = toNumber(entry.qty, 1) || 1;
      const rate = resolveUnitPrice(entry);
      const amount = resolveLineTotal(entry, rate);

      return {
        name,
        qty,
        rate,
        amount,
        price: rate,
      };
    })
    .filter((entry) => entry.name && entry.amount > 0);
}

function buildScanMessage(data, itemCount) {
  if (itemCount > 0) {
    const parseMeta = data.parse_meta || {};
    if (parseMeta.header_detected === false) {
      return `Detected ${itemCount} items without a standard bill header. Review before saving.`;
    }
    return `Detected ${itemCount} items from bill.`;
  }

  return data.message || data.detail || "Could not read items from bill";
}

function normalizeScanResponse(data) {
  if (!data) {
    return { success: false, message: "No response from scan service", items: [] };
  }

  const items = normalizeScanItems(data.items);
  const parseMeta = data.parse_meta || null;

  if (items.length > 0) {
    return {
      success: true,
      items,
      parse_meta: parseMeta,
      source: data.source,
      message: buildScanMessage(data, items.length),
    };
  }

  return {
    success: false,
    message: buildScanMessage(data, 0),
    items: [],
    parse_meta: parseMeta,
  };
}

const CHARGE_NAME_TAX = "tax";
const CHARGE_NAME_SERVICE = "service & other charges";
const CHARGE_NAME_SERVICE_ALIAS = "service charge";
const CHARGE_NAME_DISCOUNT = "discount";

function lineAmount(item) {
  const qty = toNumber(item.qty, 1) || 1;
  const price = toNumber(item.price ?? item.rate, 0);
  const amount = toNumber(item.amount, 0);
  if (amount !== 0 && (item.price == null && item.rate == null)) {
    return amount;
  }
  return Number((qty * price).toFixed(2)) || amount;
}

function chargeKind(name) {
  const normalized = String(name || "").trim().toLowerCase();
  if (normalized === CHARGE_NAME_TAX) {
    return "tax";
  }
  if (normalized === CHARGE_NAME_SERVICE || normalized === CHARGE_NAME_SERVICE_ALIAS) {
    return "service_charge";
  }
  if (normalized === CHARGE_NAME_DISCOUNT) {
    return "discount";
  }
  return null;
}

export function emptyBillCharges() {
  return { tax: 0, service_charge: 0, discount: 0 };
}

export function hasBillCharges(charges = emptyBillCharges()) {
  return (
    toNumber(charges.tax) > 0 ||
    toNumber(charges.service_charge) > 0 ||
    toNumber(charges.discount) > 0
  );
}

export function splitChargeItems(items = []) {
  const charges = emptyBillCharges();
  const foodItems = [];

  items.forEach((item) => {
    const kind = chargeKind(item.name);
    if (!kind) {
      foodItems.push(item);
      return;
    }

    const amount = Math.abs(lineAmount(item));
    charges[kind] = Number((charges[kind] + amount).toFixed(2));
  });

  return { items: foodItems, charges };
}

/** Keep tax, service, and discount as totals when they belong on top of item prices. */
export function extractBillCharges(parseMeta, items = []) {
  const charges = emptyBillCharges();
  if (!parseMeta || !items.length) {
    return charges;
  }

  charges.tax = toNumber(parseMeta.tax);
  charges.service_charge = toNumber(parseMeta.service_charge);
  charges.discount = toNumber(parseMeta.discount);

  const itemsTotal = items.reduce((sum, item) => sum + toNumber(item.amount ?? lineAmount(item)), 0);
  const billTotal = toNumber(parseMeta.total);
  const withCharges = itemsTotal + charges.tax + charges.service_charge - charges.discount;

  if (billTotal > 0) {
    const alreadyIncluded = Math.abs(itemsTotal - billTotal);
    const addedOnTop = Math.abs(withCharges - billTotal);
    if (alreadyIncluded <= addedOnTop) {
      return emptyBillCharges();
    }
  }

  return charges;
}

export function chargesToSplitItems(charges = emptyBillCharges()) {
  const rows = [];
  const tax = toNumber(charges.tax);
  const service = toNumber(charges.service_charge);
  const discount = toNumber(charges.discount);

  if (tax > 0) {
    rows.push({ id: "charge-tax", name: "Tax", qty: 1, price: tax, split: "equal" });
  }
  if (service > 0) {
    rows.push({
      id: "charge-service",
      name: "Service & other charges",
      qty: 1,
      price: service,
      split: "equal",
    });
  }
  if (discount > 0) {
    rows.push({
      id: "charge-discount",
      name: "Discount",
      qty: 1,
      price: -discount,
      split: "equal",
    });
  }

  return rows;
}

async function postBillScan(path, image) {
  const { body, headers } = buildScanUpload(image);
  return apiMultipart(path, body, { headers });
}

export const SendBillScan = async (imageUri) => {
  const image = await prepareBillImage(imageUri);
  let lastError = "Bill scan failed";
  let lastParseMeta = null;

  for (const path of SCAN_ENDPOINTS) {
    const data = await postBillScan(path, image);
    const normalized = normalizeScanResponse(data);

    if (normalized.parse_meta) {
      lastParseMeta = normalized.parse_meta;
    }

    if (normalized.success) {
      return {
        ...normalized,
        source: path,
      };
    }

    lastError = normalized.message || lastError;

    if (__DEV__) {
      console.log(`AllSplit scan fallback: ${path} ->`, normalized.message);
    }
  }

  return {
    success: false,
    message: lastError,
    items: [],
    parse_meta: lastParseMeta,
  };
};
