import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { createRoot } from "react-dom/client";
import { createServer } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");

class NodeMock {
  constructor(tag) {
    this.tagName = tag;
    this.nodeType = tag === "#text" ? 3 : 1;
    this.childNodes = [];
    this.style = {};
    this.attributes = {};
    this.parentNode = null;
  }

  get ownerDocument() {
    return globalThis.document;
  }

  get options() {
    return this.childNodes.filter((c) => c.tagName === "OPTION");
  }

  appendChild(child) {
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  insertBefore(child, ref) {
    child.parentNode = this;
    const idx = ref ? this.childNodes.indexOf(ref) : -1;
    if (idx === -1) this.childNodes.push(child);
    else this.childNodes.splice(idx, 0, child);
    return child;
  }

  removeChild(child) {
    const idx = this.childNodes.indexOf(child);
    if (idx !== -1) this.childNodes.splice(idx, 1);
    child.parentNode = null;
    return child;
  }

  setAttribute(key, value) {
    this.attributes[key] = String(value);
  }

  removeAttribute(key) {
    delete this.attributes[key];
  }

  addEventListener() {}

  removeEventListener() {}

  get textContent() {
    if (this.nodeType === 3) return this.nodeValue || "";
    return this.childNodes.map((child) => child.textContent).join("");
  }

  set textContent(value) {
    if (this.nodeType === 3) {
      this.nodeValue = String(value);
      return;
    }
    this.childNodes = value
      ? [{ nodeType: 3, nodeValue: String(value), textContent: String(value), parentNode: this }]
      : [];
  }
}

function createStorageMock() {
  const store = new Map();
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

async function waitForCondition(predicate, timeoutMs = 1500) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error("Timed out waiting for rendered UI update");
    }
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

test("Home and Cart render fetched data instead of hanging in React StrictMode", async (t) => {
  const saved = {
    window: globalThis.window,
    document: globalThis.document,
    navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
    location: globalThis.location,
    localStorage: globalThis.localStorage,
    sessionStorage: globalThis.sessionStorage,
    fetch: globalThis.fetch,
    CustomEvent: globalThis.CustomEvent,
    EventSource: globalThis.EventSource,
    HTMLIFrameElement: globalThis.HTMLIFrameElement,
    addEventListener: globalThis.addEventListener,
    removeEventListener: globalThis.removeEventListener,
    dispatchEvent: globalThis.dispatchEvent,
  };

  const doc = {
    nodeType: 9,
    defaultView: globalThis,
    activeElement: null,
    documentElement: new NodeMock("HTML"),
    body: new NodeMock("BODY"),
    head: new NodeMock("HEAD"),
    createElement(tag) {
      return new NodeMock(String(tag).toUpperCase());
    },
    createElementNS(_ns, tag) {
      return new NodeMock(String(tag).toUpperCase());
    },
    createTextNode(text) {
      const node = new NodeMock("#text");
      node.nodeValue = String(text);
      return node;
    },
    createComment(text) {
      const node = new NodeMock("#comment");
      node.nodeType = 8;
      node.nodeValue = String(text);
      return node;
    },
    addEventListener() {},
    removeEventListener() {},
  };

  class MockEventSource {
    constructor() {
      this.listeners = new Map();
    }
    addEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      list.push(fn);
      this.listeners.set(type, list);
      if (type === "open") {
        queueMicrotask(() => fn());
      }
    }
    emit(type) {
      for (const fn of this.listeners.get(type) || []) fn();
    }
    close() {}
  }

  const eventSources = [];
  globalThis.HTMLIFrameElement = class HTMLIFrameElement {};
  globalThis.window = globalThis;
  globalThis.document = doc;
  Object.defineProperty(globalThis, "navigator", {
    value: { userAgent: "node" },
    configurable: true,
  });
  globalThis.location = { pathname: "/", search: "", href: "http://localhost:5173/" };
  globalThis.localStorage = createStorageMock();
  globalThis.sessionStorage = createStorageMock();
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
  globalThis.dispatchEvent = () => true;
  globalThis.CustomEvent = class CustomEvent extends Event {
    constructor(type, options) {
      super(type);
      this.detail = options?.detail;
    }
  };
  globalThis.EventSource = class extends MockEventSource {
    constructor(url) {
      super(url);
      eventSources.push(this);
    }
  };

  let productTitle = "Monstera Deliciosa";
  let releaseCategories;
  const categoriesReady = new Promise((resolve) => { releaseCategories = resolve; });
  t.after(() => releaseCategories());
  globalThis.fetch = async (url) => {
    if (String(url).includes("/api/categories")) {
      await categoriesReady;
      return new Response(
        JSON.stringify({
          categories: [{ _id: "cat1", name: "Indoor Plants", isDeleted: false }],
        }),
        { status: 200 }
      );
    }
    if (String(url).includes("/api/products")) {
      return new Response(
        JSON.stringify({
          products: [
            {
              _id: "prod1",
              name: productTitle,
              price: 1899,
              discountPrice: 1499,
              stock: 10,
              isPublished: true,
              isDeleted: false,
              isBlocked: false,
              category: { _id: "cat1", name: "Indoor Plants" },
              images: ["/catalog/products/monstera-deliciosa.jpg"],
              highlights: ["Air Purifying"],
            },
          ],
        }),
        { status: 200 }
      );
    }
    if (String(url).includes("/api/cart")) {
      return new Response(
        JSON.stringify({
          items: [
            {
              _id: "item1",
              quantity: 1,
              product: {
                _id: "prod1",
                name: "Monstera Deliciosa",
                price: 1899,
                effectivePrice: 1499,
                stock: 10,
                isPublished: true,
                isDeleted: false,
                isBlocked: false,
                category: { _id: "cat1", name: "Indoor Plants", isDeleted: false },
                images: ["/catalog/products/monstera-deliciosa.jpg"],
              },
            },
          ],
          itemsCount: 1,
          subtotal: 1499,
        }),
        { status: 200 }
      );
    }
    return new Response("{}", { status: 404 });
  };

  const vite = await createServer({
    root: clientRoot,
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
  });

  t.after(async () => {
    await vite.close();
    globalThis.window = saved.window;
    globalThis.document = saved.document;
    if (saved.navigator) Object.defineProperty(globalThis, "navigator", saved.navigator);
    globalThis.location = saved.location;
    globalThis.localStorage = saved.localStorage;
    globalThis.sessionStorage = saved.sessionStorage;
    globalThis.fetch = saved.fetch;
    globalThis.CustomEvent = saved.CustomEvent;
    globalThis.EventSource = saved.EventSource;
    globalThis.HTMLIFrameElement = saved.HTMLIFrameElement;
    globalThis.addEventListener = saved.addEventListener;
    globalThis.removeEventListener = saved.removeEventListener;
    globalThis.dispatchEvent = saved.dispatchEvent;
  });

  const { default: Home } = await vite.ssrLoadModule("/src/pages/shop/Home.jsx");
  const homeContainer = doc.createElement("div");
  const homeRoot = createRoot(homeContainer);
  homeRoot.render(React.createElement(React.StrictMode, null, React.createElement(Home)));

  await waitForCondition(() => homeContainer.textContent.includes("Monstera Deliciosa"));
  assert.equal(homeContainer.textContent.includes("Loading plants..."), false);
  assert.equal(homeContainer.textContent.includes("Loading categories..."), true);
  releaseCategories();
  await waitForCondition(() => !homeContainer.textContent.includes("Loading categories..."));
  assert.equal(homeContainer.textContent.includes("Indoor Plants"), true);
  assert.equal(homeContainer.textContent.includes("View"), true);
  assert.equal(homeContainer.textContent.includes("In Cart"), false);

  productTitle = "Fiddle Leaf Fig";
  eventSources.at(-1)?.emit("catalog-changed");
  await waitForCondition(() => homeContainer.textContent.includes("Fiddle Leaf Fig"));
  assert.equal(homeContainer.textContent.includes("Loading plants..."), false);
  homeRoot.unmount();

  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify({ exp: futureExp })).toString("base64url");
  globalThis.localStorage.setItem("greenleafToken", `${header}.${body}.sig`);
  globalThis.location.pathname = "/cart";

  const { default: Cart } = await vite.ssrLoadModule("/src/pages/shop/Cart.jsx");
  const cartContainer = doc.createElement("div");
  const cartRoot = createRoot(cartContainer);
  cartRoot.render(React.createElement(React.StrictMode, null, React.createElement(Cart)));

  await waitForCondition(() => cartContainer.textContent.includes("Monstera Deliciosa"));
  assert.equal(cartContainer.textContent.includes("Loading your cart..."), false);
  assert.equal(cartContainer.textContent.includes("Product Discount"), true);
  assert.equal(cartContainer.textContent.includes("Catalog Discounts"), false);
  cartRoot.unmount();

  const { invalidateClientCache } = await vite.ssrLoadModule("/src/utils/cachedFetch.js");
  invalidateClientCache();
  globalThis.location.pathname = "/";
  globalThis.fetch = async () => new Response(JSON.stringify({ message: "Unavailable" }), { status: 500 });
  const errorContainer = doc.createElement("div");
  const errorRoot = createRoot(errorContainer);
  errorRoot.render(React.createElement(React.StrictMode, null, React.createElement(Home)));
  await waitForCondition(() => errorContainer.textContent.includes("No Plants Available"));
  assert.equal(errorContainer.textContent.includes("Loading plants..."), false);
  assert.equal(errorContainer.textContent.includes("No categories are currently available."), true);
  errorRoot.unmount();
  await new Promise((resolve) => setTimeout(resolve, 30));
});

test("Shop, ProductDetails, and Checkout clear loading when background catalog updates supersede initial load", async (t) => {
  const saved = {
    window: globalThis.window,
    document: globalThis.document,
    navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
    location: globalThis.location,
    history: globalThis.history,
    localStorage: globalThis.localStorage,
    sessionStorage: globalThis.sessionStorage,
    fetch: globalThis.fetch,
    CustomEvent: globalThis.CustomEvent,
    EventSource: globalThis.EventSource,
    HTMLIFrameElement: globalThis.HTMLIFrameElement,
    addEventListener: globalThis.addEventListener,
    removeEventListener: globalThis.removeEventListener,
    dispatchEvent: globalThis.dispatchEvent,
  };

  const doc = {
    nodeType: 9,
    defaultView: globalThis,
    activeElement: null,
    documentElement: new NodeMock("HTML"),
    body: new NodeMock("BODY"),
    head: new NodeMock("HEAD"),
    createElement(tag) {
      return new NodeMock(String(tag).toUpperCase());
    },
    createElementNS(_ns, tag) {
      return new NodeMock(String(tag).toUpperCase());
    },
    createTextNode(text) {
      const node = new NodeMock("#text");
      node.nodeValue = String(text);
      return node;
    },
    createComment(text) {
      const node = new NodeMock("#comment");
      node.nodeType = 8;
      node.nodeValue = String(text);
      return node;
    },
    addEventListener() {},
    removeEventListener() {},
  };

  class MockEventSource {
    constructor() {
      this.listeners = new Map();
    }
    addEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      list.push(fn);
      this.listeners.set(type, list);
      if (type === "open") {
        queueMicrotask(() => fn());
      }
    }
    emit(type) {
      for (const fn of this.listeners.get(type) || []) fn();
    }
    close() {}
  }

  const eventSources = [];
  globalThis.HTMLIFrameElement = class HTMLIFrameElement {};
  globalThis.window = globalThis;
  globalThis.document = doc;
  Object.defineProperty(globalThis, "navigator", {
    value: { userAgent: "node" },
    configurable: true,
  });
  globalThis.location = {
    pathname: "/shop",
    search: "",
    href: "http://localhost:5173/shop",
    replace() {},
    assign() {},
  };
  globalThis.history = {
    replaceState() {},
    pushState() {},
  };
  globalThis.localStorage = createStorageMock();
  globalThis.sessionStorage = createStorageMock();
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
  globalThis.dispatchEvent = () => true;
  globalThis.CustomEvent = class CustomEvent extends Event {
    constructor(type, options) {
      super(type);
      this.detail = options?.detail;
    }
  };
  globalThis.EventSource = class extends MockEventSource {
    constructor(url) {
      super(url);
      eventSources.push(this);
    }
  };

  const vite = await createServer({
    root: clientRoot,
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
  });

  t.after(async () => {
    await vite.close();
    globalThis.window = saved.window;
    globalThis.document = saved.document;
    if (saved.navigator) Object.defineProperty(globalThis, "navigator", saved.navigator);
    globalThis.location = saved.location;
    globalThis.history = saved.history;
    globalThis.localStorage = saved.localStorage;
    globalThis.sessionStorage = saved.sessionStorage;
    globalThis.fetch = saved.fetch;
    globalThis.CustomEvent = saved.CustomEvent;
    globalThis.EventSource = saved.EventSource;
    globalThis.HTMLIFrameElement = saved.HTMLIFrameElement;
    globalThis.addEventListener = saved.addEventListener;
    globalThis.removeEventListener = saved.removeEventListener;
    globalThis.dispatchEvent = saved.dispatchEvent;
  });

  const { invalidateClientCache } = await vite.ssrLoadModule("/src/utils/cachedFetch.js");
  invalidateClientCache();

  function createDeferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  const shopRequests = [];
  globalThis.fetch = async (url) => {
    const str = String(url);
    if (str.includes("/api/categories")) {
      return new Response(
        JSON.stringify({ categories: [{ _id: "cat1", name: "Indoor Plants", isDeleted: false }] }),
        { status: 200 }
      );
    }
    if (str.includes("/api/products")) {
      const deferred = createDeferred();
      shopRequests.push(deferred);
      return deferred.promise;
    }
    return new Response("{}", { status: 404 });
  };

  const { default: Shop } = await vite.ssrLoadModule("/src/pages/shop/Shop.jsx");
  const shopContainer = doc.createElement("div");
  const shopRoot = createRoot(shopContainer);
  shopRoot.render(React.createElement(React.StrictMode, null, React.createElement(Shop)));

  await waitForCondition(() => shopRequests.length >= 1 && eventSources.length >= 1);
  assert.equal(shopContainer.textContent.includes("Loading products..."), true);

  eventSources.at(-1).emit("catalog-changed");
  await waitForCondition(() => shopRequests.length >= 2);

  shopRequests[0].resolve(
    new Response(
      JSON.stringify({
        products: [{ _id: "prod1", name: "Stale Plant", price: 999, stock: 5, category: { _id: "cat1", name: "Indoor Plants" } }],
        total: 1,
        totalPages: 1,
        page: 1,
      }),
      { status: 200 }
    )
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  shopRequests[1].resolve(
    new Response(
      JSON.stringify({
        products: [{ _id: "prod1", name: "Monstera Deliciosa", price: 1499, stock: 8, category: { _id: "cat1", name: "Indoor Plants" } }],
        total: 1,
        totalPages: 1,
        page: 1,
      }),
      { status: 200 }
    )
  );

  await waitForCondition(() => shopContainer.textContent.includes("Monstera Deliciosa"));
  assert.equal(shopContainer.textContent.includes("Loading products..."), false);
  shopRoot.unmount();

  invalidateClientCache();
  globalThis.location.pathname = "/product/prod1";
  globalThis.location.href = "http://localhost:5173/product/prod1";

  const detailRequests = new Map();
  globalThis.fetch = async (url) => {
    const str = String(url);
    if (str.includes("/reviews")) {
      return new Response(
        JSON.stringify({
          summary: { rating: 0, totalReviews: 0, breakdown: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } },
          reviews: [],
          pagination: { page: 1, totalPages: 1, total: 0, limit: 6 },
          myReview: null,
          eligibility: { canReview: false, reason: "" },
        }),
        { status: 200 }
      );
    }
    if (str.includes("/api/products/prod1")) {
      const deferred = createDeferred();
      const list = detailRequests.get("prod1") || [];
      list.push(deferred);
      detailRequests.set("prod1", list);
      return deferred.promise;
    }
    if (str.includes("/api/products/prod2")) {
      const deferred = createDeferred();
      const list = detailRequests.get("prod2") || [];
      list.push(deferred);
      detailRequests.set("prod2", list);
      return deferred.promise;
    }
    return new Response("{}", { status: 404 });
  };

  const { default: ProductDetails } = await vite.ssrLoadModule("/src/pages/shop/ProductDetails.jsx");
  const detailContainer = doc.createElement("div");
  const detailRoot = createRoot(detailContainer);
  detailRoot.render(
    React.createElement(React.StrictMode, null, React.createElement(ProductDetails, { productId: "prod1" }))
  );

  await waitForCondition(() => (detailRequests.get("prod1") || []).length >= 1);
  assert.equal(detailContainer.textContent.includes("Loading product..."), true);

  eventSources.at(-1).emit("catalog-changed");
  await waitForCondition(() => (detailRequests.get("prod1") || []).length >= 2);

  for (const req of detailRequests.get("prod1")) {
    req.resolve(
      new Response(
        JSON.stringify({
          product: {
            _id: "prod1",
            name: "Monstera Deliciosa",
            description: "Lush indoor plant",
            price: 1899,
            effectivePrice: 1499,
            stock: 6,
            category: { _id: "cat1", name: "Indoor Plants" },
            images: [],
            highlights: ["Easy Care"],
          },
          relatedProducts: [],
        }),
        { status: 200 }
      )
    );
  }

  await waitForCondition(() => detailContainer.textContent.includes("Monstera Deliciosa"));
  assert.equal(detailContainer.textContent.includes("Loading product..."), false);

  detailRoot.render(
    React.createElement(React.StrictMode, null, React.createElement(ProductDetails, { productId: "prod2" }))
  );
  await waitForCondition(() => detailContainer.textContent.includes("Loading product..."));

  invalidateClientCache();
  detailRoot.render(
    React.createElement(React.StrictMode, null, React.createElement(ProductDetails, { productId: "prod1" }))
  );
  await waitForCondition(() => (detailRequests.get("prod1") || []).length >= 3);
  detailRequests.get("prod1").at(-1).resolve(
    new Response(
      JSON.stringify({
        product: {
          _id: "prod1",
          name: "Monstera Deliciosa",
          description: "Lush indoor plant",
          price: 1899,
          effectivePrice: 1499,
          stock: 6,
          category: { _id: "cat1", name: "Indoor Plants" },
          images: [],
          highlights: ["Easy Care"],
        },
        relatedProducts: [],
      }),
      { status: 200 }
    )
  );
  await waitForCondition(
    () =>
      detailContainer.textContent.includes("Monstera Deliciosa") &&
      !detailContainer.textContent.includes("Loading product...")
  );
  detailRoot.unmount();

  invalidateClientCache();
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify({ exp: futureExp })).toString("base64url");
  globalThis.localStorage.setItem("greenleafToken", `${header}.${body}.sig`);
  globalThis.location.pathname = "/checkout";
  globalThis.location.search = "";
  globalThis.location.href = "http://localhost:5173/checkout";

  const checkoutRequests = [];
  globalThis.fetch = async (url) => {
    const str = String(url);
    if (str.includes("/api/coupons/active")) {
      return new Response(JSON.stringify({ coupons: [] }), { status: 200 });
    }
    if (str.includes("/api/orders/checkout-preview")) {
      const deferred = createDeferred();
      checkoutRequests.push(deferred);
      return deferred.promise;
    }
    return new Response("{}", { status: 404 });
  };

  const { default: Checkout } = await vite.ssrLoadModule("/src/pages/shop/Checkout.jsx");
  const checkoutContainer = doc.createElement("div");
  const checkoutRoot = createRoot(checkoutContainer);
  checkoutRoot.render(React.createElement(React.StrictMode, null, React.createElement(Checkout)));

  await waitForCondition(() => checkoutRequests.length >= 2);
  assert.equal(checkoutContainer.textContent.includes("Loading your checkout details..."), true);

  eventSources.at(-1).emit("catalog-changed");
  await waitForCondition(() => checkoutRequests.length >= 3);

  const checkoutPayload = {
    items: [
      {
        product: {
          _id: "prod1",
          name: "Monstera Deliciosa",
          price: 1899,
          effectivePrice: 1499,
          images: [],
        },
        quantity: 1,
        itemTotal: 1499,
      },
    ],
    itemCount: 1,
    subtotal: 1499,
    shipping: 0,
    tax: 0,
    taxRate: 0,
    total: 1499,
    canCheckout: true,
    addresses: [
      {
        _id: "addr1",
        fullName: "Test User",
        phone: "9876543210",
        addressLine1: "123 Green St",
        city: "Kochi",
        state: "Kerala",
        postalCode: "682001",
        country: "India",
        isDefault: true,
      },
    ],
    razorpayEnabled: false,
    walletBalance: 0,
  };

  checkoutRequests[0].resolve(new Response(JSON.stringify(checkoutPayload), { status: 200 }));
  checkoutRequests[1].resolve(new Response(JSON.stringify(checkoutPayload), { status: 200 }));
  await new Promise((resolve) => setTimeout(resolve, 20));
  checkoutRequests[2].resolve(new Response(JSON.stringify(checkoutPayload), { status: 200 }));

  await waitForCondition(() => checkoutContainer.textContent.includes("Monstera Deliciosa"));
  assert.equal(checkoutContainer.textContent.includes("Loading your checkout details..."), false);
  checkoutRoot.unmount();

  const checkoutErrorRequests = [];
  globalThis.fetch = async (url) => {
    const str = String(url);
    if (str.includes("/api/coupons/active")) {
      return new Response(JSON.stringify({ coupons: [] }), { status: 200 });
    }
    if (str.includes("/api/orders/checkout-preview")) {
      const deferred = createDeferred();
      checkoutErrorRequests.push(deferred);
      return deferred.promise;
    }
    return new Response("{}", { status: 404 });
  };

  const checkoutErrorContainer = doc.createElement("div");
  const checkoutErrorRoot = createRoot(checkoutErrorContainer);
  checkoutErrorRoot.render(React.createElement(React.StrictMode, null, React.createElement(Checkout)));
  await waitForCondition(() => checkoutErrorRequests.length >= 2);
  eventSources.at(-1).emit("catalog-changed");
  await waitForCondition(() => checkoutErrorRequests.length >= 3);

  checkoutErrorRequests[0].resolve(new Response(JSON.stringify({ message: "Unavailable" }), { status: 500 }));
  checkoutErrorRequests[1].resolve(new Response(JSON.stringify({ message: "Unavailable" }), { status: 500 }));
  await new Promise((resolve) => setTimeout(resolve, 20));
  checkoutErrorRequests[2].resolve(new Response(JSON.stringify({ message: "Unavailable" }), { status: 500 }));

  await waitForCondition(() => checkoutErrorContainer.textContent.includes("Could Not Load Checkout"));
  assert.equal(checkoutErrorContainer.textContent.includes("Loading your checkout details..."), false);
  checkoutErrorRoot.unmount();
  await new Promise((resolve) => setTimeout(resolve, 30));
});
