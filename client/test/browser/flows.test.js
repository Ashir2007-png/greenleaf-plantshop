import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";
import { HOME_HERO_IMAGE } from "../../src/config/cloudinaryAssets.js";

const clientRoot = fileURLToPath(new URL("../../", import.meta.url));
const requireServer = createRequire(new URL("../../../server/package.json", import.meta.url));
const fixtureImage = "https://res.cloudinary.com/greenleaf-browser-test/image/upload/v1/fixture.png";

function fixtureDataUrl() {
  const canvas = document.createElement("canvas");
  canvas.width = 600;
  canvas.height = 400;
  const context = canvas.getContext("2d");
  context.fillStyle = "#ff0000";
  context.fillRect(0, 0, 300, 400);
  context.fillStyle = "#0000ff";
  context.fillRect(300, 0, 300, 400);
  return canvas.toDataURL("image/png");
}

async function seedDatabase() {
  const { default: User } = await import("../../../server/models/User.js");
  const { default: Address } = await import("../../../server/models/Address.js");
  const { default: Category } = await import("../../../server/models/Category.js");
  const { default: Product } = await import("../../../server/models/Product.js");
  const { default: Order } = await import("../../../server/models/Order.js");
  const { default: Wallet } = await import("../../../server/models/Wallet.js");
  await Promise.all([User.init(), Address.init(), Category.init(), Product.init(), Order.init(), Wallet.init()]);

  const [admin, customer] = await User.create([
    { name: "Browser Admin", email: "admin@greenleaf.test", password: "FixturePassword1!", role: "admin" },
    { name: "Browser Customer", email: "buyer@greenleaf.test", password: "FixturePassword1!", role: "customer" },
  ]);
  await Address.create({
    userId: customer._id,
    fullName: customer.name,
    phone: "9999999999",
    addressLine1: "1 Test St",
    city: "Bengaluru",
    state: "Karnataka",
    postalCode: "560001",
    country: "India",
    isDefault: true,
  });
  const category = await Category.create({ name: "Browser Ferns", image: fixtureImage });
  const products = await Product.insertMany(Array.from({ length: 14 }, (_, index) => ({
    name: `Browser Fern ${index + 1}`,
    description: "Isolated browser fixture",
    category: category._id,
    price: 200 + index * 10,
    stock: 10,
    images: [fixtureImage],
    isPublished: true,
  })));

  const orders = await Order.insertMany(Array.from({ length: 10 }, (_, index) => ({
    number: `GL-BROWSER-${index + 1}`,
    user: customer._id,
    checkoutKey: `browser-order-${index + 1}`,
    address: { fullName: customer.name, phone: "9999999999", addressLine1: "1 Test St", city: "Bengaluru", state: "KA", postalCode: "560001", country: "IN" },
    items: [
      { product: products[0]._id, name: products[0].name, image: fixtureImage, unitAmount: 200, quantity: 2 },
      { product: products[1]._id, name: products[1].name, image: fixtureImage, unitAmount: 300, quantity: 1 },
    ],
    subtotal: 700,
    shipping: 0,
    tax: 0,
    discount: 0,
    total: 700,
    stockHeld: true,
    status: "Confirmed",
    payment: { method: "wallet", status: "paid" },
    createdAt: new Date(Date.UTC(2026, 0, index + 1, 21, 30)),
  })));
  await Wallet.create({ user: customer._id, balance: 10 });
  return { admin, customer, products, orders, Product, Order, Wallet };
}

test("GreenLeaf browser flows on a loopback MongoDB replica set", { timeout: 120_000 }, async (t) => {
  const uri = process.env.GREENLEAF_ORDERS_TEST_URI || "";
  assert.match(uri, /^mongodb:\/\/(?:127\.0\.0\.1|localhost):\d+(?:\/[\w-]*)?(?:\?.*)?$/);
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright-core");
  const mongoose = requireServer("mongoose");
  const jwt = requireServer("jsonwebtoken");
  const { v2: cloudinary } = requireServer("cloudinary");
  const scratch = await mkdtemp(path.join(tmpdir(), "greenleaf-browser-"));
  const cwd = process.cwd();
  const api = createServer();
  let browser;
  let vite;
  let closeEventStreams;
  let connected = false;
  t.after(async () => {
    try {
      await browser?.close();
      closeEventStreams?.();
      await vite?.close();
      api.closeAllConnections();
      if (api.listening) await new Promise((resolve) => api.close(resolve));
      if (connected) {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
      }
    } finally {
      process.chdir(cwd);
      await rm(scratch, { recursive: true, force: true });
    }
  });

  await writeFile(path.join(scratch, ".env"), "");
  process.chdir(scratch);
  await new Promise((resolve, reject) => api.listen(0, "127.0.0.1", resolve).once("error", reject));
  const apiOrigin = `http://127.0.0.1:${api.address().port}`;
  Object.assign(process.env, {
    VITE_API_URL: apiOrigin,
    JWT_SECRET: "greenleaf-isolated-browser-tests",
    CLOUDINARY_CLOUD_NAME: "greenleaf-browser-test",
    CLOUDINARY_API_KEY: "local-browser-fixture",
    CLOUDINARY_API_SECRET: "local-browser-fixture",
    RAZORPAY_KEY_ID: "rzp_test_browser_fixture",
    RAZORPAY_KEY_SECRET: "local-browser-fixture",
    RAZORPAY_WEBHOOK_SECRET: "local-browser-webhook-fixture",
  });
  vite = await createViteServer({
    root: clientRoot,
    envDir: scratch,
    cacheDir: path.join(scratch, "vite"),
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, strictPort: true, hmr: false },
  });
  await vite.listen();
  const clientOrigin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  process.env.SHOP_ORIGIN = clientOrigin;
  const uploadBytes = new Map();
  let uploadAttempts = 0;
  let failUploadAttempt = null;
  let placeholder;
  t.mock.method(cloudinary.uploader, "upload", async (source) => {
    uploadAttempts += 1;
    if (uploadAttempts === failUploadAttempt) throw new Error("Cloudinary fixture upload failed");
    const [, contentType, base64] = source.match(/^data:(image\/[^;]+);base64,(.+)$/) || [];
    assert.ok(base64, "Cloudinary adapter should receive the cropped image bytes");
    const key = `/greenleaf-browser-test/image/upload/v1/crop-${uploadBytes.size + 1}.jpg`;
    uploadBytes.set(key, { contentType, body: Buffer.from(base64, "base64") });
    return { secure_url: `https://res.cloudinary.com${key}` };
  });
  t.mock.method(cloudinary.uploader, "destroy", async () => ({ result: "ok" }));
  const localFetch = globalThis.fetch.bind(globalThis);
  let rzpOrderSeq = 0;
  const rzpOrders = new Map();
  let rzpRefundAmount = 0;
  t.mock.method(globalThis, "fetch", (input, options) => {
    const url = new URL(input?.url || String(input));
    if (url.origin === "https://api.razorpay.com") {
      if (url.pathname === "/v1/orders" && options?.method === "POST") {
        const parsed = JSON.parse(options.body || "{}");
        rzpOrderSeq += 1;
        const id = `order_rzpBrowser${rzpOrderSeq}`;
        const payId = `pay_rzpBrowser${rzpOrderSeq}`;
        const sig = createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
          .update(`${id}|${payId}`)
          .digest("hex");
        rzpOrders.set(payId, { id, payId, sig, amount: parsed.amount });
        return Promise.resolve(new Response(JSON.stringify({
          id,
          amount: parsed.amount,
          currency: "INR",
          receipt: parsed.receipt,
        }), { status: 200, headers: { "Content-Type": "application/json" } }));
      }
      const payMatch = url.pathname.match(/^\/v1\/payments\/(pay_rzpBrowser\d+)$/);
      if (payMatch && (!options?.method || options.method === "GET")) {
        const rec = rzpOrders.get(payMatch[1]);
        if (rec) {
          return Promise.resolve(new Response(JSON.stringify({
            id: rec.payId,
            order_id: rec.id,
            status: "captured",
            amount: rec.amount,
            currency: "INR",
          }), { status: 200, headers: { "Content-Type": "application/json" } }));
        }
      }
      if (url.pathname === "/v1/payments/pay_rzpBrowser1/refund" && options?.method === "POST") {
        const parsed = JSON.parse(options.body || "{}");
        rzpRefundAmount = parsed.amount;
        return Promise.resolve(new Response(JSON.stringify({
          id: "rfnd_rzpBrowser1",
          payment_id: "pay_rzpBrowser1",
          status: "pending",
          amount: rzpRefundAmount,
        }), { status: 200, headers: { "Content-Type": "application/json" } }));
      }
      if (url.pathname === "/v1/refunds/rfnd_rzpBrowser1") {
        return Promise.resolve(new Response(JSON.stringify({
          id: "rfnd_rzpBrowser1",
          payment_id: "pay_rzpBrowser1",
          status: "processed",
          amount: rzpRefundAmount,
        }), { status: 200, headers: { "Content-Type": "application/json" } }));
      }
    }
    assert.equal(url.origin, apiOrigin, `Unexpected outbound request to ${url.origin}`);
    return localFetch(input, options);
  });

  const { default: app } = await import("../../../server/app.js");
  const { closeAllCatalogEventStreams } = await import("../../../server/utils/catalogEvents.js");
  const { closeAllOrderEventStreams } = await import("../../../server/utils/orderEvents.js");
  closeEventStreams = () => {
    closeAllCatalogEventStreams();
    closeAllOrderEventStreams();
  };
  api.on("request", app);
  const dbName = `greenleaf_browser_${randomUUID().replaceAll("-", "")}`;
  await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 5000 });
  connected = true;
  const fixture = await seedDatabase();
  browser = await chromium.launch({
    executablePath: process.env.GREENLEAF_CHROME_PATH || undefined,
    headless: true,
  });

  async function openContext(options) {
    const context = await browser.newContext(options);
    context.setDefaultTimeout(8000);
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin === clientOrigin || url.origin === apiOrigin) return route.continue();
      if (url.href === "https://checkout.razorpay.com/v1/checkout.js") {
        const sigs = Object.fromEntries(
          Array.from({ length: 5 }, (_, i) => {
            const n = i + 1;
            const id = `order_rzpBrowser${n}`;
            const payId = `pay_rzpBrowser${n}`;
            const sig = createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
              .update(`${id}|${payId}`)
              .digest("hex");
            return [id, { payId, sig }];
          })
        );
        return route.fulfill({
          contentType: "application/javascript",
          body: `const SIGS = ${JSON.stringify(sigs)}; window.Razorpay = class { constructor(opts) { this.opts = opts; } on() {} open() { const entry = SIGS[this.opts.order_id] || { payId: "pay_rzpBrowser1", sig: "" }; setTimeout(() => this.opts.handler({ razorpay_order_id: this.opts.order_id, razorpay_payment_id: entry.payId, razorpay_signature: entry.sig }), 20); } };`,
        });
      }
      if (url.hostname === "res.cloudinary.com" && placeholder) {
        const upload = uploadBytes.get(url.pathname) || uploadBytes.get(url.pathname.replace(/\/image\/upload\/[^/]+\/v1\//, "/image/upload/v1/"));
        return route.fulfill(upload || { contentType: "image/png", body: placeholder });
      }
      return route.abort();
    });
    return context;
  }

  async function startSession(context, user, route) {
    const page = await context.newPage();
    await page.goto(`${clientOrigin}/login`, { waitUntil: "domcontentloaded" });
    const token = jwt.sign({ userId: String(user._id), role: user.role, tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: "10m" });
    await page.evaluate(({ token: sessionToken, userData }) => {
      localStorage.setItem("greenleafToken", sessionToken);
      localStorage.setItem("greenleafUser", JSON.stringify(userData));
    }, { token, userData: { _id: String(user._id), name: user.name, email: user.email, role: user.role } });
    await page.goto(clientOrigin + route, { waitUntil: "domcontentloaded" });
    return page;
  }

  const adminContext = await openContext({ timezoneId: "UTC" });
  const admin = await startSession(adminContext, fixture.admin, "/admin");
  placeholder = Buffer.from((await admin.evaluate(fixtureDataUrl)).split(",")[1], "base64");

  await t.test("guest Wishlist and Cart render sign-in prompts without catalog requests", async () => {
    const context = await openContext();
    try {
      const page = await context.newPage();
      const apiRequests = [];
      page.on("request", (request) => {
        const url = new URL(request.url());
        if (url.origin === apiOrigin) apiRequests.push(url.pathname);
      });
      for (const [path, heading] of [
        ["/wishlist", "Save Your Favorites"],
        ["/cart", "Sign In to View Your Cart"],
      ]) {
        await page.goto(clientOrigin + path);
        await page.getByRole("heading", { name: heading }).waitFor();
      }
      assert.deepEqual(apiRequests, []);
    } finally {
      await context.close();
    }
  });

  await t.test("direct protected routes render Login and sign-in returns to checkout without a document reload", async () => {
    const context = await openContext();
    try {
      const checkout = `/checkout?buyNow=1&productId=${fixture.products[0].id}&quantity=2`;
      const page = await context.newPage();
      for (const path of ["/orders", "/profile", "/admin/orders", checkout]) {
        await page.goto(clientOrigin + path);
        await page.getByRole("heading", { name: "Sign in to your account" }).waitFor();
        const currentUrl = new URL(page.url());
        assert.equal(currentUrl.pathname, "/login");
        assert.equal(currentUrl.searchParams.get("redirect"), path);
      }

      await page.evaluate(() => { window.loginDocumentMarker = "same-document"; });
      await page.locator("#login-email").fill(fixture.customer.email);
      await page.locator("#login-password").fill("FixturePassword1!");
      await page.getByRole("button", { name: "Sign In", exact: true }).click();
      await page.waitForURL(clientOrigin + checkout);
      await page.getByRole("heading", { name: "Checkout", exact: true }).waitFor();
      assert.equal(await page.evaluate(() => window.loginDocumentMarker), "same-document");
    } finally {
      await context.close();
    }
  });

  await t.test("the Google sign-in SDK loads on the login route only", async () => {
    const context = await openContext();
    try {
      const page = await context.newPage();
      await page.addInitScript(() => {
        window.VITE_GOOGLE_CLIENT_ID = "greenleaf-browser-test.apps.googleusercontent.com";
      });
      await page.goto(`${clientOrigin}/shop`);
      await page.getByRole("combobox", { name: "Sort by" }).waitFor();
      const sdk = page.locator("script[src*='accounts.google.com/gsi/client']");
      assert.equal(await sdk.count(), 0);
      await page.goto(`${clientOrigin}/login`);
      await sdk.first().waitFor({ state: "attached" });
      assert.equal(await sdk.count(), 1);
    } finally {
      await context.close();
    }
  });

  await t.test("the homepage preloads only the hero variant it renders", async () => {
    for (const [width, expected] of [[1365, HOME_HERO_IMAGE.desktop], [390, HOME_HERO_IMAGE.mobile]]) {
      const context = await openContext({ viewport: { width, height: 900 } });
      try {
        const page = await context.newPage();
        const heroRequests = [];
        page.on("request", (request) => {
          if (request.url().includes("hero-interior.jpg")) heroRequests.push(request.url());
        });
        await page.goto(`${clientOrigin}/shop`);
        assert.equal(await page.locator("link[rel=preload][as=image]").count(), 0);

        await page.goto(clientOrigin);
        assert.equal(await page.locator("link[rel=preload][as=image]").getAttribute("href"), expected);
        assert.equal(await page.locator(".gl-hero-photo").evaluate(async (image) => {
          await image.decode();
          return image.currentSrc;
        }), expected);
        assert.deepEqual(heroRequests, [expected]);
      } finally {
        await context.close();
      }
    }
  });

  await t.test("admin dashboard counts and recent dates agree with the database and India timezone", async () => {
    await admin.getByRole("heading", { name: "Recent Orders" }).waitFor();
    await admin.getByRole("link", { name: "GL-BROWSER-10", exact: true }).waitFor();
    const refreshButton = admin.getByRole("button", { name: "Refresh", exact: true });
    await refreshButton.waitFor();
    assert.equal(await refreshButton.isEnabled(), true);
    assert.match(await admin.locator(".gl-admin-metric-card").allTextContents().then((items) => items.join(" ")), /Total Orders\s*10/);
    assert.match(await admin.locator(".gl-admin-metric-card").allTextContents().then((items) => items.join(" ")), /Total Products\s*14/);
    const revenueText = await admin.locator(".gl-admin-revenue-card").innerText();
    assert.match(revenueText, /Store Revenue/i);
    assert.match(revenueText, /₹/);
    assert.equal(revenueText.includes("Unavailable"), false);
    assert.equal(await admin.getByRole("button", { name: "View calculation details" }).count(), 0);
    assert.equal(await admin.locator("nav[aria-label='Admin navigation']").getByRole("button", { name: /^Finance$/i }).count(), 0);
    const table = admin.getByRole("table");
    assert.match(await table.locator("tbody tr").first().innerText(), /GL-BROWSER-10[\s\S]*11 Jan 2026/);
    assert.equal(await table.locator("tbody tr").count(), 8);

    await admin.locator("nav[aria-label='Admin navigation']").getByRole("button", { name: /Sales Analytics/i }).click();
    await admin.getByRole("heading", { name: "Sales Analytics & Reports" }).waitFor();
    await admin.getByText("Gross sales", { exact: true }).waitFor();
    await admin.getByRole("button", { name: "PDF", exact: true }).waitFor();
    await admin.getByRole("button", { name: "Excel", exact: true }).waitFor();
    await admin.locator("nav[aria-label='Admin navigation']").getByRole("button", { name: "Dashboard", exact: true }).click();
    await admin.getByRole("heading", { name: "Recent Orders" }).waitFor();
  });

  await t.test("the coupon form rejects fractional usage limits before saving", async () => {
    const { default: Coupon } = await import("../../../server/models/Coupon.js");
    const page = await startSession(adminContext, fixture.admin, "/admin");
    try {
      await page.getByRole("navigation", { name: "Admin navigation" }).getByRole("button", { name: "Coupons", exact: true }).click();
      await page.getByRole("button", { name: "Create Coupon", exact: true }).click();
      const modal = page.locator(".gl-admin-modal");
      await modal.getByPlaceholder("e.g. MONSTERA20").fill("BROWSERWHOLE");
      await modal.getByPlaceholder("15", { exact: true }).fill("10");
      await modal.locator("input[type=date]").fill("2099-12-31");
      const total = modal.locator(".gl-admin-form-group").filter({ hasText: "Total Usage Limit" }).locator("input");
      const perUser = modal.locator(".gl-admin-form-group").filter({ hasText: "Limit Per Customer" }).locator("input");
      const save = modal.getByRole("button", { name: "Create Coupon", exact: true });
      await total.fill("5.9");
      await perUser.fill("1.9");
      await save.click();
      await modal.getByText("Total usage limit must be a whole number of at least 1.").waitFor();
      await modal.getByText("Limit per customer must be a whole number of at least 1.").waitFor();
      assert.equal(await Coupon.exists({ code: "BROWSERWHOLE" }), null);

      await total.fill("5");
      await perUser.fill("2");
      await save.click();
      await page.getByText("BROWSERWHOLE", { exact: true }).waitFor();
      const saved = await Coupon.findOne({ code: "BROWSERWHOLE" }).lean();
      assert.equal(saved.usageLimit, 5);
      assert.equal(saved.userUsageLimit, 2);
    } finally {
      await page.close();
      await Coupon.deleteOne({ code: "BROWSERWHOLE" });
    }
  });

  await t.test("offer product options load one page at a time and keep the selection across searches", async () => {
    const { default: Offer } = await import("../../../server/models/Offer.js");
    const extraProducts = await fixture.Product.insertMany(Array.from({ length: 12 }, (_, index) => ({
      name: `Offer Picker Fern ${index + 1}`,
      description: "Offer picker fixture",
      category: fixture.products[0].category,
      price: 450,
      stock: 10,
      images: [fixtureImage],
      createdAt: new Date(2020, 0, index + 1),
    })));
    const page = await startSession(adminContext, fixture.admin, "/admin");
    try {
      const requests = [];
      page.on("request", (request) => {
        const url = new URL(request.url());
        if (url.pathname === "/api/admin/offers/product-options") requests.push(url.searchParams);
      });
      await page.getByRole("navigation", { name: "Admin navigation" }).getByRole("button", { name: "Offers", exact: true }).click();
      const create = page.getByRole("button", { name: "Create Offer", exact: true });
      await create.waitFor();
      assert.equal(requests.length, 0);
      await create.click();
      const modal = page.locator(".gl-admin-modal");
      const target = modal.getByLabel("Target Plant Product");
      const next = modal.getByRole("button", { name: "Next products" });
      await next.waitFor();
      assert.equal(await target.locator("option").count(), 21);
      await next.click();
      await target.locator("option", { hasText: /^Offer Picker Fern 1 \(/ }).waitFor({ state: "attached" });
      assert.deepEqual(requests.map((params) => params.get("page")), ["1", "2"]);

      const product = extraProducts[0];
      const search = modal.getByLabel("Find a product");
      await target.selectOption(product.id);
      await search.fill("No match");
      await modal.getByText("No products found.").waitFor();
      assert.equal(await target.inputValue(), product.id);
      await modal.getByPlaceholder("e.g. Monsoon Fiddle-Leaf Sale").fill("Browser Offer Picker");
      await modal.getByPlaceholder("25").fill("20");
      await modal.locator("input[type=date]").fill("2099-12-31");
      await modal.getByRole("button", { name: "Create Offer", exact: true }).click();
      await page.getByText("Browser Offer Picker", { exact: true }).waitFor();
      const saved = await Offer.findOne({ title: "Browser Offer Picker" }).lean();
      assert.equal(String(saved.product), product.id);
    } finally {
      await page.close();
      await Offer.deleteOne({ title: "Browser Offer Picker" });
      await fixture.Product.deleteMany({ _id: { $in: extraProducts.map((product) => product._id) } });
      const { invalidateCatalogCache } = await import("../../../server/services/catalogCache.js");
      invalidateCatalogCache();
    }
  });

  await t.test("cropped product images recover from a failed upload and save actual 1000px bytes", async () => {
    await admin.goto(`${clientOrigin}/admin/products`);
    await admin.getByRole("button", { name: "Add Product" }).click();
    const form = admin.getByRole("dialog", { name: "Add Botanical Product" });
    await form.getByPlaceholder("e.g. Philodendron Pink Princess").fill("Browser Cropped Fern");
    await form.getByPlaceholder(/Care requirements/).fill("Sample browser-tested fern with a cropped photograph.");
    await form.locator('input[type=number]').nth(1).fill("495");
    await form.locator('input[type=file][multiple]').setInputFiles([
      { name: "crop-a.png", mimeType: "image/png", buffer: placeholder },
      { name: "crop-b.png", mimeType: "image/png", buffer: placeholder },
    ]);
    await admin.getByRole("button", { name: "Confirm Crop & Next" }).click();
    await admin.getByRole("button", { name: "Confirm Crop", exact: true }).click();
    const before = await form.getByAltText("crop-a.png").getAttribute("src");
    await form.getByTitle("Adjust crop framing").first().click();
    const crop = admin.getByRole("dialog", { name: /crop/i }).last();
    const zoom = crop.locator('input[type=range]').first();
    await zoom.focus();
    await zoom.press("End");
    await crop.getByRole("button", { name: "Confirm Crop", exact: true }).click();
    assert.notEqual(await form.getByAltText("crop-a.png").getAttribute("src"), before);
    const attemptsBefore = uploadAttempts;
    failUploadAttempt = attemptsBefore + 2;
    await form.getByRole("button", { name: "Publish Specimen" }).click();
    await form.getByText("Cloudinary fixture upload failed", { exact: true }).first().waitFor();
    assert.equal(await fixture.Product.exists({ name: "Browser Cropped Fern" }), null);
    await form.getByRole("button", { name: "Publish Specimen" }).click();
    await admin.getByText("Browser Cropped Fern", { exact: true }).waitFor();
    const product = await fixture.Product.findOne({ name: "Browser Cropped Fern" }).lean();
    assert.equal(product.images.length, 2);
    assert.equal(uploadAttempts - attemptsBefore, 3);
    for (const image of product.images) {
      const bytes = uploadBytes.get(new URL(image).pathname);
      assert.ok(bytes);
      const dimensions = await admin.evaluate(async (source) => {
        const image = await createImageBitmap(await (await fetch(source)).blob());
        return [image.width, image.height];
      }, `data:${bytes.contentType};base64,${bytes.body.toString("base64")}`);
      assert.deepEqual(dimensions, [1000, 1000]);
    }
    const productRow = admin.getByText("Browser Cropped Fern", { exact: true }).locator("xpath=ancestor::tr");
    await productRow.locator("img").first().evaluate((image) => image.decode());

    await productRow.getByRole("button", { name: "Edit" }).click();
    const editForm = admin.getByRole("dialog", { name: "Edit Botanical Product" });
    await editForm.locator('input[type=file]').last().setInputFiles({
      name: "edit-crop.png", mimeType: "image/png", buffer: placeholder,
    });
    await admin.getByRole("button", { name: "Confirm Crop", exact: true }).click();
    failUploadAttempt = uploadAttempts + 1;
    await editForm.getByRole("button", { name: "Save Changes" }).click();
    await editForm.getByText("Cloudinary fixture upload failed", { exact: true }).first().waitFor();
    const unchangedProduct = await fixture.Product.findOne({ name: "Browser Cropped Fern" }).lean();
    assert.deepEqual(unchangedProduct.images, product.images);
    await editForm.getByRole("button", { name: "Discard" }).or(editForm.getByRole("button", { name: "Cancel", exact: true })).click();
  });

  await t.test("closing while image decoding prevents the old crop from opening in a new product form", async () => {
    await admin.evaluate(() => {
      const readFile = FileReader.prototype.readAsDataURL;
      FileReader.prototype.readAsDataURL = function (file) {
        if (file.name !== "delayed.png") return readFile.call(this, file);
        setTimeout(() => {
          this.addEventListener("loadend", () => { document.body.dataset.imageDecodeFinished = "true"; });
          readFile.call(this, file);
        }, 550);
      };
    });
    await admin.getByRole("button", { name: "Add Product" }).click();
    const form = admin.getByRole("dialog", { name: "Add Botanical Product" });
    await form.locator('input[type=file][multiple]').setInputFiles({
      name: "delayed.png", mimeType: "image/png", buffer: placeholder,
    });
    await form.getByRole("status").waitFor();
    assert.equal(await form.getByRole("button", { name: "Publish Specimen" }).isEnabled(), false);
    await form.getByRole("button", { name: "Cancel", exact: true }).click();
    await admin.getByRole("button", { name: "Add Product" }).click();
    await admin.waitForFunction(() => document.body.dataset.imageDecodeFinished === "true");
    await admin.waitForTimeout(100);
    assert.equal(await admin.getByRole("dialog", { name: /Crop Product Image/i }).count(), 0);
    await form.getByRole("button", { name: "Cancel", exact: true }).click();
  });

  const customerContext = await openContext();
  const customer = await startSession(customerContext, fixture.customer, "/orders?search=Browser&page=2");

  await t.test("order details render while the wallet summary response is pending", async () => {
    const page = await customerContext.newPage();
    const order = fixture.orders[0];
    let releaseWallet;
    const holdWallet = new Promise((resolve) => { releaseWallet = resolve; });
    try {
      const walletUrl = `${apiOrigin}/api/wallet?limit=3`;
      await page.route(walletUrl, async (route) => {
        await holdWallet;
        await route.continue();
      });
      const walletRequested = page.waitForRequest(walletUrl);
      const walletResponse = page.waitForResponse(walletUrl).catch((error) => error);
      const navigation = page.goto(`${clientOrigin}/orders/${order.id}`, { waitUntil: "domcontentloaded" });
      await Promise.all([navigation, walletRequested]);
      try {
        await page.getByRole("heading", { name: `Order ${order.number}`, exact: true }).waitFor();
      } finally {
        releaseWallet();
        const response = await walletResponse;
        if (response instanceof Error) throw response;
        assert.equal(response.status(), 200);
      }
    } finally {
      releaseWallet();
      await page.close();
    }
  });

  await t.test("customer order search submits once and restores pagination on history navigation", async () => {
    await customer.getByText("GL-BROWSER-1", { exact: true }).waitFor();
    const queries = [];
    const observe = (request) => {
      if (request.url().startsWith(`${apiOrigin}/api/orders?`)) queries.push(new URL(request.url()).searchParams);
    };
    customer.on("request", observe);
    const search = customer.getByPlaceholder(/Search by Order ID/);
    await search.fill("Browser Fern");
    await search.press("Enter");
    await customer.waitForURL(/search=Browser\+Fern$/);
    await customer.waitForTimeout(360);
    assert.deepEqual(queries.map((params) => params.get("search")), ["Browser Fern"]);
    await customer.evaluate(() => {
      window.history.pushState({}, "", "/orders?search=Browser&page=2");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await customer.waitForURL(/search=Browser&page=2$/);
    await customer.waitForFunction(() => document.querySelector('input[placeholder^="Search by Order ID"]').value === "Browser");
    assert.equal(new URL(customer.url()).searchParams.get("page"), "2");
    customer.off("request", observe);
  });

  await t.test("quantity cancellation refreshes refund and wallet, then two tabs cannot refund the same unit twice", async () => {
    const selected = fixture.orders.at(-1);
    await customer.goto(`${clientOrigin}/orders/${selected.id}`, { waitUntil: "domcontentloaded" });
    const walletTab = await customerContext.newPage();
    await walletTab.goto(`${clientOrigin}/wallet`);
    await customer.getByRole("button", { name: "Cancel Browser Fern 1", exact: true }).click();
    await customer.getByLabel(/Quantity to Cancel/).selectOption("1");
    await customer.getByRole("button", { name: "Confirm Item Cancellation" }).click();
    await customer.getByText("Cancelled x1", { exact: true }).waitFor();
    assert.match(await customer.getByTestId("order-wallet-summary").innerText(), /₹\s*210/);
    await walletTab.getByText(/₹\s*210/).first().waitFor();
    assert.equal((await fixture.Product.findById(fixture.products[0]._id)).stock, 11);

    const second = await customerContext.newPage();
    await second.goto(`${clientOrigin}/orders/${selected.id}`);
    const tabs = [customer, second];
    const cancellation = (page) => page.getByRole("button", { name: "Confirm Item Cancellation" });
    await Promise.all(tabs.map((page) => page.getByRole("button", { name: "Cancel Browser Fern 1", exact: true }).click()));
    const results = await Promise.all(tabs.map(async (page) => {
      const response = page.waitForResponse((entry) => entry.url().endsWith("/cancel") && entry.request().method() === "POST");
      await cancellation(page).click();
      return (await response).status();
    }));
    assert.ok(results.includes(200));
    const order = await fixture.Order.findById(selected._id).lean();
    const wallet = await fixture.Wallet.findOne({ user: fixture.customer._id }).lean();
    assert.equal(order.status, "Confirmed");
    assert.equal(order.items[0].cancelledQuantity, 2);
    assert.equal(order.items[1].cancelledQuantity, 0);
    assert.equal(wallet.balance, 410);
    assert.equal(wallet.transactions.filter((entry) => entry.source === "refund").length, 2);
    assert.equal((await fixture.Product.findById(fixture.products[0]._id)).stock, 12);
    await second.close();
    await walletTab.close();
  });

  await t.test("storefront search keeps category and sorting when changing pages and clears promptly", async () => {
    const page = await customerContext.newPage();
    await page.goto(`${clientOrigin}/shop`);
    const names = page.locator(".gl-product-name");
    await names.first().waitFor();
    const search = page.getByPlaceholder("Search plants, succulents, pots...");
    await search.fill("No matching plants");
    await search.fill("Browser");
    await page.waitForURL(/q=Browser/);
    await page.getByRole("radio", { name: /Browser Ferns/ }).check();
    await page.getByLabel("Sort by").selectOption("price-low");
    await page.waitForURL(/sort=price-low/);
    await names.first().filter({ hasText: /^Browser Fern 1$/ }).waitFor();
    await page.getByRole("button", { name: /Next/ }).click();
    await page.waitForURL(/page=2/);
    assert.match(page.url(), /q=Browser&category=[^&]+&sort=price-low&page=2/);
    await search.fill("");
    await page.waitForURL(/\/shop\?category=[^&]+&sort=price-low$/);
    await page.close();
  });

  await t.test("product details load sized gallery images and defer reviews until they are approached", async () => {
    const context = await openContext({ viewport: { width: 390, height: 600 }, deviceScaleFactor: 1 });
    const productId = String(fixture.products[0]._id);
    const detailsUrl = `${clientOrigin}/product/${productId}`;
    const productApi = `${apiOrigin}/api/products/${productId}`;
    const isReviewsUrl = (url) => url.startsWith(`${productApi}/reviews?`);

    try {
      const page = await context.newPage();
      const requestedUrls = [];
      page.on("request", (request) => requestedUrls.push(request.url()));
      await page.route(productApi, async (route) => {
        const response = await route.fetch();
        const details = await response.json();
        details.product.images = [fixtureImage, fixtureImage.replace("fixture.png", "alternate.png")];
        await route.fulfill({ response, json: details });
      });

      await page.goto(detailsUrl);
      const image = page.locator(".gl-gallery-main-img");
      assert.match(await image.evaluate(async (element) => {
        await element.decode();
        return element.currentSrc;
      }), /\/f_auto,q_auto,w_480,c_limit\//);

      const thumbnails = await page.locator(".gl-gallery-thumb-btn img").evaluateAll((images) =>
        images.map((thumbnail) => thumbnail.getAttribute("src"))
      );
      assert.equal(thumbnails.length, 2);
      assert.ok(thumbnails.every((source) => source.includes("/f_auto,q_auto,w_144,c_limit/")));
      assert.equal(requestedUrls.includes(fixtureImage), false);
      assert.equal(requestedUrls.some(isReviewsUrl), false);
      assert.equal(requestedUrls.some((url) => new URL(url).pathname.endsWith("/ProductReviews.jsx")), false);

      const zoomRequest = page.waitForRequest((request) => request.url() === fixtureImage);
      await image.hover();
      await zoomRequest;

      const reviews = page.locator("#product-reviews");
      const reviewResponse = page.waitForResponse((response) => isReviewsUrl(response.url()));
      await reviews.scrollIntoViewIfNeeded();
      assert.equal((await reviewResponse).status(), 200);
      await reviews.getByRole("button", { name: "Sign in to Review" }).waitFor();

      const directPage = await context.newPage();
      const linkedReviews = directPage.waitForResponse((response) => isReviewsUrl(response.url()));
      await directPage.goto(`${detailsUrl}#product-reviews`);
      assert.equal((await linkedReviews).status(), 200);
      await directPage.locator("#product-reviews").getByRole("button", { name: "Sign in to Review" }).waitFor();
    } finally {
      await context.close();
    }
  });

  await t.test("a wallet balance recovery does not reselect wallet payment at checkout", async () => {
    const { invalidateCatalogCache } = await import("../../../server/services/catalogCache.js");
    const wallet = await fixture.Wallet.findOne({ user: fixture.customer._id });
    const checkoutProduct = fixture.products[2];
    const page = await startSession(customerContext, fixture.customer, `/checkout?buyNow=1&productId=${checkoutProduct._id}&quantity=1`);
    const walletOption = page.getByRole("radio", { name: /GreenLeaf Wallet/ });
    const cashOption = page.getByRole("radio", { name: /Cash on Delivery/ });
    const setBalance = async (balance) => {
      await fixture.Wallet.updateOne({ _id: wallet._id }, { $set: { balance } });
      invalidateCatalogCache();
    };
    try {
      await walletOption.waitFor();
      await setBalance(5000);
      await walletOption.check();
      await setBalance(0);
      await page.locator('input[value="wallet"]:disabled').waitFor();
      assert.equal(await cashOption.isChecked(), true);
      await setBalance(5000);
      await page.locator('input[value="wallet"]:enabled').waitFor();
      assert.equal(await cashOption.isChecked(), true);
      assert.equal(await walletOption.isChecked(), false);
    } finally {
      await setBalance(wallet.balance);
      await page.close();
    }
  });

  await t.test("Razorpay test-mode checkout, verification, and order cancellation credits GreenLeaf Wallet", async () => {
    const rzpProduct = fixture.products[2];
    const walletBefore = (await fixture.Wallet.findOne({ user: fixture.customer._id }).lean())?.balance ?? 0;
    const checkoutPage = await startSession(customerContext, fixture.customer, `/checkout?buyNow=1&productId=${rzpProduct._id}&quantity=1`);
    try {
      await checkoutPage.getByRole("radio", { name: /Pay Online with Razorpay/i }).check();
      await checkoutPage.getByRole("button", { name: /Pay .* with Razorpay/i }).click();
      await checkoutPage.waitForURL(/\/payment\/success\?orderId=/);
      const createdOrderId = new URL(checkoutPage.url()).searchParams.get("orderId");
      const paidOrder = await fixture.Order.findById(createdOrderId).lean();
      assert.equal(paidOrder.status, "Confirmed");
      assert.equal(paidOrder.payment.status, "paid");
      assert.equal(paidOrder.payment.gatewayPaymentId, "pay_rzpBrowser1");
      assert.equal((await fixture.Product.findById(rzpProduct._id)).stock, 9);

      await checkoutPage.goto(`${clientOrigin}/orders/${createdOrderId}`);
      await checkoutPage.getByRole("button", { name: "Cancel Order", exact: true }).click();
      const cancellation = checkoutPage.waitForResponse((response) =>
        response.url() === `${apiOrigin}/api/orders/${createdOrderId}/cancel`
        && response.request().method() === "POST"
      );
      await checkoutPage.getByRole("button", { name: "Confirm Cancellation", exact: true }).click();
      assert.equal((await cancellation).status(), 200);
      await checkoutPage.getByText("Refunded to Wallet", { exact: true }).waitFor();
      assert.equal((await fixture.Product.findById(rzpProduct._id)).stock, 10);

      const cancelledOrder = await fixture.Order.findById(createdOrderId).lean();
      assert.equal(cancelledOrder.status, "Cancelled");
      assert.equal(cancelledOrder.payment.refundStatus, "processed");
      assert.equal(cancelledOrder.payment.status, "refunded");
      assert.equal(cancelledOrder.walletRefundedTotal, paidOrder.total);

      const updatedWallet = await fixture.Wallet.findOne({ user: fixture.customer._id }).lean();
      assert.equal(updatedWallet.balance, Number((walletBefore + paidOrder.total).toFixed(2)));
    } finally {
      await checkoutPage.close();
    }
  });

  await t.test("delivered Razorpay order return credits GreenLeaf Wallet and updates Wallet page", async () => {
    const returnProduct = fixture.products[3];
    const walletBefore = (await fixture.Wallet.findOne({ user: fixture.customer._id }).lean())?.balance ?? 0;

    const customerPage = await startSession(
      customerContext,
      fixture.customer,
      `/checkout?buyNow=1&productId=${returnProduct._id}&quantity=1`
    );
    try {
      await customerPage.getByRole("radio", { name: /Pay Online with Razorpay/i }).check();
      await customerPage.getByRole("button", { name: /Pay .* with Razorpay/i }).click();
      await customerPage.waitForURL(/\/payment\/success\?orderId=/);
      const returnOrderId = new URL(customerPage.url()).searchParams.get("orderId");

      await admin.goto(`${clientOrigin}/admin/orders?orderId=${returnOrderId}`);
      for (const nextStatus of ["Shipped", "Out for Delivery", "Delivered"]) {
        const transition = admin.waitForResponse((response) =>
          response.url() === `${apiOrigin}/api/admin/orders/${returnOrderId}/status`
          && response.request().method() === "PATCH"
        );
        await admin.getByRole("button", { name: `Mark as ${nextStatus}`, exact: true }).click();
        assert.equal((await transition).status(), 200);
      }

      await customerPage.goto(`${clientOrigin}/orders/${returnOrderId}`);
      await customerPage.getByRole("button", { name: `Return ${returnProduct.name}`, exact: true }).click();
      await customerPage.locator("#return-reason-input").fill("Leaf tips damaged during transit");
      const submitReturn = customerPage.waitForResponse((response) =>
        response.url() === `${apiOrigin}/api/orders/${returnOrderId}/return`
        && response.request().method() === "POST"
      );
      await customerPage.getByRole("button", { name: "Submit Return Request", exact: true }).click();
      assert.equal((await submitReturn).status(), 200);

      await admin.goto(`${clientOrigin}/admin/orders?orderId=${returnOrderId}`);
      const approveReturn = admin.waitForResponse((response) =>
        response.url() === `${apiOrigin}/api/admin/orders/${returnOrderId}/return`
        && response.request().method() === "PATCH"
      );
      await admin.getByRole("button", { name: /Approve Selected Items & Restore Stock/i }).click();
      assert.equal((await approveReturn).status(), 200);
      await admin.getByText(/PROCESSED \(GreenLeaf Wallet\)/i).first().waitFor();

      const updatedOrder = await fixture.Order.findById(returnOrderId).lean();
      assert.equal(updatedOrder.status, "Returned");
      assert.equal(updatedOrder.payment.status, "refunded");
      assert.equal(updatedOrder.returnRequest.refundStatus, "processed");
      assert.equal(updatedOrder.returnRequest.refundDestination, "wallet");
      assert.equal(updatedOrder.walletRefundedTotal, updatedOrder.total);

      const updatedWallet = await fixture.Wallet.findOne({ user: fixture.customer._id }).lean();
      assert.equal(updatedWallet.balance, Number((walletBefore + updatedOrder.total).toFixed(2)));
      assert.equal((await fixture.Product.findById(returnProduct._id)).stock, 10);

      await customerPage.goto(`${clientOrigin}/orders/${returnOrderId}`);
      await customerPage.getByText("Refunded to Wallet", { exact: true }).waitFor();
      assert.equal(await customerPage.getByText("Refunded via Razorpay", { exact: true }).count(), 0);
      await customerPage.goto(`${clientOrigin}/wallet`);
      await customerPage.getByText(`Refund for returned order #${updatedOrder.number}`).waitFor();
    } finally {
      await admin.goto(`${clientOrigin}/admin`);
      await customerPage.close();
    }
  });

  await t.test("wallet history paginates and changes filters from the first page", async () => {
    const transactions = Array.from({ length: 25 }, (_, index) => ({
      amount: 1,
      type: index % 2 === 0 ? "credit" : "debit",
      source: "admin_adjustment",
      description: `Browser ledger entry ${25 - index}`,
    }));
    const walletQuery = { user: fixture.customer._id };
    await fixture.Wallet.updateOne(walletQuery, {
      $push: { transactions: { $each: transactions, $position: 0 } },
    });
    const wallet = await startSession(customerContext, fixture.customer, "/wallet");
    try {
      await wallet.getByText("Browser ledger entry 25", { exact: true }).waitFor();
      const rows = wallet.locator(".gl-wallet-tx-item");
      assert.equal(await rows.count(), 20);
      await wallet.getByRole("button", { name: "Next", exact: true }).click();
      await wallet.getByText("Browser ledger entry 5", { exact: true }).waitFor();
      assert.equal(await wallet.getByText("Browser ledger entry 25", { exact: true }).count(), 0);
      await wallet.getByRole("button", { name: "Credits", exact: true }).click();
      await wallet.getByText("Browser ledger entry 25", { exact: true }).waitFor();
      assert.equal(await wallet.getByText("Browser ledger entry 24", { exact: true }).count(), 0);
    } finally {
      await wallet.close();
      await fixture.Wallet.updateOne(walletQuery, {
        $pull: { transactions: { description: /^Browser ledger entry / } },
      });
    }
  });

  await t.test("admin and mobile customer sign-out confirmation, focus, and cancel", async () => {
    const mobileContext = await openContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const mobile = await startSession(mobileContext, fixture.customer, "/shop");
    assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
    await mobile.locator("button.gl-store-mobile-menu-btn").click();
    for (const [page, trigger] of [
      [admin, admin.locator(".gl-admin-sidebar-signout")],
      [mobile, mobile.locator(".gl-store-mobile-logout-btn")],
    ]) {
      await trigger.click();
      const dialog = page.getByRole("dialog", { name: "Confirm sign out" });
      await dialog.getByRole("button", { name: "Cancel", exact: true }).waitFor();
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.ok(await page.evaluate(() => localStorage.getItem("greenleafToken")));
      assert.equal(await trigger.evaluate((button) => button === document.activeElement), true);
      await trigger.click();
      await dialog.getByRole("button", { name: "Sign out", exact: true }).click();
      await page.waitForURL(`${clientOrigin}/login`);
      assert.equal(await page.evaluate(() => localStorage.getItem("greenleafToken")), null);
    }
    await mobileContext.close();
  });
});
