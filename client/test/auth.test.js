import test from "node:test";
import assert from "node:assert/strict";
import {
  clearAuthStorage,
  getAuthRedirectPath,
  getAuthToken,
  getStoredUser,
  isTokenUsable,
  syncStoredUser,
} from "../src/utils/auth.js";
import { getCartSummaryAmounts } from "../src/utils/cartSummary.js";

function createJwt(payload) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.sig`;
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

test("isTokenUsable validates JWT expiry cleanly", () => {
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  const pastExp = Math.floor(Date.now() / 1000) - 60;

  assert.equal(isTokenUsable(null), false);
  assert.equal(isTokenUsable("not-a-jwt"), false);
  assert.equal(isTokenUsable(createJwt({})), false);
  assert.equal(isTokenUsable(createJwt({ exp: pastExp })), false);
  assert.equal(isTokenUsable(createJwt({ exp: futureExp })), true);
});

test("getAuthRedirectPath skips expired tokens and routes valid users by role", () => {
  const prevLocal = globalThis.localStorage;
  const prevSession = globalThis.sessionStorage;
  globalThis.localStorage = createStorageMock();
  globalThis.sessionStorage = createStorageMock();

  try {
    const pastToken = createJwt({ exp: Math.floor(Date.now() / 1000) - 30 });
    globalThis.localStorage.setItem("greenleafToken", pastToken);
    globalThis.localStorage.setItem("greenleafUser", JSON.stringify({ role: "admin" }));
    assert.equal(getAuthRedirectPath(), null);

    const validToken = createJwt({ exp: Math.floor(Date.now() / 1000) + 3600 });
    globalThis.localStorage.setItem("greenleafToken", validToken);
    assert.equal(getAuthRedirectPath(), "/admin");

    globalThis.localStorage.setItem("greenleafUser", JSON.stringify({ role: "customer" }));
    assert.equal(getAuthRedirectPath(), "/");
    assert.equal(getAuthToken(), validToken);
    assert.deepEqual(getStoredUser(), { role: "customer" });

    clearAuthStorage();
    assert.equal(getAuthToken(), null);
    assert.equal(getStoredUser(), null);
  } finally {
    globalThis.localStorage = prevLocal;
    globalThis.sessionStorage = prevSession;
  }
});

test("getCartSummaryAmounts prevents floating-point drift on decimal prices", () => {
  const result = getCartSummaryAmounts({
    subtotal: 59.97,
    items: [
      { product: { price: 29.99, effectivePrice: 19.99 }, quantity: 3 },
    ],
  });
  assert.deepEqual(result, { originalSubtotal: 89.97, totalSavings: 30 });
});

test("syncStoredUser keeps sessionStorage auth isolated when sessionStorage is active", () => {
  const prevWindow = globalThis.window;
  const prevLocal = globalThis.localStorage;
  const prevSession = globalThis.sessionStorage;
  globalThis.window = globalThis;
  globalThis.localStorage = createStorageMock();
  globalThis.sessionStorage = createStorageMock();

  try {
    globalThis.sessionStorage.setItem("greenleafToken", "tok");
    globalThis.sessionStorage.setItem("greenleafUser", JSON.stringify({ name: "Old", role: "customer" }));

    syncStoredUser({ name: "Updated" });

    assert.equal(globalThis.localStorage.getItem("greenleafUser"), null);
    assert.deepEqual(JSON.parse(globalThis.sessionStorage.getItem("greenleafUser")), {
      name: "Updated",
      role: "customer",
    });
  } finally {
    globalThis.window = prevWindow;
    globalThis.localStorage = prevLocal;
    globalThis.sessionStorage = prevSession;
  }
});
