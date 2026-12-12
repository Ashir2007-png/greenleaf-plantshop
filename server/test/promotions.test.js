import test from "node:test";
import assert from "node:assert/strict";
import { applyOfferToProduct } from "../utils/catalog.js";
import { topupWallet } from "../controllers/walletController.js";
import { validateCoupon } from "../controllers/couponController.js";
import Coupon from "../models/Coupon.js";
import { createCoupon, updateCoupon } from "../services/couponService.js";

test("coupon creation and updates reject fractional usage limits", async (t) => {
  const coupon = {
    discountType: "percentage", discountValue: 10, usageLimit: 100, userUsageLimit: 1,
    save() { assert.fail("An invalid limit must not be saved"); },
  };
  t.mock.method(Coupon, "findOne", (filter) => filter.code
    ? { select: () => ({ lean: async () => null }) }
    : Promise.resolve(coupon));
  t.mock.method(Coupon, "create", async () => assert.fail("An invalid coupon must not be created"));

  for (const usageLimits of [{ usageLimit: "1.9" }, { userUsageLimit: 1.9 }]) {
    const creation = await createCoupon({ code: "WHOLE", discountValue: 10, ...usageLimits });
    const update = await updateCoupon({ id: "coupon-id", ...usageLimits });
    for (const response of [creation, update]) {
      assert.equal(response.status, 400);
      assert.match(response.body.message, /whole number/);
    }
  }
});

test("coupon validation returns the payable breakdown used for checkout", async (t) => {
  const originalFindOne = Coupon.findOne;
  t.after(() => { Coupon.findOne = originalFindOne; });
  Coupon.findOne = async () => ({
    _id: "coupon1", code: "SAVE10", discountType: "percentage", discountValue: 10,
    minOrderAmount: 0, maxDiscountAmount: 0, expiryDate: new Date("2099-01-01"),
    userUsageLimit: 1, usedBy: [],
  });
  const res = {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await validateCoupon({ user: { _id: "user1" }, body: { code: "SAVE10", subtotal: 1000 } }, res);

  assert.equal(res.body.discountAmount, 100);
  assert.deepEqual(res.body.breakdown, {
    subtotal: 1000, discount: 100, discountedSubtotal: 900, shipping: 99,
    tax: 45, taxRate: 0.05, total: 1044, totalPaise: 104400,
  });
});

test("coupon validation compares minOrderAmount safely in integer paise", async (t) => {
  const originalFindOne = Coupon.findOne;
  t.after(() => { Coupon.findOne = originalFindOne; });
  Coupon.findOne = async () => ({
    _id: "coupon2", code: "MIN500", discountType: "flat", discountValue: 50,
    minOrderAmount: 0.3, maxDiscountAmount: 0, expiryDate: new Date("2099-01-01"),
    userUsageLimit: 1, usedBy: [],
  });
  const res = {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await validateCoupon({ user: { _id: "user1" }, body: { code: "MIN500", subtotal: 0.1 + 0.2 } }, res);
  assert.equal(res.body.valid, true);
  assert.equal(res.body.discountAmount, 0.3);
});

test("Promotional Offers: applyOfferToProduct price resolution and edge cases", async (t) => {
  await t.test("null or missing product returns zero price and null offer", () => {
    assert.deepEqual(applyOfferToProduct(null), { effectivePrice: 0, activeOffer: null });
    assert.deepEqual(applyOfferToProduct(undefined), { effectivePrice: 0, activeOffer: null });
  });

  await t.test("product with regular price and no offer returns base price", () => {
    const product = { price: 1000 };
    const result = applyOfferToProduct(product, null);
    assert.equal(result.effectivePrice, 1000);
    assert.equal(result.activeOffer, null);
  });

  await t.test("product with active offer calculates correct discounted price", () => {
    const product = { _id: "prod1", price: 1000 };
    const offer = {
      _id: "off1",
      title: "Spring Bloom",
      discountPercentage: 20,
      offerType: "product",
    };
    const result = applyOfferToProduct(product, offer);
    assert.equal(result.effectivePrice, 800);
    assert.deepEqual(result.activeOffer, {
      _id: "off1",
      title: "Spring Bloom",
      discountPercentage: 20,
      offerType: "product",
    });
  });

  await t.test("offer discount is better than existing product discount", () => {
    const product = { _id: "prod1", price: 1000, discountPrice: 850 };
    const offer = {
      _id: "off1",
      title: "Super Sale",
      discountPercentage: 20,
      offerType: "category",
    };
    const result = applyOfferToProduct(product, offer);
    assert.equal(result.effectivePrice, 800);
    assert.deepEqual(result.activeOffer, {
      _id: "off1",
      title: "Super Sale",
      discountPercentage: 20,
      offerType: "category",
    });
  });

  await t.test("existing product discount is better than offer discount (avoids double discounting and clears activeOffer)", () => {
    const product = { _id: "prod1", price: 1000, discountPrice: 700 };
    const offer = {
      _id: "off1",
      title: "20% Category Offer",
      discountPercentage: 20,
      offerType: "category",
    };
    const result = applyOfferToProduct(product, offer);
    assert.equal(result.effectivePrice, 700);
    assert.equal(result.activeOffer, null);
  });

  await t.test("identical discount percentage preserves active offer metadata", () => {
    const product = { _id: "prod1", price: 1000, discountPrice: 800 };
    const offer = {
      _id: "off1",
      title: "20% Promo",
      discountPercentage: 20,
      offerType: "product",
    };
    const result = applyOfferToProduct(product, offer);
    assert.equal(result.effectivePrice, 800);
    assert.equal(result.activeOffer?.title, "20% Promo");
  });

  await t.test("prevents negative prices and handles high discount percentages", () => {
    const product = { price: 500 };
    const freeOffer = { discountPercentage: 100, title: "100% Promo", offerType: "product" };
    assert.equal(applyOfferToProduct(product, freeOffer).effectivePrice, 0);

    const over100Offer = { discountPercentage: 150, title: "Excessive Promo", offerType: "product" };
    assert.equal(applyOfferToProduct(product, over100Offer).effectivePrice, 0);

    const negativePriceProduct = { price: -50 };
    assert.equal(applyOfferToProduct(negativePriceProduct, freeOffer).effectivePrice, 0);
  });

  await t.test("invalid or non-positive offer percentages are safely ignored", () => {
    const product = { price: 600 };
    assert.equal(applyOfferToProduct(product, { discountPercentage: 0 }).effectivePrice, 600);
    assert.equal(applyOfferToProduct(product, { discountPercentage: -10 }).effectivePrice, 600);
    assert.equal(applyOfferToProduct(product, { discountPercentage: "invalid" }).effectivePrice, 600);
  });
});

test("Wallet Topup: Security restrictions on direct top-up endpoint", async (t) => {
  const originalEnv = process.env.NODE_ENV;
  t.after(() => {
    process.env.NODE_ENV = originalEnv;
  });

  function mockRes() {
    return {
      statusCode: 200,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(data) {
        this.body = data;
        return this;
      },
    };
  }

  await t.test("rejects unauthenticated requests with 401", async () => {
    const req = { user: null, body: { amount: 500 } };
    const res = mockRes();
    await topupWallet(req, res);
    assert.equal(res.statusCode, 401);
  });

  await t.test("blocks non-admin direct top-up in production with 403", async () => {
    process.env.NODE_ENV = "production";
    const req = {
      user: { _id: "user123", role: "customer" },
      body: { amount: 500 },
    };
    const res = mockRes();
    await topupWallet(req, res);
    assert.equal(res.statusCode, 403);
    assert.match(res.body.message, /disabled in production/i);
  });

  await t.test("rejects invalid amounts with 400", async () => {
    process.env.NODE_ENV = "development";
    for (const badAmount of [0, -100, 50001, "invalid", null]) {
      const req = {
        user: { _id: "user123", role: "customer" },
        body: { amount: badAmount },
      };
      const res = mockRes();
      await topupWallet(req, res);
      assert.equal(res.statusCode, 400);
    }
  });
});
