import test from "node:test";
import assert from "node:assert/strict";
import { returnedQuantities, returnRefundAmount, validateReturnItems } from "../utils/returnItems.js";

test("partial returns refund the original paid total exactly across products and quantities", () => {
  const order = {
    items: [{ quantity: 2, unitAmount: 100 }, { quantity: 1, unitAmount: 250 }],
    total: 421.17,
    returnHistory: [],
  };
  const first = [{ itemIndex: 0, quantity: 1 }];
  const firstRefund = returnRefundAmount(order, validateReturnItems(order, first));
  order.returnHistory.push({ status: "approved", items: first });
  const second = [{ itemIndex: 1, quantity: 1 }];
  const secondRefund = returnRefundAmount(order, validateReturnItems(order, second));
  order.returnHistory.push({ status: "approved", items: second });
  const third = [{ itemIndex: 0, quantity: 1 }];
  const thirdRefund = returnRefundAmount(order, validateReturnItems(order, third));
  assert.equal(Math.round((firstRefund + secondRefund + thirdRefund) * 100), 42117);
  assert.deepEqual(returnedQuantities(order), [1, 1]);
  assert.throws(() => validateReturnItems(order, [{ itemIndex: 1, quantity: 1 }]), /quantity/);
  assert.throws(() => validateReturnItems(order, [{ itemIndex: 0, quantity: 1 }, { itemIndex: 0, quantity: 1 }]), /duplicate/);
  assert.throws(() => validateReturnItems(order, [{ itemIndex: 0, quantity: 1.5 }]), /quantity/);
});

test("rejected returns do not consume quantity and zero-value orders are safe", () => {
  const order = { items: [{ quantity: 2, unitAmount: 0 }], total: 1, returnHistory: [{ status: "rejected", items: [{ itemIndex: 0, quantity: 2 }] }] };
  assert.deepEqual(returnedQuantities(order), [0]);
  assert.equal(returnRefundAmount(order, validateReturnItems(order, [{ itemIndex: 0, quantity: 1 }])), 0.5);
});
