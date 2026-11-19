import mongoose from "mongoose";

export const MAX_QUANTITY_PER_ITEM = 10;
export const FREE_SHIPPING_THRESHOLD = 999;
export const STANDARD_SHIPPING_FEE = 99;

export const visibleProducts = {
  isDeleted: { $ne: true },
  isPublished: true,
  isBlocked: { $ne: true },
  stock: { $gt: 0 },
};

export function isObjectId(value) {
  return typeof value === "string" && mongoose.isObjectIdOrHexString(value);
}

export function isProductVisible(product) {
  return Boolean(
    product?.category &&
    !product.category.isDeleted &&
    !product.isDeleted &&
    !product.isBlocked &&
    product.isPublished &&
    product.stock > 0
  );
}

export function effectivePrice(product) {
  return product.discountPrice > 0 && product.discountPrice < product.price
    ? product.discountPrice
    : product.price;
}

export function queryText(value) {
  return typeof value === "string" ? value.trim() : "";
}

export function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function catalogSearch(value) {
  return new RegExp(escapeRegex(queryText(value).slice(0, 120)), "i");
}

export function numericValue(value) {
  return typeof value === "number" || (typeof value === "string" && value.trim())
    ? Number(value)
    : NaN;
}
