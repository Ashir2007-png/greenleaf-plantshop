import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const {
  STAGING_URL, STAGING_CUSTOMER_TOKEN, STAGING_ADMIN_TOKEN, STAGING_ANALYTICS_START,
  STAGING_ANALYTICS_END, GREENLEAF_CHROME_PATH,
} = process.env;
const origin = new URL(STAGING_URL || "https://invalid.invalid");
if (!STAGING_URL || origin.protocol !== "https:" || origin.href !== `${origin.origin}/`
  || origin.hostname === "greenleaf-plantshop.duckdns.org" || origin.hostname === "3.107.246.30") {
  throw new Error("Set STAGING_URL to the isolated HTTPS staging origin.");
}

function sampleCount(name, defaultCount) {
  const count = Number(process.env[name] ?? defaultCount);
  if (!Number.isSafeInteger(count) || count < 1) throw new Error(`Invalid ${name}`);
  return count;
}

const freshSamples = sampleCount("STAGING_FRESH_SAMPLES", 40);
const warmSamples = sampleCount("STAGING_WARM_SAMPLES", 60);
const browserSamples = sampleCount("STAGING_BROWSER_SAMPLES", 20);
const analytics = new URLSearchParams({ range: "this_month" });
if (STAGING_ANALYTICS_START && STAGING_ANALYTICS_END) {
  analytics.set("range", "custom");
  analytics.set("startDate", STAGING_ANALYTICS_START);
  analytics.set("endDate", STAGING_ANALYTICS_END);
}

const endpoints = [
  ["Products", "/api/products?limit=12&sort=newest"],
  ["Categories", "/api/categories"],
  ["Customer Cart", "/api/cart", "customer"],
  ["Customer Wishlist", "/api/wishlist", "customer"],
  ["Customer Wallet", "/api/wallet", "customer"],
  ["Customer Orders", "/api/orders?page=1&limit=10", "customer"],
  ["Admin Products", "/api/admin/products?page=1&limit=10", "admin"],
  ["Admin Categories", "/api/admin/categories?page=1&limit=10", "admin"],
  ["Admin Reviews", "/api/admin/reviews?page=1&limit=10", "admin"],
  ["Admin Orders", "/api/admin/orders?page=1&limit=10", "admin"],
  ["Admin Analytics", `/api/admin/analytics?${analytics}`, "admin"],
  ["Admin Dashboard", "/api/admin/dashboard", "admin"],
];
const tokens = { customer: STAGING_CUSTOMER_TOKEN, admin: STAGING_ADMIN_TOKEN };
for (const token of Object.values(tokens)) {
  if (token && !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) {
    throw new Error("Staging credentials must be JWTs.");
  }
}
const childEnvironment = { ...process.env };
delete childEnvironment.STAGING_CUSTOMER_TOKEN;
delete childEnvironment.STAGING_ADMIN_TOKEN;

function curl(url, token, count) {
  // Keep bearer credentials out of the curl command line and result logs.
  return new Promise((resolve, reject) => {
    const args = ["--config", "-", "--http2", "--compressed", "--silent", "--show-error",
      "--connect-timeout", "8", "--max-time", "15", "--write-out", "%{json}\n"];
    for (let i = 0; i < count; i += 1) args.push("--output", "/dev/null", url);
    const child = spawn("curl", args, { env: childEnvironment, stdio: ["pipe", "pipe", "pipe"] });
    let output = "";
    let errors = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => { output += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk) => { errors += chunk; });
    child.stdin.on("error", reject);
    child.on("error", reject);
    child.on("close", (code) => {
      if (errors && !output) return reject(new Error(`curl could not run (exit ${code}). Verify HTTP/2 support and TLS trust.`));
      try {
        resolve(output.trim().split("\n").filter(Boolean).map(JSON.parse));
      } catch (error) {
        reject(error);
      }
    });
    child.stdin.end(token ? `header = "Authorization: Bearer ${token}"\n` : "");
  });
}

function stats(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const quantile = (p) => sorted.length ? Math.round(sorted[Math.ceil(p * sorted.length) - 1]) : null;
  return { median: quantile(0.5), p95: quantile(0.95) };
}

function summarize(rows, attempted) {
  const valid = rows.filter((row) => row.response_code === 200
    && row.exitcode === 0 && /^application\/json\b/i.test(row.content_type ?? ""));
  return {
    attempted,
    successful: valid.length,
    successPercent: Math.round((valid.length / attempted) * 10000) / 100,
    httpStatus: [...new Set(rows.map((row) => row.response_code))],
    protocol: [...new Set(valid.map((row) => row.http_version))],
    reconnected: valid.filter((row) => row.num_connects > 0).length,
    dnsMs: stats(valid.map((row) => row.time_namelookup * 1000)),
    tcpMs: stats(valid.map((row) => (row.time_connect - row.time_namelookup) * 1000)),
    tlsMs: stats(valid.map((row) => (row.time_appconnect - row.time_connect) * 1000)),
    ttfbMs: stats(valid.map((row) => row.time_starttransfer * 1000)),
    totalMs: stats(valid.map((row) => row.time_total * 1000)),
  };
}

async function measureApi() {
  for (const [endpoint, path, role] of endpoints) {
    if (role && !tokens[role]) {
      console.log(JSON.stringify({ endpoint, skipped: `Missing staging ${role} token` }));
      continue;
    }
    const url = new URL(path, origin).href;
    const fresh = [];
    for (let i = 0; i < freshSamples; i += 1) fresh.push(...await curl(url, tokens[role], 1));
    const [, ...warm] = await curl(url, tokens[role], warmSamples + 1);
    const freshConnection = summarize(fresh, freshSamples);
    const warmedClient = summarize(warm, warmSamples);
    if (freshConnection.successful !== freshSamples || warmedClient.successful !== warmSamples) process.exitCode = 1;
    console.log(JSON.stringify({ endpoint, path, freshConnection, warmedClient }));
  }
}

async function measureHomepage() {
  const requireClient = createRequire(new URL("../client/package.json", import.meta.url));
  const { chromium } = requireClient("playwright-core");
  const browser = await chromium.launch({
    executablePath: GREENLEAF_CHROME_PATH || undefined,
    env: childEnvironment,
    headless: true,
  });
  const results = { freshContext: [], repeatNavigation: [] };
  try {
    for (let i = 0; i < browserSamples; i += 1) {
      const context = await browser.newContext({ viewport: { width: 1365, height: 900 } });
      try {
        await context.addInitScript(() => {
          new PerformanceObserver((list) => {
            window.stagingLcp = list.getEntries().at(-1)?.startTime;
          }).observe({ type: "largest-contentful-paint", buffered: true });
        });
        const page = await context.newPage();
        for (const mode of Object.keys(results)) {
          const response = await page.goto(origin.href, { waitUntil: "load", timeout: 30000 });
          if (response?.status() !== 200 || new URL(page.url()).origin !== origin.origin) {
            throw new Error("Homepage returned an unexpected status or origin.");
          }
          // A lazy route may paint its loading placeholder before the homepage.
          await page.waitForFunction(() => {
            const hero = document.querySelector(".gl-hero-photo");
            return hero?.complete && hero.naturalWidth > 0;
          }, undefined, { timeout: 15000 });
          await page.evaluate(() => new Promise((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(resolve));
          }));
          await page.waitForTimeout(500);
          results[mode].push(await page.evaluate(() => ({
            ttfb: performance.getEntriesByType("navigation")[0]?.responseStart,
            lcp: window.stagingLcp,
          })));
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  for (const [mode, rows] of Object.entries(results)) {
    const lcp = rows.map(({ lcp }) => lcp).filter(Number.isFinite);
    if (lcp.length !== browserSamples) process.exitCode = 1;
    console.log(JSON.stringify({
      endpoint: "Homepage", mode, samples: rows.length, lcpSamples: lcp.length,
      ttfbMs: stats(rows.map((row) => row.ttfb)), lcpMs: stats(lcp),
    }));
  }
}

await measureApi();
await measureHomepage();
