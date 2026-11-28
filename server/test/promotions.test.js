import test from "node:test";
import assert from "node:assert/strict";
import { applyOfferToProduct } from "../utils/catalog.js";
import { topupWallet } from "../controllers/walletController.js";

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
    // Regular: 1000, existing discount: 850 (15% off), offer: 20% off (800)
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
    // Regular: 1000, existing discount: 700 (30% off), offer: 20% off (800)
    const product = { _id: "prod1", price: 1000, discountPrice: 700 };
    const offer = {
      _id: "off1",
      title: "20% Category Offer",
      discountPercentage: 20,
      offerType: "category",
    };
    const result = applyOfferToProduct(product, offer);
    // Must NOT be 700 * 0.8 = 560 (double discount)
    // Must NOT be 800 (worse price)
    // Must be 700 (best price for customer)
    assert.equal(result.effectivePrice, 700);
    // Active offer must be null because the offer was worse and was not applied
    assert.equal(result.activeOffer, null);
  });

  await t.test("identical discount percentage preserves active offer metadata", () => {
    // Regular: 1000, existing discount: 800 (20% off), offer: 20% off (800)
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
