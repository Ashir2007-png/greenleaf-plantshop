import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React, { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { createServer } from "vite";
import {
  computeCropPlacement,
  getMaxCropOffset,
  PRODUCT_CROP_OUTPUT_SIZE,
  validateDecodedImageDimensions,
  validateSelectedProductFile,
} from "../src/utils/productCrop.js";
import { optimizeCloudinaryUrl, CLOUDINARY_ASSETS } from "../src/config/cloudinaryAssets.js";
import {
  getItemActiveQuantity,
  getOrderRefundBreakdown,
  getOrderRefundedAmount,
} from "../src/utils/orders.js";
import { DEFAULT_DEBOUNCE_MS } from "../src/hooks/useDebouncedValue.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");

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

class MockElement {
  constructor(tag) {
    this.tagName = tag;
    this.nodeType = tag === "#text" ? 3 : 1;
    this.childNodes = [];
    this.style = {};
    this.attributes = {};
    this.parentNode = null;
    this.listeners = new Map();
    this.disabled = false;
  }
  get ownerDocument() {
    return globalThis.document;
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
  addEventListener(type, fn) {
    const list = this.listeners.get(type) || [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  removeEventListener(type, fn) {
    const list = this.listeners.get(type) || [];
    this.listeners.set(type, list.filter((f) => f !== fn));
  }
  dispatchEvent(event) {
    const ev = {
      ...event,
      target: event.target || this,
      currentTarget: this,
      defaultPrevented: false,
      propagationStopped: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      stopPropagation() {
        this.propagationStopped = true;
      },
      nativeEvent: event,
    };
    let cur = this;
    while (cur && !ev.propagationStopped) {
      ev.currentTarget = cur;
      const list = cur.listeners.get(ev.type) || [];
      for (const fn of [...list]) {
        fn(ev);
      }
      cur = cur.parentNode;
    }
  }
  hasAttribute(key) {
    return Object.prototype.hasOwnProperty.call(this.attributes, key);
  }
  getAttribute(key) {
    return Object.prototype.hasOwnProperty.call(this.attributes, key) ? this.attributes[key] : null;
  }
  contains(node) {
    let cur = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }
  querySelectorAll(selector) {
    const tokens = String(selector)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    return collectNodes(this, (n) => {
      if (!n || n.nodeType !== 1) return false;
      return tokens.some((tok) => {
        if (tok.startsWith("button")) return n.tagName === "BUTTON" && !n.disabled;
        if (tok.startsWith("input")) return n.tagName === "INPUT" && !n.disabled;
        if (tok.startsWith("select")) return n.tagName === "SELECT" && !n.disabled;
        if (tok.startsWith("textarea")) return n.tagName === "TEXTAREA" && !n.disabled;
        if (tok.startsWith("a[")) return n.tagName === "A" && n.hasAttribute("href");
        return false;
      });
    });
  }
  focus() {
    if (globalThis.document) {
      globalThis.document.activeElement = this;
    }
  }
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

function collectNodes(root, predicate, out = []) {
  if (!root) return out;
  if (predicate(root)) out.push(root);
  for (const child of root.childNodes || []) {
    collectNodes(child, predicate, out);
  }
  return out;
}

test("productCrop validates types/size/dimensions and computes WYSIWYG square placement", () => {
  assert.equal(validateSelectedProductFile({ name: "doc.pdf", type: "application/pdf", size: 500 }).valid, false);
  assert.equal(validateSelectedProductFile({ name: "huge.jpg", type: "image/jpeg", size: 11 * 1024 * 1024 }).valid, false);
  assert.equal(validateSelectedProductFile({ name: "plant.webp", type: "image/webp", size: 120_000 }).valid, true);

  assert.equal(validateDecodedImageDimensions(120, 400, "tiny.png").valid, false);
  assert.equal(validateDecodedImageDimensions(800, 600, "plant.jpg").valid, true);

  const placement = computeCropPlacement({
    imgWidth: 1600,
    imgHeight: 1200,
    targetSize: PRODUCT_CROP_OUTPUT_SIZE,
    zoom: 1.5,
    offsetX: -18,
    offsetY: 12,
    previewSize: 360,
  });
  assert.equal(placement.drawW > PRODUCT_CROP_OUTPUT_SIZE, true);
  assert.equal(placement.drawH, PRODUCT_CROP_OUTPUT_SIZE * 1.5);
  assert.ok(placement.drawX <= 0 && placement.drawX >= PRODUCT_CROP_OUTPUT_SIZE - placement.drawW);
  assert.ok(placement.drawY <= 0 && placement.drawY >= PRODUCT_CROP_OUTPUT_SIZE - placement.drawH);

  // Dynamic pan range supports wide images zoomed to 3x beyond the old 180px cap
  const bounds3x = getMaxCropOffset({ imgWidth: 2000, imgHeight: 1000, zoom: 3, previewSize: 360 });
  assert.ok(bounds3x.maxX > 180);
  assert.ok(bounds3x.maxY > 180);
});

test("optimizeCloudinaryUrl injects f_auto,q_auto,w_* cleanly and preserves SVGs", () => {
  const hero = optimizeCloudinaryUrl(CLOUDINARY_ASSETS.heroInterior, { width: 1280 });
  assert.ok(hero.includes("/image/upload/f_auto,q_auto,w_1280,c_limit/"));
  assert.equal(optimizeCloudinaryUrl(CLOUDINARY_ASSETS.faviconSvg, { width: 64 }), CLOUDINARY_ASSETS.faviconSvg);
  assert.equal(optimizeCloudinaryUrl(hero, { width: 800 }), hero);
});

test("order helpers track active item quantities and item/order wallet refunds without double counting", () => {
  assert.equal(getItemActiveQuantity({ quantity: 3, cancelledQuantity: 1 }), 2);
  assert.equal(getItemActiveQuantity({ quantity: 2, cancelledQuantity: 2 }), 0);

  assert.equal(
    getOrderRefundedAmount({
      status: "Confirmed",
      total: 400,
      originalTotal: 750,
      refundedAmount: 350,
      walletRefundedTotal: 350,
    }),
    350
  );

  assert.equal(
    getOrderRefundedAmount({
      status: "Cancelled",
      total: 0,
      originalTotal: 924,
      walletRefundedTotal: 924,
      payment: { status: "refunded", refundStatus: "processed" },
    }),
    924
  );

  const mixedBreakdown = getOrderRefundBreakdown({
    status: "Cancelled",
    total: 309,
    originalTotal: 624,
    walletRefundedTotal: 315,
    refundedAmount: 624,
    payment: { status: "refunded", refundStatus: "processed", refundedAmount: 309 },
  });
  assert.deepEqual(mixedBreakdown, {
    walletRefunded: 315,
    gatewayRefunded: 309,
    totalRefunded: 624,
  });

  // Pre-payment item cancel (originalTotal 640 -> total 340) -> Retry Payment (capturedAmount 340) -> Final item cancel
  // Must report 340 refunded, NEVER 640!
  const retryCancelledOrder = {
    status: "Cancelled",
    total: 0,
    originalTotal: 640,
    walletRefundedTotal: 340,
    refundedAmount: 340,
    payment: {
      method: "razorpay",
      status: "refunded",
      refundStatus: "processed",
      capturedAmount: 340,
    },
  };
  assert.equal(getOrderRefundedAmount(retryCancelledOrder), 340);
  assert.deepEqual(getOrderRefundBreakdown(retryCancelledOrder), {
    walletRefunded: 340,
    gatewayRefunded: 0,
    totalRefunded: 340,
  });

  // Even if capturedAmount is omitted on a cancelled order with explicit refundedAmount/walletRefundedTotal
  assert.equal(
    getOrderRefundedAmount({
      status: "Cancelled",
      total: 0,
      originalTotal: 640,
      walletRefundedTotal: 340,
      refundedAmount: 340,
      payment: { status: "refunded", refundStatus: "processed" },
    }),
    340
  );

  // Zero-payable cancelled order must report 0
  assert.equal(
    getOrderRefundedAmount({
      status: "Cancelled",
      total: 0,
      originalTotal: 0,
      payment: { status: "refunded", refundStatus: "processed" },
    }),
    0
  );

  // Mixed Razorpay item-cancel (₹315 to wallet) + post-delivery processed return (₹309 via Razorpay)
  // Both legacy (missing payment.refundedAmount) and reconciled records must sum to ₹624
  const mixedRzpReturnLegacy = {
    status: "Returned",
    total: 309,
    originalTotal: 624,
    walletRefundedTotal: 315,
    refundedAmount: 315,
    payment: { method: "razorpay", status: "refunded", refundStatus: "processed" },
    returnHistory: [{ status: "approved", refundStatus: "processed", refundAmount: 309 }],
  };
  assert.equal(getOrderRefundedAmount(mixedRzpReturnLegacy), 624);
  assert.deepEqual(getOrderRefundBreakdown(mixedRzpReturnLegacy), {
    walletRefunded: 315,
    gatewayRefunded: 309,
    totalRefunded: 624,
  });

  const mixedRzpReturnReconciled = {
    status: "Returned",
    total: 309,
    originalTotal: 624,
    walletRefundedTotal: 315,
    refundedAmount: 624,
    payment: {
      method: "razorpay",
      status: "refunded",
      refundStatus: "processed",
      refundedAmount: 309,
    },
    returnHistory: [{ status: "approved", refundStatus: "processed", refundAmount: 309 }],
  };
  assert.equal(getOrderRefundedAmount(mixedRzpReturnReconciled), 624);
  assert.deepEqual(getOrderRefundBreakdown(mixedRzpReturnReconciled), {
    walletRefunded: 315,
    gatewayRefunded: 309,
    totalRefunded: 624,
  });

  // Mixed COD/Wallet item-cancel (₹315) + approved return (₹309 -> ₹624 walletRefundedTotal) must NOT double count
  const mixedWalletReturn = {
    status: "Returned",
    total: 309,
    originalTotal: 624,
    walletRefundedTotal: 624,
    refundedAmount: 624,
    payment: { method: "wallet", status: "refunded", refundStatus: "processed" },
    returnHistory: [{ status: "approved", refundStatus: "processed", refundAmount: 309 }],
  };
  assert.deepEqual(getOrderRefundBreakdown(mixedWalletReturn), {
    walletRefunded: 624,
    gatewayRefunded: 0,
    totalRefunded: 624,
  });

  // Razorpay order return credited directly to GreenLeaf Wallet must NOT double-count as gatewayRefunded
  const razorpayWalletReturn = {
    status: "Returned",
    total: 309,
    originalTotal: 624,
    walletRefundedTotal: 624,
    refundedAmount: 624,
    payment: { method: "razorpay", status: "refunded", refundStatus: "processed", refundedAmount: 0 },
    returnHistory: [
      { status: "approved", refundStatus: "processed", refundDestination: "wallet", refundAmount: 309 },
    ],
  };
  assert.equal(getOrderRefundedAmount(razorpayWalletReturn), 624);
  assert.deepEqual(getOrderRefundBreakdown(razorpayWalletReturn), {
    walletRefunded: 624,
    gatewayRefunded: 0,
    totalRefunded: 624,
  });
});

test("useDebouncedValue debounces rapid updates at 300ms and clears immediately on empty string; SignOutModal cancels cleanly and confirms auth cleanup", async (t) => {
  assert.equal(DEFAULT_DEBOUNCE_MS, 300);

  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevLocalStorage = globalThis.localStorage;
  const prevSessionStorage = globalThis.sessionStorage;
  const prevIFrame = globalThis.HTMLIFrameElement;

  const docListeners = new Map();
  const rootEl = new MockElement("DIV");
  globalThis.HTMLIFrameElement = class {};
  globalThis.localStorage = createStorageMock();
  globalThis.sessionStorage = createStorageMock();
  globalThis.document = {
    nodeType: 9,
    defaultView: globalThis,
    activeElement: null,
    documentElement: new MockElement("HTML"),
    body: new MockElement("BODY"),
    head: new MockElement("HEAD"),
    contains: () => true,
    createElement: (tag) => new MockElement(String(tag).toUpperCase()),
    createElementNS: (_ns, tag) => new MockElement(String(tag).toUpperCase()),
    createTextNode: (text) => {
      const n = new MockElement("#text");
      n.nodeValue = String(text);
      return n;
    },
    createComment: (text) => {
      const n = new MockElement("#comment");
      n.nodeType = 8;
      n.nodeValue = String(text);
      return n;
    },
    addEventListener: (type, fn) => {
      const l = docListeners.get(type) || [];
      l.push(fn);
      docListeners.set(type, l);
    },
    removeEventListener: (type, fn) => {
      const l = docListeners.get(type) || [];
      docListeners.set(type, l.filter((x) => x !== fn));
    },
  };

  let replacedLocation = null;
  globalThis.window = {
    document: globalThis.document,
    HTMLIFrameElement: globalThis.HTMLIFrameElement,
    location: {
      pathname: "/profile",
      search: "",
      replace: (url) => {
        replacedLocation = url;
      },
    },
    dispatchEvent: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  const vite = await createServer({
    root: clientRoot,
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
    logLevel: "silent",
  });

  t.after(async () => {
    await vite.close();
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    globalThis.localStorage = prevLocalStorage;
    globalThis.sessionStorage = prevSessionStorage;
    globalThis.HTMLIFrameElement = prevIFrame;
  });

  const { default: useDebouncedValue } = await vite.ssrLoadModule("/src/hooks/useDebouncedValue.js");
  const { default: SignOutModal } = await vite.ssrLoadModule("/src/components/common/SignOutModal.jsx");
  const { performSignOutCleanup } = await vite.ssrLoadModule("/src/utils/signOut.js");

  // 1) Test useDebouncedValue behavior
  const seenValues = [];
  function DebounceHarness({ value }) {
    const debounced = useDebouncedValue(value, 60);
    useEffect(() => {
      seenValues.push(debounced);
    }, [debounced]);
    return React.createElement("span", null, debounced);
  }

  const root = createRoot(rootEl);
  root.render(React.createElement(DebounceHarness, { value: "" }));
  await new Promise((r) => setTimeout(r, 25));
  root.render(React.createElement(DebounceHarness, { value: "m" }));
  await new Promise((r) => setTimeout(r, 15));
  root.render(React.createElement(DebounceHarness, { value: "mo" }));
  await new Promise((r) => setTimeout(r, 15));
  root.render(React.createElement(DebounceHarness, { value: "monstera" }));
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(seenValues, ["", "monstera"]);

  // Clearing to "" resolves promptly AND does NOT snap back to stale pre-clear value when user next types "f"
  root.render(React.createElement(DebounceHarness, { value: "" }));
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(seenValues[seenValues.length - 1], "");
  root.render(React.createElement(DebounceHarness, { value: "f" }));
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(seenValues[seenValues.length - 1], "");
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(seenValues[seenValues.length - 1], "f");
  root.unmount();
  await new Promise((r) => setTimeout(r, 20));

  // 2) Test SignOutModal Cancel leaves session intact & Confirm clears auth & redirects
  globalThis.localStorage.setItem("greenleafToken", "test-jwt-token");
  globalThis.localStorage.setItem("greenleafUser", JSON.stringify({ name: "Maya" }));

  let modalOpen = true;
  let cancelCount = 0;
  const modalRootEl = new MockElement("DIV");
  const modalRoot = createRoot(modalRootEl);

  function renderSignOut() {
    modalRoot.render(
      React.createElement(SignOutModal, {
        isOpen: modalOpen,
        userRole: "customer",
        userName: "Maya",
        onClose: () => {
          cancelCount += 1;
          modalOpen = false;
        },
        onConfirm: () => performSignOutCleanup({ redirectTo: "/login" }),
      })
    );
  }

  renderSignOut();
  await new Promise((r) => setTimeout(r, 30));

  const renderedText = modalRootEl.textContent;
  assert.ok(renderedText.includes("Are you sure you want to sign out"));
  assert.ok(renderedText.includes("Sign out"));
  assert.ok(renderedText.includes("Cancel"));

  // Simulate Escape key -> closes without signing out!
  const escHandlers = docListeners.get("keydown") || [];
  escHandlers.forEach((fn) => fn({ key: "Escape" }));
  assert.equal(cancelCount, 1);
  assert.equal(globalThis.localStorage.getItem("greenleafToken"), "test-jwt-token");

  // Re-open & click Sign out -> clears auth & redirects to /login
  modalOpen = true;
  renderSignOut();
  await new Promise((r) => setTimeout(r, 30));
  const buttons = collectNodes(modalRootEl, (n) => n.tagName === "BUTTON");
  const confirmBtn = buttons.find((b) => b.textContent.includes("Sign out"));
  assert.ok(confirmBtn);
  confirmBtn.dispatchEvent({ type: "click", bubbles: true });
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(globalThis.localStorage.getItem("greenleafToken"), null);
  assert.equal(globalThis.localStorage.getItem("greenleafUser"), null);
  assert.equal(replacedLocation, "/login");

  modalRoot.unmount();
  await new Promise((r) => setTimeout(r, 20));

  // 3) Nested Modal Escape isolation: pressing Escape closes ONLY the topmost modal
  const Modal = (await vite.ssrLoadModule("/src/components/common/Modal.jsx")).default;
  let outerClosed = 0;
  let innerClosed = 0;
  const nestedRootEl = new MockElement("DIV");
  const nestedRoot = createRoot(nestedRootEl);
  nestedRoot.render(
    React.createElement(
      React.Fragment,
      null,
      React.createElement(Modal, { isOpen: true, onClose: () => { outerClosed += 1; }, title: "Outer Modal" }),
      React.createElement(Modal, { isOpen: true, onClose: () => { innerClosed += 1; }, title: "Inner Crop Modal" })
    )
  );
  await new Promise((r) => setTimeout(r, 25));
  const nestedEscHandlers = [...(docListeners.get("keydown") || [])];

  // Tab focus trap inside topmost modal cycles between first and last focusable button
  const innerCard = collectNodes(nestedRootEl, (n) => n.attributes?.class === "gl-reusable-modal-card")[1];
  const innerButtons = innerCard.querySelectorAll("button:not([disabled])");
  assert.ok(innerButtons.length >= 2);
  innerButtons[innerButtons.length - 1].focus();
  let tabPrevented = false;
  nestedEscHandlers.forEach((fn) =>
    fn({ key: "Tab", shiftKey: false, preventDefault: () => { tabPrevented = true; } })
  );
  assert.equal(tabPrevented, true);
  assert.equal(globalThis.document.activeElement, innerButtons[0]);
  tabPrevented = false;
  nestedEscHandlers.forEach((fn) =>
    fn({ key: "Tab", shiftKey: true, preventDefault: () => { tabPrevented = true; } })
  );
  assert.equal(tabPrevented, true);
  assert.equal(globalThis.document.activeElement, innerButtons[innerButtons.length - 1]);

  nestedEscHandlers.forEach((fn) => fn({ key: "Escape", stopPropagation: () => {} }));
  assert.equal(innerClosed, 1);
  assert.equal(outerClosed, 0);
  nestedRoot.unmount();
  await new Promise((r) => setTimeout(r, 20));

  // 4) Modal typing focus stability: inline onClose changes on every keystroke must NOT steal focus back to Cancel button
  const typingRootEl = new MockElement("DIV");
  const typingRoot = createRoot(typingRootEl);
  function renderModalWithValue(val) {
    typingRoot.render(
      React.createElement(
        Modal,
        {
          isOpen: true,
          onClose: () => {
            void val;
          },
          title: "Cancel Reason",
          confirmText: "Submit",
          onConfirm: () => {},
        },
        React.createElement("textarea", {
          value: val,
          onChange: () => {},
          "aria-label": "Reason",
        })
      )
    );
  }
  renderModalWithValue("");
  await new Promise((r) => setTimeout(r, 25));
  const textarea = collectNodes(typingRootEl, (n) => n.tagName === "TEXTAREA")[0];
  assert.ok(textarea);
  textarea.focus();
  assert.equal(globalThis.document.activeElement, textarea);

  renderModalWithValue("a");
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(globalThis.document.activeElement, textarea);

  renderModalWithValue("ab");
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(globalThis.document.activeElement, textarea);

  typingRoot.unmount();
  await new Promise((r) => setTimeout(r, 20));
});

test("Orders list view renders refunded and partially-cancelled orders without ReferenceError in React StrictMode", async (t) => {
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
    visibilityState: "visible",
    documentElement: new MockElement("HTML"),
    body: new MockElement("BODY"),
    head: new MockElement("HEAD"),
    contains: () => true,
    createElement: (tag) => new MockElement(String(tag).toUpperCase()),
    createElementNS: (_ns, tag) => new MockElement(String(tag).toUpperCase()),
    createTextNode: (text) => {
      const n = new MockElement("#text");
      n.nodeValue = String(text);
      return n;
    },
    createComment: (text) => {
      const n = new MockElement("#comment");
      n.nodeType = 8;
      n.nodeValue = String(text);
      return n;
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  globalThis.HTMLIFrameElement = class HTMLIFrameElement {};
  globalThis.localStorage = createStorageMock();
  globalThis.sessionStorage = createStorageMock();
  globalThis.document = doc;
  Object.defineProperty(globalThis, "navigator", {
    value: { userAgent: "node" },
    configurable: true,
  });
  globalThis.location = { pathname: "/orders", search: "", href: "http://localhost:5173/orders" };
  globalThis.history = { replaceState: () => {}, pushState: () => {} };
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
  globalThis.dispatchEvent = () => true;
  globalThis.CustomEvent = class CustomEvent extends Event {
    constructor(type, options) {
      super(type);
      this.detail = options?.detail;
    }
  };
  globalThis.EventSource = class MockEventSource {
    addEventListener() {}
    close() {}
  };
  globalThis.window = {
    document: doc,
    HTMLIFrameElement: globalThis.HTMLIFrameElement,
    location: globalThis.location,
    history: globalThis.history,
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
  };

  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  const jwtHeader = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const jwtBody = Buffer.from(JSON.stringify({ exp: futureExp, role: "customer" })).toString("base64url");
  globalThis.localStorage.setItem("greenleafToken", `${jwtHeader}.${jwtBody}.sig`);
  globalThis.localStorage.setItem("greenleafUser", JSON.stringify({ name: "Maya", role: "customer" }));

  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("/api/orders/events")) {
      return new Response("", { status: 200, headers: { "Content-Type": "text/event-stream" } });
    }
    if (u.includes("/api/orders")) {
      return new Response(
        JSON.stringify({
          orders: [
            {
              _id: "ord_partial_1",
              number: "GL-PARTIAL-01",
              createdAt: "2026-12-01T10:00:00.000Z",
              status: "Confirmed",
              total: 309,
              originalTotal: 624,
              walletRefundedTotal: 315,
              refundedAmount: 315,
              payment: { method: "razorpay", status: "paid", capturedAmount: 624 },
              items: [
                {
                  _id: "it_1",
                  product: "prod_1",
                  name: "Snake Plant",
                  quantity: 1,
                  cancelledQuantity: 1,
                  activeQuantity: 0,
                  unitAmount: 300,
                },
                {
                  _id: "it_2",
                  product: "prod_2",
                  name: "Terracotta Pot",
                  quantity: 1,
                  cancelledQuantity: 0,
                  activeQuantity: 1,
                  unitAmount: 200,
                },
              ],
            },
            {
              _id: "ord_retry_2",
              number: "GL-RETRY-CANCEL-02",
              createdAt: "2026-12-02T10:00:00.000Z",
              status: "Cancelled",
              total: 0,
              originalTotal: 640,
              walletRefundedTotal: 340,
              refundedAmount: 340,
              payment: {
                method: "razorpay",
                status: "refunded",
                refundStatus: "processed",
                capturedAmount: 340,
              },
              items: [
                {
                  _id: "it_3",
                  product: "prod_3",
                  name: "Fiddle Leaf",
                  quantity: 1,
                  cancelledQuantity: 1,
                  activeQuantity: 0,
                  unitAmount: 300,
                },
              ],
            },
          ],
          total: 2,
          allOrdersCount: 2,
          page: 1,
          totalPages: 1,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (u.includes("/api/auth/me")) {
      return new Response(
        JSON.stringify({ user: { _id: "u1", name: "Maya", role: "customer" } }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (u.includes("/api/cart")) {
      return new Response(JSON.stringify({ items: [], itemsCount: 0 }), { status: 200 });
    }
    if (u.includes("/api/wishlist")) {
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    }
    if (u.includes("/api/notifications")) {
      return new Response(JSON.stringify({ notifications: [], unreadCount: 0 }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  };

  const vite = await createServer({
    root: clientRoot,
    server: { middlewareMode: true, hmr: false },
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

  const { default: Orders } = await vite.ssrLoadModule("/src/pages/shop/Orders.jsx");
  const container = new MockElement("DIV");
  const renderErrors = [];
  const root = createRoot(container, {
    onCaughtError: (err) => renderErrors.push(err),
    onUncaughtError: (err) => renderErrors.push(err),
  });
  root.render(React.createElement(React.StrictMode, null, React.createElement(Orders)));

  const started = Date.now();
  while (!container.textContent.includes("GL-PARTIAL-01")) {
    if (renderErrors.length > 0) {
      throw renderErrors[0];
    }
    if (Date.now() - started > 2500) {
      throw new Error(`Orders list did not render expected order cards. Text: ${container.textContent}`);
    }
    await new Promise((r) => setTimeout(r, 20));
  }

  assert.equal(renderErrors.length, 0);
  const text = container.textContent;
  assert.ok(text.includes("GL-PARTIAL-01"));
  assert.ok(text.includes("(1 cancelled)"));
  assert.ok(text.includes("Refunded: ₹315"));
  assert.ok(text.includes("GL-RETRY-CANCEL-02"));
  assert.ok(text.includes("Refunded: ₹340"));
  assert.equal(text.includes("Refunded: ₹640"), false);

  root.unmount();
  await new Promise((r) => setTimeout(r, 30));
});

test("googleAuthHelper & GoogleSignInModal wait for async GSI, surface password-link prompt, and handle popup block", async (t) => {
  const saved = {
    window: globalThis.window,
    document: globalThis.document,
    fetch: globalThis.fetch,
    HTMLIFrameElement: globalThis.HTMLIFrameElement,
    addEventListener: globalThis.addEventListener,
    removeEventListener: globalThis.removeEventListener,
    navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
  };

  const doc = {
    nodeType: 9,
    defaultView: globalThis,
    activeElement: null,
    visibilityState: "visible",
    documentElement: new MockElement("HTML"),
    body: new MockElement("BODY"),
    head: new MockElement("HEAD"),
    contains: () => true,
    querySelectorAll: () => [],
    createElement: (tag) => new MockElement(String(tag).toUpperCase()),
    createElementNS: (_ns, tag) => new MockElement(String(tag).toUpperCase()),
    createTextNode: (text) => {
      const n = new MockElement("#text");
      n.nodeValue = String(text);
      return n;
    },
    createComment: (text) => {
      const n = new MockElement("#comment");
      n.nodeType = 8;
      n.nodeValue = String(text);
      return n;
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  globalThis.HTMLIFrameElement = class HTMLIFrameElement {};
  Object.defineProperty(globalThis, "navigator", {
    value: { userAgent: "node" },
    configurable: true,
  });
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
  globalThis.document = doc;
  globalThis.window = {
    document: doc,
    HTMLIFrameElement: globalThis.HTMLIFrameElement,
    VITE_GOOGLE_CLIENT_ID: "client-test-id.apps.googleusercontent.com",
    location: { origin: "https://greenleaf-plantshop.duckdns.org" },
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  const vite = await createServer({
    root: clientRoot,
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
    logLevel: "silent",
  });

  t.after(async () => {
    await vite.close();
    globalThis.window = saved.window;
    globalThis.document = saved.document;
    globalThis.fetch = saved.fetch;
    globalThis.HTMLIFrameElement = saved.HTMLIFrameElement;
    globalThis.addEventListener = saved.addEventListener;
    globalThis.removeEventListener = saved.removeEventListener;
    if (saved.navigator) Object.defineProperty(globalThis, "navigator", saved.navigator);
  });

  const { triggerGoogleSignIn } = await vite.ssrLoadModule("/src/utils/googleAuthHelper.js");
  const { default: GoogleSignInModal } = await vite.ssrLoadModule(
    "/src/components/auth/GoogleSignInModal.jsx"
  );

  // 1. GSI loads asynchronously after 90ms & server responds 409 requiresPasswordLink
  globalThis.fetch = async (url) => {
    assert.ok(String(url).includes("/api/auth/google"));
    return new Response(
      JSON.stringify({
        requiresPasswordLink: true,
        email: "existing@example.com",
        message: "Confirm password to link Google.",
      }),
      { status: 409, headers: { "Content-Type": "application/json" } }
    );
  };

  setTimeout(() => {
    globalThis.window.google = {
      accounts: {
        oauth2: {
          initTokenClient: ({ callback }) => ({
            requestAccessToken: () => callback({ access_token: "oauth_access_tok" }),
          }),
        },
        id: { initialize: () => {}, prompt: () => {}, renderButton: () => {} },
      },
    };
  }, 90);

  const linkResult = await new Promise((resolve, reject) => {
    triggerGoogleSignIn({
      onRequiresPasswordLink: resolve,
      onError: (err) => reject(new Error(err)),
    });
  });
  assert.equal(linkResult.requiresPasswordLink, true);
  assert.equal(linkResult.email, "existing@example.com");
  assert.equal(linkResult.accessToken, "oauth_access_tok");

  // 2. Popup blocked routes cleanly via onPopupBlocked
  globalThis.window.google.accounts.oauth2.initTokenClient = ({ error_callback }) => ({
    requestAccessToken: () => error_callback({ type: "popup_failed_to_open" }),
  });
  let popupBlockedTriggered = false;
  await triggerGoogleSignIn({
    onPopupBlocked: () => {
      popupBlockedTriggered = true;
    },
    onError: (err) => {
      throw new Error(`Unexpected onError: ${err}`);
    },
  });
  assert.equal(popupBlockedTriggered, true);

  // 3. GoogleSignInModal renders password-link UI without fake hardcoded accounts
  const container = new MockElement("DIV");
  const root = createRoot(container);
  root.render(
    React.createElement(GoogleSignInModal, {
      isOpen: true,
      onClose: () => {},
      mode: "signup",
      linkContext: {
        type: "linkPassword",
        email: "existing@example.com",
        accessToken: "oauth_access_tok",
      },
    })
  );
  await new Promise((r) => setTimeout(r, 40));
  const modalText = container.textContent;
  assert.ok(modalText.includes("Link Google to your account"));
  assert.ok(modalText.includes("existing@example.com"));
  assert.equal(modalText.includes("akkugd8"), false);
  assert.equal(modalText.includes("ashirmp2.0"), false);

  root.unmount();
  await new Promise((r) => setTimeout(r, 30));
});
