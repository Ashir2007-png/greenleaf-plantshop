export function getCartSummaryAmounts(cartData) {
  const subtotalPaise = Math.round((cartData?.subtotal ?? 0) * 100);
  const savingsPaise = (cartData?.items ?? []).reduce((sum, item) => {
    if (item.validationMessage) return sum;
    const { price, effectivePrice } = item.product ?? {};
    if (typeof price !== "number" || typeof effectivePrice !== "number" || price <= effectivePrice) return sum;
    return sum + (Math.round(price * 100) - Math.round(effectivePrice * 100)) * item.quantity;
  }, 0);
  return {
    originalSubtotal: (subtotalPaise + savingsPaise) / 100,
    totalSavings: savingsPaise / 100,
  };
}
