export const SPLIT_EVERYONE = "equal";
export const SPLIT_SELECTED = "shared";
export const SPLIT_CONSUMPTION = "consumption";

const roundMoney = (value) => Math.round((Number(value) || 0) * 100) / 100;

export const getItemTotal = (item) =>
  roundMoney((Number(item.qty) || 0) * (Number(item.price) || 0));

/** Convert a saved bill item into the shape used by the bill editor. */
export function toEditorItem(item) {
  const consumers = item.consumption?.consumers || [];
  const split =
    item.split ||
    (item.split_type === SPLIT_EVERYONE || item.split_type === SPLIT_SELECTED
      ? item.split_type
      : SPLIT_CONSUMPTION);

  return {
    id: item.id || `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: item.name || "Item",
    qty: Number(item.qty) || 0,
    price: Number(item.price) || 0,
    split,
    sharedWith:
      item.sharedWith ||
      item.shared_with ||
      (split === SPLIT_SELECTED
        ? consumers.filter((c) => c.qty > 0 || c.amount > 0).map((c) => c.person_id)
        : []),
    consumers: item.consumers || (split === SPLIT_CONSUMPTION ? consumers : []),
  };
}

export function getSharers(item, people) {
  if (item.split === SPLIT_EVERYONE) {
    return people;
  }
  if (item.split === SPLIT_SELECTED) {
    const selected = new Set(item.sharedWith || []);
    return people.filter((person) => selected.has(person.id));
  }
  return [];
}

/** Split an amount equally, handing leftover paise to the first people. */
export function splitAmount(total, count) {
  if (count <= 0) {
    return [];
  }
  const cents = Math.round(total * 100);
  const base = Math.floor(cents / count);
  const remainder = cents - base * count;
  return Array.from({ length: count }, (_, i) => (base + (i < remainder ? 1 : 0)) / 100);
}

export function toSavedItem(item, people) {
  const qty = Number(item.qty) || 0;
  const price = Number(item.price) || 0;
  const total = getItemTotal(item);
  const splitType = item.split || SPLIT_EVERYONE;

  let consumers;
  let sharedWith;
  if (splitType === SPLIT_CONSUMPTION) {
    const previous = item.consumers || [];
    const kept = people.map(
      (person) => Number(previous.find((c) => c.person_id === person.id)?.qty) || 0
    );
    const fits = kept.reduce((sum, value) => sum + value, 0) <= qty + 1e-9;
    consumers = people.map((person, i) => {
      const share = fits ? kept[i] : 0;
      return {
        person_id: person.id,
        qty: share,
        unit_price: price,
        amount: roundMoney(share * price),
      };
    });
  } else {
    const sharers = getSharers({ ...item, split: splitType }, people);
    if (splitType === SPLIT_SELECTED) {
      sharedWith = sharers.map((person) => person.id);
    }
    const amounts = splitAmount(total, sharers.length);
    const byId = new Map(sharers.map((person, i) => [person.id, amounts[i]]));
    const shareQty = sharers.length ? qty / sharers.length : 0;
    consumers = people.map((person) => ({
      person_id: person.id,
      qty: byId.has(person.id) ? shareQty : 0,
      unit_price: price,
      amount: byId.get(person.id) || 0,
    }));
  }

  return {
    id: item.id,
    name: item.name,
    qty,
    price,
    total,
    split_type: splitType,
    ...(sharedWith ? { shared_with: sharedWith } : {}),
    consumption: { mode: "quantity", consumers },
  };
}

export function getShareTotals(items, people) {
  const totals = {};
  items.forEach((item) => {
    toSavedItem(item, people).consumption.consumers.forEach((consumer) => {
      totals[consumer.person_id] = roundMoney(
        (totals[consumer.person_id] || 0) + consumer.amount
      );
    });
  });
  return totals;
}
