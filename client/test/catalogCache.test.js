import assert from "node:assert/strict";
import test from "node:test";
import { cachedFetch, invalidateClientCache } from "../src/utils/cachedFetch.js";

test("catalog responses leave the client memory cache when an offer changes", async (t) => {
  invalidateClientCache();
  t.after(() => invalidateClientCache());

  const start = Date.UTC(2026, 0, 1);
  const transition = start + 2000;
  let now = start;
  t.mock.method(Date, "now", () => now);

  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json(
    { price: now < transition ? 800 : 1000 },
    { headers: now < transition ? { Expires: new Date(transition).toUTCString() } : {} },
  ));
  const readProduct = async () => (await cachedFetch("/api/products/fixture", {}, 30_000)).json();
  assert.equal((await readProduct()).price, 800);
  now = transition - 1;
  assert.equal((await readProduct()).price, 800);
  assert.equal(fetch.mock.callCount(), 1);

  now = transition;
  assert.equal((await readProduct()).price, 1000);
  assert.equal(fetch.mock.callCount(), 2);
});
