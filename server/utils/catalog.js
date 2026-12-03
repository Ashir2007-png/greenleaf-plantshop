import mongoose from "mongoose";

export const MAX_QUANTITY_PER_ITEM = 10;
export const FREE_SHIPPING_THRESHOLD = 999;
export const STANDARD_SHIPPING_FEE = 99;
export const TAX_RATE = 0.05;

export function calculateOrderBreakdown(subtotal, discount = 0) {
  const subPaise = Math.max(0, Math.round((Number(subtotal) || 0) * 100));
  const discountPaise = Math.min(
    subPaise,
    Math.max(0, Math.round((Number(discount) || 0) * 100))
  );
  const discountedSubPaise = subPaise - discountPaise;
  const shippingPaise =
    discountedSubPaise === 0 || discountedSubPaise >= FREE_SHIPPING_THRESHOLD * 100
      ? 0
      : STANDARD_SHIPPING_FEE * 100;
  const taxPaise = Math.round(discountedSubPaise * TAX_RATE);
  const totalPaise = discountedSubPaise + shippingPaise + taxPaise;
  return {
    subtotal: subPaise / 100,
    discount: discountPaise / 100,
    discountedSubtotal: discountedSubPaise / 100,
    shipping: shippingPaise / 100,
    tax: taxPaise / 100,
    taxRate: TAX_RATE,
    total: totalPaise / 100,
    totalPaise,
  };
}

export const activeProducts = {
  isDeleted: false,
  isPublished: true,
  isBlocked: false,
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

export function applyOfferToProduct(product, offer = null) {
  if (!product) return { effectivePrice: 0, activeOffer: null };
  const basePrice = Math.max(0, numericValue(product.price) || 0);
  const baseEffective = Math.max(0, numericValue(effectivePrice(product)) || 0);
  if (!offer || typeof offer.discountPercentage !== "number" || offer.discountPercentage <= 0 || basePrice <= 0) {
    return {
      effectivePrice: baseEffective,
      activeOffer: null,
    };
  }
  const discountPct = Math.max(0, Math.min(100, numericValue(offer.discountPercentage) || 0));
  const offerPrice = Math.max(0, Math.round((basePrice * (100 - discountPct)) / 100));
  const finalEffective = Math.max(0, Math.min(baseEffective, offerPrice));
  const isOfferApplied = offerPrice <= baseEffective;
  const activeOffer = isOfferApplied
    ? {
        _id: offer._id,
        title: offer.title,
        discountPercentage: offer.discountPercentage,
        offerType: offer.offerType,
      }
    : null;
  return {
    effectivePrice: finalEffective,
    activeOffer,
  };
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

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function parseIstStartDate(value) {
  if (value instanceof Date) return new Date(value.getTime());
  if (typeof value === "string" && DATE_ONLY_PATTERN.test(value.trim())) {
    return new Date(`${value.trim()}T00:00:00.000+05:30`);
  }
  return new Date(value);
}

export function parseIstEndDate(value) {
  if (value instanceof Date) return new Date(value.getTime());
  if (typeof value === "string" && DATE_ONLY_PATTERN.test(value.trim())) {
    return new Date(`${value.trim()}T23:59:59.999+05:30`);
  }
  return new Date(value);
}
