export function activeItemQuantity(item) {
  return Math.max(0, Number(item?.quantity || 0) - Number(item?.cancelledQuantity || 0));
}

export function returnedQuantities(order) {
  const quantities = order.items.map(() => 0);
  for (const request of order.returnHistory || []) {
    if (request.status !== "approved") continue;
    const items = request.items?.length
      ? request.items
      : order.items.map((item, itemIndex) => ({
          itemIndex,
          quantity: activeItemQuantity(item),
        }));
    for (const { itemIndex, quantity } of items) {
      if (quantities[itemIndex] !== undefined) quantities[itemIndex] += quantity;
    }
  }
  return quantities;
}

export function validateReturnItems(order, requestedItems) {
  if (!Array.isArray(requestedItems) || requestedItems.length === 0) {
    throw new Error("Select at least one item to return");
  }
  const returned = returnedQuantities(order);
  const seen = new Set();
  return requestedItems.map(({ itemIndex, quantity } = {}) => {
    if (
      !Number.isInteger(itemIndex) ||
      itemIndex < 0 ||
      itemIndex >= order.items.length ||
      seen.has(itemIndex)
    ) {
      throw new Error("Invalid or duplicate return item");
    }
    const maxReturnable = activeItemQuantity(order.items[itemIndex]) - returned[itemIndex];
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > maxReturnable) {
      throw new Error("Invalid return quantity");
    }
    seen.add(itemIndex);
    return { itemIndex, quantity };
  });
}

export function returnRefundAmount(order, selectedItems) {
  const returned = returnedQuantities(order);
  const totalPaise = Math.round(order.total * 100);
  const weights = order.items.map((item) => Math.round(item.unitAmount * 100));
  let totalWeight = order.items.reduce(
    (sum, item, i) => sum + weights[i] * activeItemQuantity(item),
    0
  );
  if (totalWeight === 0) {
    weights.fill(1);
    totalWeight = order.items.reduce((sum, item) => sum + activeItemQuantity(item), 0);
  }
  if (totalWeight === 0) return 0;

  let offset = 0;
  let refund = 0;
  const quantities = new Map(selectedItems.map((item) => [item.itemIndex, item.quantity]));
  order.items.forEach((item, index) => {
    const activeQty = activeItemQuantity(item);
    const start = offset + returned[index] * weights[index];
    const end = start + (quantities.get(index) || 0) * weights[index];
    refund +=
      Math.round((totalPaise * end) / totalWeight) -
      Math.round((totalPaise * start) / totalWeight);
    offset += activeQty * weights[index];
  });
  return refund / 100;
}
