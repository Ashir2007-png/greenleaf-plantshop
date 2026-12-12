import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { build } from "vite";
import { cachedFetch, invalidateClientCache } from "../src/utils/cachedFetch.js";
import {
  readShopStateFromSearch,
  resolvePublicApiOrigin,
  shopProductsQuery,
  startCatalogRequests,
} from "../src/utils/catalogStartup.js";

const origin = "https://greenleaf.example";
const clientRoot = fileURLToPath(new URL("../", import.meta.url));

test("the built public routes preload only their own assets and start the exact catalog requests", async () => {
  const result = await build({ root: clientRoot, logLevel: "silent", build: { write: false } });
  const outputs = Array.isArray(result) ? result.flatMap((part) => part.output) : result.output;
  const html = String(outputs.find((asset) => asset.fileName === "index.html").source);
  const [, head] = html.match(/<head>([\s\S]*?)<\/head>/);
  const [, startup] = head.match(/<script>([\s\S]*?)<\/script>/);
  assert.match(html, /<template id="greenleaf-home-shell-template">[\s\S]*?<img class="gl-hero-photo"/);
  assert.doesNotMatch(head, /accounts\.google\.com\/gsi\/client/);

  function startupFor(path, mobile = false) {
    const hrefs = [];
    const fetches = [];
    const location = new URL(path, origin);
    const browser = {
      location,
      fetch(url) {
        fetches.push(url);
        return Promise.resolve(new Response("{}"));
      },
    };
    runInNewContext(startup, {
      window: browser,
      location,
      URLSearchParams,
      matchMedia: () => ({ matches: mobile }),
      document: { createElement: () => ({}), head: { append: (link) => hrefs.push(link) } },
    });
    return { hrefs, fetches };
  }

  const home = startupFor("/", true);
  assert.ok(home.hrefs.some((link) => /\/Home-.*\.js$/.test(link.href) && link.rel === "modulepreload"));
  assert.ok(home.hrefs.some((link) => /w_720.*hero-interior/.test(link.href) && link.as === "image"));
  assert.deepEqual(home.fetches, [
    origin + "/api/categories",
    origin + "/api/products?limit=24&sort=newest",
  ]);

  const shop = startupFor("/shop/?search=fern&category=indoor&sortBy=price-low&minPrice=20&maxPrice=500&page=2");
  assert.ok(shop.hrefs.some((link) => /\/Shop-.*\.js$/.test(link.href) && link.rel === "modulepreload"));
  assert.ok(shop.hrefs.some((link) => /\/Shop-.*\.css$/.test(link.href) && link.as === "style"));
  assert.ok(shop.hrefs.every((link) => !/\/Home-|\/ProductDetails-|hero-interior/.test(link.href)));
  assert.deepEqual(shop.fetches, [
    origin + "/api/products?q=fern&category=indoor&minPrice=20&maxPrice=500&sort=price-low&page=2&limit=12",
  ]);

  const detail = startupFor("/product/plant");
  assert.ok(detail.hrefs.some((link) => /\/ProductDetails-.*\.js$/.test(link.href)));
  assert.deepEqual(detail.fetches, []);
  assert.deepEqual(startupFor("/admin/orders").hrefs, []);
});

test("early results share a single GET and are discarded on offer expiry or catalog invalidation", async (t) => {
  const originalWindow = globalThis.window;
  const browser = {
    location: new URL("/shop", origin),
    fetch: async () => new Response(JSON.stringify({ source: "head" })),
  };
  globalThis.window = browser;
  t.after(() => {
    invalidateClientCache();
    globalThis.window = originalWindow;
  });
  const fallback = t.mock.method(globalThis, "fetch", async () =>
    new Response(JSON.stringify({ source: "fetch" })));
  const url = origin + "/api/products?sort=newest&page=1&limit=12";
  function start() {
    startCatalogRequests(browser, "", resolvePublicApiOrigin, readShopStateFromSearch, shopProductsQuery);
  }

  start();
  const responses = await Promise.all([cachedFetch(url, {}, 30000), cachedFetch(url, {}, 30000)]);
  assert.deepEqual(await Promise.all(responses.map((response) => response.json())), [
    { source: "head" }, { source: "head" },
  ]);
  assert.equal(fallback.mock.callCount(), 0);

  invalidateClientCache("/products");
  browser.fetch = async () => new Response(JSON.stringify({ source: "expired" }), {
    headers: { Expires: new Date(Date.now() - 1000).toUTCString() },
  });
  start();
  assert.deepEqual(await (await cachedFetch(url, {}, 30000)).json(), { source: "fetch" });

  invalidateClientCache("/products");
  start();
  invalidateClientCache("/products");
  assert.equal(browser.greenLeafCatalogStartup.size, 0);
  assert.deepEqual(await (await cachedFetch(url, {}, 30000)).json(), { source: "fetch" });
  assert.equal(fallback.mock.callCount(), 2);
});
