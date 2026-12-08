import { broadcastCatalogChange } from "../utils/catalogEvents.js";

export const CATALOG_CACHE_TTL = 300_000;

let catalogGeneration = 0;
let categoryCacheGeneration = 0;

let cachedProductCategoryData = null;
let cachedProductCategoryTime = 0;
let inFlightProductCategories = null;
let cachedActiveOffersEntry = null;
let inFlightActiveOffers = null;

const publicProductsCache = new Map();
const inFlightProductsCache = new Map();
const publicProductDetailsCache = new Map();
const inFlightProductDetailsCache = new Map();

let publicCategoriesCache = null;
let publicCategoriesCacheTime = 0;
let inFlightPublicCategories = null;

export function getCatalogGeneration() {
  return catalogGeneration;
}

export function getCategoryCacheGeneration() {
  return categoryCacheGeneration;
}

export function getCachedProductCategoryData(now = Date.now()) {
  if (cachedProductCategoryData && now - cachedProductCategoryTime < CATALOG_CACHE_TTL) {
    return cachedProductCategoryData;
  }
  return null;
}

export function setCachedProductCategoryData(result, generation) {
  if (generation === catalogGeneration) {
    cachedProductCategoryData = result;
    cachedProductCategoryTime = Date.now();
  }
}

export function getInFlightProductCategories() {
  return inFlightProductCategories;
}

export function setInFlightProductCategories(promise) {
  inFlightProductCategories = promise;
}

export function getPublicProductsCacheEntry(cacheKey, now = Date.now()) {
  const cached = publicProductsCache.get(cacheKey);
  if (cached && now - cached.time < CATALOG_CACHE_TTL) {
    return cached.data;
  }
  return null;
}

export function setPublicProductsCacheEntry(cacheKey, data, generation) {
  if (generation !== catalogGeneration) return;
  publicProductsCache.set(cacheKey, { time: Date.now(), data });
  if (publicProductsCache.size > 100) {
    const oldest = publicProductsCache.keys().next().value;
    publicProductsCache.delete(oldest);
  }
}

export function getInFlightProductsPromise(key) {
  return inFlightProductsCache.get(key);
}

export function setInFlightProductsPromise(key, promise) {
  inFlightProductsCache.set(key, promise);
}

export function deleteInFlightProductsPromise(key, promise) {
  if (inFlightProductsCache.get(key) === promise) {
    inFlightProductsCache.delete(key);
  }
}

export function getPublicProductDetailsCacheEntry(id, now = Date.now()) {
  const cached = publicProductDetailsCache.get(id);
  if (cached && now - cached.time < CATALOG_CACHE_TTL) {
    return cached.data;
  }
  return null;
}

export function setPublicProductDetailsCacheEntry(id, data, generation) {
  if (generation !== catalogGeneration) return;
  publicProductDetailsCache.set(id, { time: Date.now(), data });
  if (publicProductDetailsCache.size > 200) {
    const oldest = publicProductDetailsCache.keys().next().value;
    publicProductDetailsCache.delete(oldest);
  }
}

export function getInFlightProductDetailsPromise(key) {
  return inFlightProductDetailsCache.get(key);
}

export function setInFlightProductDetailsPromise(key, promise) {
  inFlightProductDetailsCache.set(key, promise);
}

export function deleteInFlightProductDetailsPromise(key, promise) {
  if (inFlightProductDetailsCache.get(key) === promise) {
    inFlightProductDetailsCache.delete(key);
  }
}

export function getPublicCategoriesCacheEntry(now = Date.now()) {
  if (publicCategoriesCache && now - publicCategoriesCacheTime < CATALOG_CACHE_TTL) {
    return publicCategoriesCache;
  }
  return null;
}

export function setPublicCategoriesCacheEntry(payload, generation) {
  if (generation === categoryCacheGeneration) {
    publicCategoriesCache = payload;
    publicCategoriesCacheTime = Date.now();
  }
}

export function getInFlightPublicCategories() {
  return inFlightPublicCategories;
}

export function setInFlightPublicCategories(promise) {
  inFlightPublicCategories = promise;
}

export function getCachedActiveOffersEntry(dbName = "default", now = Date.now()) {
  if (
    cachedActiveOffersEntry &&
    cachedActiveOffersEntry.generation === catalogGeneration &&
    cachedActiveOffersEntry.dbName === dbName &&
    now < cachedActiveOffersEntry.validUntil
  ) {
    return cachedActiveOffersEntry.offers;
  }
  return null;
}

export function setCachedActiveOffersEntry({ offers, dbName = "default", generation, validUntil }) {
  if (generation === catalogGeneration) {
    cachedActiveOffersEntry = {
      offers,
      dbName,
      generation,
      validUntil: Math.min(Date.now() + CATALOG_CACHE_TTL, validUntil ?? Date.now() + CATALOG_CACHE_TTL),
    };
  }
}

export function getInFlightActiveOffers(key) {
  return inFlightActiveOffers?.key === key ? inFlightActiveOffers.promise : null;
}

export function setInFlightActiveOffers(key, promise) {
  inFlightActiveOffers = promise ? { key, promise } : null;
}

export function invalidateCatalogCache() {
  catalogGeneration += 1;
  cachedProductCategoryData = null;
  cachedProductCategoryTime = 0;
  inFlightProductCategories = null;
  cachedActiveOffersEntry = null;
  inFlightActiveOffers = null;
  publicProductsCache.clear();
  inFlightProductsCache.clear();
  publicProductDetailsCache.clear();
  inFlightProductDetailsCache.clear();
  broadcastCatalogChange();
}

export function invalidateCategoryCache() {
  categoryCacheGeneration += 1;
  publicCategoriesCache = null;
  publicCategoriesCacheTime = 0;
  inFlightPublicCategories = null;
  invalidateCatalogCache();
}
