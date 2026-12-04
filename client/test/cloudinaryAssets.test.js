import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CLOUDINARY_ASSETS,
  CLOUDINARY_CATEGORY_FALLBACKS,
  CLOUDINARY_PRODUCT_FALLBACKS,
  DEFAULT_CATEGORY_IMAGE,
  DEFAULT_PRODUCT_IMAGE,
} from "../src/config/cloudinaryAssets.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");

function isCloudinaryUrl(value) {
  return typeof value === "string" && /^https:\/\/res\.cloudinary\.com\//i.test(value);
}

async function collectFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(fullPath)));
    } else if (/\.(js|jsx|css|html)$/i.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

test("all static client assets and fallbacks point to Cloudinary", () => {
  for (const url of Object.values(CLOUDINARY_ASSETS)) {
    assert.equal(isCloudinaryUrl(url), true);
  }
  for (const url of CLOUDINARY_CATEGORY_FALLBACKS) {
    assert.equal(isCloudinaryUrl(url), true);
  }
  for (const url of CLOUDINARY_PRODUCT_FALLBACKS) {
    assert.equal(isCloudinaryUrl(url), true);
  }
  assert.equal(isCloudinaryUrl(DEFAULT_PRODUCT_IMAGE), true);
  assert.equal(isCloudinaryUrl(DEFAULT_CATEGORY_IMAGE), true);
});

test("client source and public html contain no local catalog, model, asset, or third-party avatar image paths", async () => {
  const srcFiles = await collectFiles(path.join(clientRoot, "src"));
  const files = [
    ...srcFiles,
    path.join(clientRoot, "index.html"),
    path.join(clientRoot, "public", "shop_ui_models.html"),
    path.join(clientRoot, "vite.config.js"),
  ];

  for (const filePath of files) {
    const text = await fs.readFile(filePath, "utf8");
    assert.equal(/\/catalog\/(products|categories)\//.test(text), false, filePath);
    assert.equal(/\/models\/greenleaf_model_/.test(text), false, filePath);
    assert.equal(/(?:\.\.\/|\.\/)assets\/.+\.(?:jpg|jpeg|png|webp|svg)/i.test(text), false, filePath);
    assert.equal(/api\.dicebear\.com/i.test(text), false, filePath);
    assert.equal(/['"]\/uploads['"]/.test(text), false, filePath);
  }
});
