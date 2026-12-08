export function weightOrderItems(items) {
  const priceWeights = items.map((item) => Math.max(0, Math.round(Number(item.unitAmount || 0) * 100)));
  const weights = priceWeights.some(Boolean) ? priceWeights : items.map(() => 1);
  let totalWeight = 0;
  const lines = items.map((item, index) => {
    const weight = weights[index];
    const offset = totalWeight;
    totalWeight += weight * Number(item.quantity || 0);
    return { weight, offset };
  });
  return { lines, totalWeight };
}

export function allocateOrderAmount(totalPaise, line, firstUnit, quantity, totalWeight) {
  if (totalWeight <= 0 || totalPaise <= 0 || quantity <= 0) return 0;
  const start = line.offset + firstUnit * line.weight;
  const end = start + quantity * line.weight;
  return Math.round((totalPaise * end) / totalWeight) - Math.round((totalPaise * start) / totalWeight);
}
