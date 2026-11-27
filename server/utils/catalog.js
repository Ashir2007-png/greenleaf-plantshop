import mongoose from "mongoose";

export const MAX_QUANTITY_PER_ITEM = 10;
export const FREE_SHIPPING_THRESHOLD = 999;
export const STANDARD_SHIPPING_FEE = 99;
export const TAX_RATE = 0.05;

export function calculateOrderBreakdown(subtotal) {
  const subPaise = Math.max(0, Math.round((Number(subtotal) || 0) * 100));
  const shippingPaise =
    subPaise === 0 || subPaise >= FREE_SHIPPING_THRESHOLD * 100
      ? 0
      : STANDARD_SHIPPING_FEE * 100;
  const taxPaise = Math.round(subPaise * TAX_RATE);
  const totalPaise = subPaise + shippingPaise + taxPaise;
  return {
    subtotal: subPaise / 100,
    shipping: shippingPaise / 100,
    tax: taxPaise / 100,
    taxRate: TAX_RATE,
    total: totalPaise / 100,
    totalPaise,
  };
}

export const activeProducts = {
  isDeleted: { $ne: true },
  isPublished: true,
  isBlocked: { $ne: true },
};

export const visibleProducts = {
  ...activeProducts,
  stock: { $gt: 0 },
};

export function isObjectId(value) {
  return typeof value === "string" && mongoose.isObjectIdOrHexString(value);
}

export function isProductActive(product) {
  return Boolean(
    product?.category &&
    !product.category.isDeleted &&
    !product.isDeleted &&
    !product.isBlocked &&
    product.isPublished
  );
}

export function isProductVisible(product) {
  return isProductActive(product) && product.stock > 0;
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
