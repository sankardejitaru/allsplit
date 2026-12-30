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

/** Tax and extra charges become their own lines so shares cover the full bill. */
export function buildChargeItems(parseMeta, items = []) {
  if (!parseMeta || !items.length) {
    return [];
  }

  const charges = [
    { name: "Tax", amount: toNumber(parseMeta.tax) },
    { name: "Service & other charges", amount: toNumber(parseMeta.service_charge) },
  ].filter((charge) => charge.amount > 0);

  const itemsTotal = items.reduce((sum, item) => sum + item.amount, 0);
  const chargesTotal = charges.reduce((sum, charge) => sum + charge.amount, 0);
  const billTotal = toNumber(parseMeta.total);
  const discount = toNumber(parseMeta.discount);

  // Skip charges when item prices already add up to the bill total.
  if (billTotal > 0 && chargesTotal > 0) {
    const withCharges = Math.abs(itemsTotal + chargesTotal - discount - billTotal);
    const withoutCharges = Math.abs(itemsTotal - discount - billTotal);
    if (withoutCharges < withCharges) {
      return [];
    }
  }

  return charges.map(({ name, amount }) => ({
    name,
    qty: 1,
    rate: amount,
    amount,
    price: amount,
  }));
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
