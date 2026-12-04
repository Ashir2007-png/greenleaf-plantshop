import test from "node:test";
import assert from "node:assert/strict";
import { navigateTo } from "../src/utils/navigation.js";
import { cachedFetch, invalidateClientCache } from "../src/utils/cachedFetch.js";
import { resolveApiOrigin } from "../src/config/api.js";

test("navigateTo uses History API and emits greenleaf-navigate without full reload", () => {
  const savedWindow = globalThis.window;
  const savedCustomEvent = globalThis.CustomEvent;
  const historyCalls = [];
  const dispatched = [];
  let scrolledTo = null;

  globalThis.CustomEvent = class CustomEvent extends Event {
    constructor(type, options) {
      super(type);
      this.detail = options?.detail;
    }
  };
  globalThis.window = {
    history: {
      pushState(_state, _title, url) {
        historyCalls.push(["push", url]);
      },
      replaceState(_state, _title, url) {
        historyCalls.push(["replace", url]);
      },
    },
    dispatchEvent(event) {
      dispatched.push(event);
      return true;
    },
    scrollTo(x, y) {
      scrolledTo = [x, y];
    },
    location: {
      href: "http://localhost:5173/",
      replace() {},
    },
  };

  try {
    navigateTo("/shop?category=cat1");
    assert.deepEqual(historyCalls[0], ["push", "/shop?category=cat1"]);
    assert.equal(dispatched.length, 1);
    assert.equal(dispatched[0].type, "greenleaf-navigate");
    assert.equal(dispatched[0].detail.url, "/shop?category=cat1");
    assert.deepEqual(scrolledTo, [0, 0]);

    navigateTo("/login", { replace: true });
    assert.deepEqual(historyCalls[1], ["replace", "/login"]);
  } finally {
    globalThis.window = savedWindow;
    globalThis.CustomEvent = savedCustomEvent;
  }
});

test("cachedFetch deduplicates concurrent GET requests and invalidates /auth/me on mutations", async () => {
  const savedFetch = globalThis.fetch;
  let fetchCount = 0;

  invalidateClientCache();
  globalThis.fetch = async (url, options = {}) => {
    fetchCount += 1;
    if ((options.method || "GET") === "PATCH") {
      return new Response(JSON.stringify({ user: { name: "Updated" } }), { status: 200 });
    }
    return new Response(JSON.stringify({ url, call: fetchCount }), { status: 200 });
  };

  try {
    const [r1, r2] = await Promise.all([
      cachedFetch("http://localhost:5001/api/auth/me", { headers: { Authorization: "Bearer tok" } }, 15000),
      cachedFetch("http://localhost:5001/api/auth/me", { headers: { Authorization: "Bearer tok" } }, 15000),
    ]);
    assert.equal(fetchCount, 1);
    assert.deepEqual(await r1.json(), await r2.json());

    const r3 = await cachedFetch("http://localhost:5001/api/auth/me", { headers: { Authorization: "Bearer tok" } }, 15000);
    assert.equal(fetchCount, 1);
    assert.equal((await r3.json()).call, 1);

    await cachedFetch("http://localhost:5001/api/auth/me", {
      method: "PATCH",
      headers: { Authorization: "Bearer tok" },
      body: JSON.stringify({ name: "Updated" }),
    });
    assert.equal(fetchCount, 2);

    const r4 = await cachedFetch("http://localhost:5001/api/auth/me", { headers: { Authorization: "Bearer tok" } }, 15000);
    assert.equal(fetchCount, 3);
    assert.equal((await r4.json()).call, 3);
  } finally {
    invalidateClientCache();
    globalThis.fetch = savedFetch;
  }
});

test("resolveApiOrigin avoids calling localhost API from remote HTTPS origins", () => {
  assert.equal(
    resolveApiOrigin("http://localhost:5001", {
      hostname: "3.107.246.30",
      origin: "https://3.107.246.30",
    }),
    "https://3.107.246.30"
  );
  assert.equal(
    resolveApiOrigin("http://localhost:5001", {
      hostname: "localhost",
      origin: "http://localhost:5173",
    }),
    "http://localhost:5001"
  );
  assert.equal(
    resolveApiOrigin("https://api.greenleaf.shop", {
      hostname: "greenleaf.shop",
      origin: "https://greenleaf.shop",
    }),
    "https://api.greenleaf.shop"
  );
});
