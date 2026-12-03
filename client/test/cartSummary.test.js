import test from "node:test";
import assert from "node:assert/strict";
import { getCartSummaryAmounts } from "../src/utils/cartSummary.js";
import { getOrderRefundedAmount } from "../src/utils/orders.js";

test("cart summary shows original prices and deducts savings once", () => {
  const result = getCartSummaryAmounts({
    subtotal: 600,
    items: [{ product: { price: 1200, effectivePrice: 600 }, quantity: 1 }],
  });
  assert.deepEqual(result, { originalSubtotal: 1200, totalSavings: 600 });
  assert.equal(result.originalSubtotal - result.totalSavings + 99 + 30, 729);
});

test("unavailable items do not contribute savings to the payable estimate", () => {
  const result = getCartSummaryAmounts({
    subtotal: 20.02,
    items: [
      { product: { price: 15.01, effectivePrice: 10.01 }, quantity: 2 },
      { product: { price: 100, effectivePrice: 50 }, quantity: 1, validationMessage: "Unavailable" },
    ],
  });
  assert.deepEqual(result, { originalSubtotal: 30.02, totalSavings: 10 });
});

test("getOrderRefundedAmount sums processed returns and cancelled refunds without float drift", () => {
  assert.equal(
    getOrderRefundedAmount({
      status: "Delivered",
      returnHistory: [
        { status: "approved", refundStatus: "processed", refundAmount: 10.1 },
        { status: "approved", refundStatus: "processed", refundAmount: 20.2 },
        { status: "approved", refundStatus: "pending", refundAmount: 50 },
        { status: "rejected", refundAmount: 99 },
      ],
    }),
    30.3
  );

  assert.equal(
    getOrderRefundedAmount({
      status: "Cancelled",
      total: 499.95,
      payment: { status: "refunded", refundStatus: "processed" },
    }),
    499.95
  );
});
