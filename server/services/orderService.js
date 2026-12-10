import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import Order, { fulfillmentStatuses, legacyOrderItemId, nextFulfillmentStatus } from "../models/Order.js";
import Product from "../models/Product.js";
import Cart from "../models/Cart.js";
import Address from "../models/Address.js";
import Coupon from "../models/Coupon.js";
import User from "../models/User.js";
import { CartError, readCheckoutCart } from "./cartService.js";
import { invalidateCatalogCache } from "./catalogCache.js";
import {
  applyOfferToProduct,
  calculateOrderBreakdown,
  FREE_SHIPPING_THRESHOLD,
  isObjectId,
  isProductVisible,
  MAX_QUANTITY_PER_ITEM,
  numericValue,
  catalogSearch,
  queryText,
  STANDARD_SHIPPING_FEE,
  TAX_RATE,
} from "../utils/catalog.js";
import { getBestActiveOfferForProduct } from "./offerService.js";
import {
  OrderError,
  razorpay,
  razorpayAvailable,
  razorpayWebhookAvailable,
  validSignature,
  verifyRazorpayPaymentSignature,
} from "../utils/razorpay.js";
import { creditWallet, debitWallet, getOrCreateWallet } from "./walletService.js";
import {
  activeItemQuantity,
  returnedQuantities,
  returnRefundAmount,
  validateReturnItems,
} from "../utils/returnItems.js";
import { buildInvoicePdfBuffer } from "../utils/invoicePdf.js";
import { broadcastOrderChange, emitAdminOrderEvent } from "../utils/orderEvents.js";
import { notifyCustomerOrderEvent } from "../utils/orderNotifications.js";
import { allocateOrderAmount, weightOrderItems } from "../utils/orderItemAmounts.js";

class StockConflictError extends Error {
  constructor(productName) {
    super(`${productName} ran out of stock before payment completed`);
    this.productName = productName;
  }
}

class CouponConflictError extends Error {
  constructor(code) {
    super(`Coupon ${code} is no longer available or has reached its usage limit`);
    this.couponCode = code;
  }
}

function generateOrderNumber() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const suffix = randomBytes(6).toString("hex").toUpperCase();
  return `GL-${y}${m}${d}-${suffix}`;
}

function toPaise(value) {
  return Math.max(0, Math.round((Number(value) || 0) * 100));
}

function fromPaise(paise) {
  return Math.round(Number(paise) || 0) / 100;
}

export function getRemainingGatewayRefundablePaise(order) {
  const origTotalP = toPaise(order?.originalTotal ?? order?.total ?? 0);
  const walletRefundedP = toPaise(order?.walletRefundedTotal || 0);
  const gatewayRefundedP = toPaise(order?.payment?.refundedAmount || 0);
  if (order?.status === "Cancelled" && (order?.payment?.capturedAmount ?? 0) > 0) {
    const capturedP = toPaise(order.payment.capturedAmount);
    return Math.max(0, capturedP - walletRefundedP - gatewayRefundedP);
  }
  const remainingFromTotalP = toPaise(order?.total ?? 0);
  const remainingCeilingP = Math.max(0, origTotalP - walletRefundedP - gatewayRefundedP);
  if (order?.walletRefundedTotal > 0 || order?.originalTotal != null) {
    if (order?.status === "Cancelled" && order?.total === 0) {
      return 0;
    }
    return Math.min(remainingFromTotalP || remainingCeilingP, remainingCeilingP);
  }
  return toPaise(order?.total ?? 0);
}

export function sanitizeOrderForResponse(orderDoc) {
  if (!orderDoc) return null;
  const obj = typeof orderDoc.toObject === "function" ? orderDoc.toObject() : { ...orderDoc };
  delete obj.stockHeld;
  delete obj.checkoutKey;
  delete obj.historicalCostEvidence;
  if (obj.payment) {
    obj.payment = { ...obj.payment };
    delete obj.payment.gatewaySignature;
    delete obj.payment.initializingUntil;
  }
  if (Array.isArray(obj.items)) {
    obj.items = obj.items.map((item, index) => {
      if (!item || typeof item !== "object") return item;
      const cleanItem = { ...item };
      if (!cleanItem._id && obj._id) cleanItem._id = legacyOrderItemId(obj._id, index);
      delete cleanItem.unitCost;
      const qty = Number(cleanItem.quantity || 0);
      const cancelledQty = Number(cleanItem.cancelledQuantity || 0);
      cleanItem.activeQuantity = Math.max(0, qty - cancelledQty);
      cleanItem.status = cleanItem.status || (cleanItem.activeQuantity === 0 ? "cancelled" : "active");
      return cleanItem;
    });
  }
  return obj;
}

export async function processRazorpayRefund(orderId, actorId, actorRole = "system") {
  const order = await Order.findById(orderId);
  if (
    order?.returnRequest?.status === "approved" &&
    order.returnRequest.items?.length &&
    order.returnRequest.refundStatus &&
    order.returnRequest.refundDestination !== "wallet" &&
    order.returnRequest.refundDestination !== "none" &&
    order.payment?.method === "razorpay"
  ) {
    return processReturnRazorpayRefund(orderId, actorId, actorRole);
  }
  if (!order || order.payment?.method !== "razorpay" || order.payment?.status !== "paid") {
    return order;
  }

  const refundAmountPaise = getRemainingGatewayRefundablePaise(order);
  if (refundAmountPaise <= 0) {
    order.payment.refundStatus = "processed";
    order.payment.status = "refunded";
    await order.save();
    return order;
  }
  if (order.payment.refundStatus === "processed" && order.payment.gatewayRefundId) {
    return order;
  }
  if (!order.payment.gatewayPaymentId || !razorpayAvailable()) {
    order.payment.refundStatus = "manual";
    order.history.push({
      event: "refund_manual_required",
      details: "Razorpay credentials or payment ID unavailable; manual refund required",
      actor: actorId,
      actorRole,
    });
    await order.save();
    return order;
  }

  const shouldIssueNewRefund = !order.payment.gatewayRefundId || order.payment.refundStatus === "failed";
  try {
    const attempt = order.payment.refundAttempt || 0;
    const idempotencyKey = order.payment.gatewayRefundId
      ? `refund-${order._id}-${order.payment.gatewayRefundId}-retry-${attempt}`
      : `refund-${order._id}-attempt-${attempt}`;
    const refund = !shouldIssueNewRefund
      ? await razorpay(`refunds/${order.payment.gatewayRefundId}`)
      : await razorpay(`payments/${order.payment.gatewayPaymentId}/refund`, {
          body: {
            amount: refundAmountPaise,
            notes: { orderNumber: order.number },
          },
          idempotencyKey,
        });
    if (
      refund.payment_id !== order.payment.gatewayPaymentId ||
      refund.amount !== refundAmountPaise
    ) {
      throw new OrderError(502, "Razorpay returned refund details for a different payment or amount");
    }
    return await reconcileRazorpayRefund(refund, actorId, actorRole);
  } catch (err) {
    if (shouldIssueNewRefund) {
      await Order.updateOne(
        { _id: orderId, "payment.refundStatus": { $in: ["pending", "processing", "failed", "manual"] } },
        {
          $set: { "payment.refundStatus": "failed" },
          $push: {
            history: {
              event: "refund_retry_required",
              details: `Refund confirmation pending (${err.message})`,
              actor: actorId,
              actorRole,
            },
          },
          $inc: { __v: 1 },
        }
      );
    } else {
      await Order.updateOne(
        { _id: orderId, "payment.refundStatus": { $in: ["pending", "processing", "manual"] } },
        {
          $push: {
            history: {
              event: "refund_status_check_failed",
              details: `Temporary error checking refund ${order.payment.gatewayRefundId} (${err.message})`,
              actor: actorId,
              actorRole,
            },
          },
          $inc: { __v: 1 },
        }
      );
    }
    return Order.findById(orderId);
  }
}

export async function reconcileRazorpayRefund(refund, actorId, actorRole = "system") {
  const status = { pending: "processing", processed: "processed", failed: "failed" }[refund?.status];
  if (!status || !/^rfnd_[a-z0-9]+$/i.test(refund.id) || !/^pay_[a-z0-9]+$/i.test(refund.payment_id)) {
    throw new OrderError(502, "Unexpected refund information from Razorpay");
  }
  const order = await Order.findOne({
    "payment.method": "razorpay",
    "payment.gatewayPaymentId": refund.payment_id,
  });
  if (!order) {
    const additionalOrder = await Order.findOne({ "refundLedger.gatewayPaymentId": refund.payment_id });
    const capture = additionalOrder?.refundLedger.find((entry) => entry.gatewayPaymentId === refund.payment_id);
    if (!capture) return null;
    if (
      capture.gatewayRefundId !== refund.id &&
      String(refund.notes?.additionalCaptureAttempt ?? "") !== String(capture.gatewayRefundAttempt)
    ) return additionalOrder;
    return reconcileAdditionalCaptureRefund(additionalOrder, capture, refund, actorId, actorRole);
  }

  const returnId = refund.notes?.returnRequestId;
  const matchingReturn = order.returnHistory?.find(
    (entry) =>
      entry.status === "approved" &&
      ((entry.gatewayRefundId && entry.gatewayRefundId === refund.id) ||
        (returnId &&
          String(entry.requestId) === String(returnId) &&
          Number(refund.notes?.returnAttempt || 0) === (entry.refundAttempt || 0)))
  );
  if (matchingReturn) {
    return reconcileReturnRazorpayRefund(order, matchingReturn, refund, actorId, actorRole);
  }
  if (returnId || order.returnHistory?.some((entry) => entry.status === "approved" && entry.items?.length)) {
    return order;
  }

  const expectedRefundPaise = getRemainingGatewayRefundablePaise(order);
  if (
    refund.amount !== expectedRefundPaise ||
    !["Cancelled", "Returned"].includes(order.status) ||
    !order.payment.refundStatus ||
    (order.payment.gatewayRefundId &&
      order.payment.gatewayRefundId !== refund.id &&
      order.payment.refundStatus !== "failed")
  ) {
    return order;
  }

  const allowed = ["pending", "processing", "failed", "manual"];
  const incFields = {
    __v: 1,
    ...(status === "failed" && order.payment.refundStatus !== "failed"
      ? { "payment.refundAttempt": 1 }
      : {}),
  };

  const refundRupees = fromPaise(refund.amount);
  const newRefundedTotal = fromPaise(toPaise(order.walletRefundedTotal || 0) + refund.amount);

  const updated = await Order.findOneAndUpdate(
    {
      _id: order._id,
      "payment.refundStatus": { $in: allowed },
      $or: [
        { "payment.refundStatus": { $ne: status } },
        { "payment.gatewayRefundId": { $ne: refund.id } },
      ],
    },
    {
      $set: {
        "payment.gatewayRefundId": refund.id,
        "payment.refundStatus": status,
        ...(status === "processed"
          ? {
              "payment.status": "refunded",
              "payment.refundedAmount": refundRupees,
              refundedAmount: newRefundedTotal,
            }
          : {}),
      },
      $inc: incFields,
      $push: {
        history: {
          event: `refund_${status}`,
          details: `Razorpay refund ${refund.id} (${status})`,
          actor: actorId,
          actorRole,
        },
      },
    },
    { returnDocument: "after" }
  );
  return updated ?? Order.findById(order._id);
}

async function reconcileReturnRazorpayRefund(order, entry, refund, actorId, actorRole) {
  const status = { pending: "processing", processed: "processed", failed: "failed" }[refund?.status];
  if (
    !status ||
    refund.payment_id !== order.payment.gatewayPaymentId ||
    refund.amount !== Math.round(entry.refundAmount * 100)
  ) {
    return order;
  }
  if (entry.gatewayRefundId && entry.gatewayRefundId !== refund.id) return order;
  const allowed =
    status === "processed"
      ? ["pending", "processing", "failed", "manual"]
      : ["pending", "processing", "manual"];
  const newGatewayPaise = toPaise(order.payment?.refundedAmount || 0) + refund.amount;
  const newTotalRefundedPaise = Math.max(
    toPaise(order.refundedAmount || 0) + refund.amount,
    toPaise(order.walletRefundedTotal || 0) + newGatewayPaise
  );
  const update = {
    $set: {
      "returnRequest.gatewayRefundId": refund.id,
      "returnRequest.refundStatus": status,
      "returnHistory.$[request].gatewayRefundId": refund.id,
      "returnHistory.$[request].refundStatus": status,
      "payment.refundStatus": status,
      ...(status === "processed"
        ? {
            "payment.refundedAmount": fromPaise(newGatewayPaise),
            refundedAmount: fromPaise(newTotalRefundedPaise),
            ...(order.status === "Returned" ? { "payment.status": "refunded" } : {}),
          }
        : {}),
    },
    $inc: { __v: 1 },
    $push: {
      history: {
        event: `refund_${status}`,
        details: `Razorpay refund ${refund.id} (${status})`,
        actor: actorId,
        actorRole,
      },
    },
  };
  const updated = await Order.findOneAndUpdate(
    {
      _id: order._id,
      "returnRequest.requestId": entry.requestId,
      "returnRequest.refundStatus": { $in: allowed },
      $or: [
        { "returnRequest.gatewayRefundId": { $exists: false } },
        { "returnRequest.gatewayRefundId": refund.id },
      ],
    },
    update,
    { arrayFilters: [{ "request.requestId": entry.requestId }], returnDocument: "after" }
  );
  return updated || Order.findById(order._id);
}

export async function processReturnRazorpayRefund(orderId, actorId, actorRole = "system") {
  let order = await Order.findById(orderId);
  let request = order?.returnRequest;
  if (
    !request ||
    request.status !== "approved" ||
    order.payment.method !== "razorpay" ||
    request.refundStatus === "processed"
  ) {
    return order;
  }
  let entry = order.returnHistory.find((item) => String(item.requestId) === String(request.requestId));
  if (!entry) return order;

  if (!order.payment.gatewayPaymentId || !razorpayAvailable()) {
    await Order.updateOne(
      {
        _id: order._id,
        "returnRequest.requestId": request.requestId,
        "returnRequest.refundStatus": { $in: ["pending", "manual"] },
      },
      {
        $set: {
          "returnRequest.refundStatus": "manual",
          "returnHistory.$[request].refundStatus": "manual",
          "payment.refundStatus": "manual",
        },
        $inc: { __v: 1 },
      },
      { arrayFilters: [{ "request.requestId": request.requestId }] }
    );
    return Order.findById(orderId);
  }
  if (request.refundStatus === "failed" && request.gatewayRefundId) {
    const claimed = await Order.findOneAndUpdate(
      {
        _id: order._id,
        "returnRequest.requestId": request.requestId,
        "returnRequest.refundStatus": "failed",
        "returnRequest.gatewayRefundId": request.gatewayRefundId,
      },
      {
        $set: {
          "returnRequest.refundStatus": "pending",
          "returnHistory.$[request].refundStatus": "pending",
          "payment.refundStatus": "pending",
        },
        $unset: {
          "returnRequest.gatewayRefundId": "",
          "returnHistory.$[request].gatewayRefundId": "",
        },
        $inc: {
          "returnRequest.refundAttempt": 1,
          "returnHistory.$[request].refundAttempt": 1,
          __v: 1,
        },
      },
      { arrayFilters: [{ "request.requestId": request.requestId }], returnDocument: "after" }
    );
    if (!claimed) return Order.findById(orderId);
    order = claimed;
    request = order.returnRequest;
    entry = order.returnHistory.find((item) => String(item.requestId) === String(request.requestId));
  }
  try {
    const refund = request.gatewayRefundId
      ? await razorpay(`refunds/${request.gatewayRefundId}`)
      : await razorpay(`payments/${order.payment.gatewayPaymentId}/refund`, {
          body: {
            amount: Math.round(request.refundAmount * 100),
            notes: {
              orderNumber: order.number,
              returnRequestId: String(request.requestId),
              returnAttempt: String(request.refundAttempt || 0),
            },
          },
          idempotencyKey: `return-${request.requestId}-${request.refundAttempt || 0}`,
        });
    if (!/^rfnd_[a-z0-9]+$/i.test(refund.id)) throw new Error("Invalid refund response");
    return reconcileReturnRazorpayRefund(order, entry, refund, actorId, actorRole);
  } catch {
    return Order.findById(orderId);
  }
}

export async function readBuyNowTotals(productId, qty = 1, session = null) {
  const amount = Math.max(1, Math.min(MAX_QUANTITY_PER_ITEM, numericValue(qty) || 1));
  let query = Product.findById(productId);
  if (session) query = query.session(session);
  const product = await query.populate("category", "name isDeleted");
  if (!product || !isProductVisible(product)) {
    throw new OrderError(400, "This product is currently unavailable");
  }
  const offer = await getBestActiveOfferForProduct(
    product._id,
    product.category?._id || product.category,
    session
  );
  const { effectivePrice: unitPrice, activeOffer } = applyOfferToProduct(product, offer);
  if (!Number.isFinite(unitPrice) || unitPrice < 0) {
    throw new OrderError(400, "Price is currently unavailable");
  }
  const hasStock = product.stock >= amount;
  const itemTotal = (Math.round(unitPrice * 100) * amount) / 100;
  const breakdown = calculateOrderBreakdown(itemTotal);
  const outOfStockIssues = hasStock
    ? []
    : [{ validationMessage: `Only ${product.stock} units available in stock` }];

  return {
    items: [
      {
        product: {
          _id: product._id,
          name: product.name,
          price: product.price,
          discountPrice: unitPrice < product.price ? unitPrice : product.discountPrice,
          effectivePrice: unitPrice,
          activeOffer,
          stock: product.stock,
          images: product.images,
          category: product.category
            ? { _id: product.category._id, name: product.category.name }
            : null,
        },
        quantity: amount,
        itemTotal,
        isAvailable: true,
        hasSufficientStock: hasStock,
        validationMessage: hasStock ? null : `Only ${product.stock} units available in stock`,
      },
    ],
    itemCount: amount,
    itemsCount: amount,
    subtotal: breakdown.subtotal,
    shipping: breakdown.shipping,
    shippingFee: breakdown.shipping,
    tax: breakdown.tax,
    taxRate: breakdown.taxRate,
    total: breakdown.total,
    freeShippingThreshold: FREE_SHIPPING_THRESHOLD,
    standardShippingFee: STANDARD_SHIPPING_FEE,
    maxQuantityPerItem: MAX_QUANTITY_PER_ITEM,
    canCheckout: hasStock && product.stock > 0,
    outOfStockIssues,
  };
}

export async function createOrderFromCart({
  user,
  addressId,
  paymentMethod,
  checkoutKey,
  expectedTotal,
  couponCode = "",
  buyNow = false,
  productId = null,
  quantity = 1,
  selectedProductIds,
}) {
  const isDirectBuy = Boolean(buyNow && productId && isObjectId(productId));
  const cleanAddressId =
    typeof addressId === "string" ? addressId : String(addressId?._id || addressId || "");
  if (!isObjectId(cleanAddressId)) {
    throw new OrderError(400, "Select a valid delivery address");
  }
  if (!["cod", "razorpay", "wallet"].includes(paymentMethod)) {
    throw new OrderError(400, "Select a valid payment method (COD, Razorpay, or Wallet)");
  }
  if (
    typeof checkoutKey !== "string" ||
    checkoutKey.trim().length < 8 ||
    checkoutKey.trim().length > 120
  ) {
    throw new OrderError(400, "Invalid checkout session key. Please refresh and try again.");
  }
  const cleanKey = checkoutKey.trim();
  if (expectedTotal !== undefined && (!Number.isSafeInteger(expectedTotal) || expectedTotal < 0)) {
    throw new OrderError(400, "Review the payable total before placing the order");
  }

  if (paymentMethod === "razorpay" && !razorpayAvailable()) {
    throw new OrderError(503, "Online payments (Razorpay) are not configured on the server");
  }

  const preExisting = await Order.findOne({ user: user._id, checkoutKey: cleanKey });
  if (preExisting) {
    if (
      preExisting.payment.method === "razorpay" &&
      preExisting.status === "Pending" &&
      !preExisting.payment.gatewayOrderId &&
      razorpayAvailable()
    ) {
      return await ensureGatewayOrderOnPendingOrder(preExisting, true);
    }
    return {
      order: sanitizeOrderForResponse(preExisting),
      idempotent: true,
      razorpay:
        preExisting.payment.method === "razorpay" && preExisting.status === "Pending"
          ? {
              keyId: process.env.RAZORPAY_KEY_ID,
              orderId: preExisting.payment.gatewayOrderId,
              amount: Math.round(preExisting.total * 100),
              currency: "INR",
            }
          : null,
    };
  }

  const session = await mongoose.startSession();
  let createdOrder = null;
  let wasIdempotent = false;
  let stockModified = false;

  try {
    await session.withTransaction(async () => {
      wasIdempotent = false;
      stockModified = false;
      const existingInTx = await Order.findOne({ user: user._id, checkoutKey: cleanKey }).session(
        session
      );
      if (existingInTx) {
        createdOrder = existingInTx;
        wasIdempotent = true;
        return;
      }

      const address = await Address.findOne({ _id: cleanAddressId, userId: user._id }).session(session);
      if (!address) {
        throw new OrderError(404, "Selected delivery address was not found");
      }

      let totals;
      if (isDirectBuy) {
        totals = await readBuyNowTotals(productId, quantity, session);
      } else {
        const cartResult = await readCheckoutCart(user._id, session, selectedProductIds);
        totals = cartResult.totals;
        if (!totals.items.length) {
          throw new OrderError(400, "Your cart is empty");
        }
      }
      if (!totals.canCheckout) {
        const firstIssue = totals.outOfStockIssues?.[0]?.validationMessage;
        throw new OrderError(409, firstIssue || "Resolve cart stock or availability issues before checkout");
      }

      let appliedCoupon = null;
      let couponDiscount = 0;
      if (typeof couponCode === "string" && couponCode.trim()) {
        const cleanCode = couponCode.trim().toUpperCase();
        const now = new Date();
        const foundCoupon = await Coupon.findOne({
          code: cleanCode,
          isActive: true,
          isDeleted: false,
        }).session(session);

        if (!foundCoupon) {
          throw new OrderError(400, "Coupon code is invalid or has been deactivated");
        }
        if (foundCoupon.startDate && foundCoupon.startDate > now) {
          throw new OrderError(400, "Coupon promotion has not started yet");
        }
        if (foundCoupon.expiryDate < now) {
          throw new OrderError(400, "Coupon code has expired");
        }
        if (foundCoupon.usageLimit && foundCoupon.usedCount >= foundCoupon.usageLimit) {
          throw new OrderError(400, "Coupon code has reached its usage limit");
        }
        const userUses = (foundCoupon.usedBy || []).filter(
          (u) => u.user.toString() === user._id.toString()
        ).length;
        if (userUses >= foundCoupon.userUsageLimit) {
          throw new OrderError(400, "You have already used this coupon maximum allowed times");
        }
        if (
          Math.round(totals.subtotal * 100) <
          Math.round((Number(foundCoupon.minOrderAmount) || 0) * 100)
        ) {
          throw new OrderError(
            400,
            `Minimum order amount of ₹${foundCoupon.minOrderAmount.toFixed(2)} required for coupon ${cleanCode}`
          );
        }

        if (foundCoupon.discountType === "percentage") {
          couponDiscount = Math.round((totals.subtotal * foundCoupon.discountValue) / 100);
          if (foundCoupon.maxDiscountAmount > 0 && couponDiscount > foundCoupon.maxDiscountAmount) {
            couponDiscount = foundCoupon.maxDiscountAmount;
          }
        } else {
          couponDiscount = Number(foundCoupon.discountValue) || 0;
        }
        couponDiscount = Math.round(Math.min(couponDiscount, totals.subtotal) * 100) / 100;
        appliedCoupon = foundCoupon;
      }

      const breakdown = calculateOrderBreakdown(totals.subtotal, couponDiscount);
      if (expectedTotal !== undefined && breakdown.totalPaise !== expectedTotal) {
        throw new OrderError(409, "The checkout total changed. Review the new total and try again.");
      }

      const productIds = totals.items.map((entry) => entry.product._id);
      const costDocs = await Product.find({ _id: { $in: productIds } })
        .select("+costPrice costPrice")
        .session(session)
        .lean();
      const costById = new Map(costDocs.map((doc) => [String(doc._id), doc.costPrice ?? null]));

      const orderItems = totals.items.map((entry) => ({
        product: entry.product._id,
        name: entry.product.name,
        image: entry.product.images?.[0] || "",
        quantity: entry.quantity,
        unitAmount: entry.product.effectivePrice,
        unitCost: costById.has(String(entry.product._id))
          ? costById.get(String(entry.product._id))
          : null,
        status: "active",
        cancelledQuantity: 0,
      }));

      const isZeroPayable = breakdown.totalPaise === 0;
      const isCod = paymentMethod === "cod";
      const isWallet = paymentMethod === "wallet";
      const isConfirmedImmediately = isCod || isWallet || isZeroPayable;

      if (isWallet && !isZeroPayable) {
        await debitWallet({
          userId: user._id,
          amount: breakdown.total,
          source: "order_payment",
          description: "GreenLeaf Botanical Order Payment",
          session,
        });
      }

      if (isConfirmedImmediately) {
        for (const item of orderItems) {
          const stockUpdate = await Product.updateOne(
            {
              _id: item.product,
              isDeleted: { $ne: true },
              isPublished: true,
              isBlocked: { $ne: true },
              stock: { $gte: item.quantity },
            },
            { $inc: { stock: -item.quantity, __v: 1 } },
            { session }
          );
          if (stockUpdate.modifiedCount !== 1) {
            throw new OrderError(409, `Insufficient stock for ${item.name}`);
          }
        }
        stockModified = true;
      }

      const history = isZeroPayable
        ? [
            {
              event: "order_created",
              details: "Order placed with ₹0 payable (covered by promotion)",
              actor: user._id,
              actorRole: "user",
            },
            {
              event: "stock_deducted",
              details: "Product inventory reduced upon zero-payable order confirmation",
              actor: user._id,
              actorRole: "system",
            },
          ]
        : isWallet
        ? [
            {
              event: "order_created",
              details: "Order placed using GreenLeaf Wallet",
              actor: user._id,
              actorRole: "user",
            },
            {
              event: "wallet_debited",
              details: `₹${breakdown.total.toFixed(2)} paid via GreenLeaf Wallet`,
              actor: user._id,
              actorRole: "system",
            },
            {
              event: "stock_deducted",
              details: "Product inventory reduced upon wallet payment confirmation",
              actor: user._id,
              actorRole: "system",
            },
          ]
        : isCod
        ? [
            {
              event: "order_created",
              details: "Cash on Delivery order placed and confirmed",
              actor: user._id,
              actorRole: "user",
            },
            {
              event: "stock_deducted",
              details: "Product inventory reduced upon COD confirmation",
              actor: user._id,
              actorRole: "system",
            },
          ]
        : [
            {
              event: "order_created",
              details: "Order created awaiting Razorpay payment confirmation",
              actor: user._id,
              actorRole: "user",
            },
          ];

      const [saved] = await Order.create(
        [
          {
            number: generateOrderNumber(),
            user: user._id,
            checkoutKey: cleanKey,
            customer: { name: user.name, email: user.email },
            address: {
              fullName: address.fullName,
              phone: address.phone,
              addressLine1: address.addressLine1,
              addressLine2: address.addressLine2 || "",
              city: address.city,
              state: address.state,
              postalCode: address.postalCode,
              country: address.country,
            },
            items: orderItems,
            subtotal: breakdown.subtotal,
            discount: breakdown.discount,
            coupon: appliedCoupon
              ? { couponId: appliedCoupon._id, code: appliedCoupon.code, discount: breakdown.discount }
              : { code: "", discount: 0 },
            shipping: breakdown.shipping,
            tax: breakdown.tax,
            total: breakdown.total,
            originalSubtotal: breakdown.subtotal,
            originalDiscount: breakdown.discount,
            originalShipping: breakdown.shipping,
            originalTax: breakdown.tax,
            originalTotal: breakdown.total,
            status: isConfirmedImmediately ? "Confirmed" : "Pending",
            stockHeld: isConfirmedImmediately,
            payment: {
              method: paymentMethod,
              status: isWallet || isZeroPayable ? "paid" : isCod ? "unpaid" : "pending",
              ...(isWallet || isZeroPayable ? { paidAt: new Date() } : {}),
            },
            history,
          },
        ],
        { session }
      );

      if (appliedCoupon && isConfirmedImmediately) {
        await Coupon.updateOne(
          { _id: appliedCoupon._id },
          {
            $inc: { usedCount: 1, __v: 1 },
            $push: { usedBy: { user: user._id, usedAt: new Date(), orderId: saved._id } },
          },
          { session }
        );
      }
      if (!isDirectBuy) {
        await Cart.updateOne(
          { user: user._id },
          {
            $pull: { items: { product: { $in: orderItems.map((item) => item.product) } } },
            $inc: { __v: 1 },
          },
          { session }
        );
      }

      createdOrder = saved;
    });
  } catch (err) {
    if (err.code !== 11000) throw err;
    createdOrder = await Order.findOne({ user: user._id, checkoutKey: cleanKey });
    if (!createdOrder) throw err;
    wasIdempotent = true;
    stockModified = false;
  } finally {
    await session.endSession();
  }

  if (stockModified) {
    invalidateCatalogCache();
  }

  if (createdOrder.payment.method === "razorpay" && createdOrder.status === "Pending") {
    return await ensureGatewayOrderOnPendingOrder(createdOrder, wasIdempotent);
  }

  return {
    order: sanitizeOrderForResponse(createdOrder),
    idempotent: wasIdempotent,
    razorpay: null,
  };
}

export async function ensureGatewayOrderOnPendingOrder(order, wasIdempotent = false) {
  const amountPaise = toPaise(order.total);
  if (order.total <= 0) {
    const session = await mongoose.startSession();
    let finalZeroOrder = order;
    let stockModified = false;
    let stockConflictName = null;
    let couponConflictCode = null;

    try {
      await session.withTransaction(async () => {
        stockModified = false;
        const latestOrder = await Order.findById(order._id).select("+stockHeld").session(session);
        if (!latestOrder) {
          throw new OrderError(404, "Order not found");
        }
        if (latestOrder.status === "Pending") {
          if (latestOrder.coupon?.code) {
            const couponDoc = await Coupon.findOne(
              latestOrder.coupon.couponId
                ? { _id: latestOrder.coupon.couponId, isDeleted: false }
                : { code: latestOrder.coupon.code.toUpperCase(), isDeleted: false }
            ).session(session);
            const recreatedAfterOrder =
              !latestOrder.coupon.couponId &&
              couponDoc?.createdAt &&
              latestOrder.createdAt &&
              couponDoc.createdAt > latestOrder.createdAt;
            const alreadyRecorded = couponDoc?.usedBy?.some(
              (u) => u.orderId && String(u.orderId) === String(latestOrder._id)
            );
            if (!alreadyRecorded) {
              const userUses = (couponDoc?.usedBy || []).filter(
                (u) => String(u.user) === String(latestOrder.user)
              ).length;
              if (
                !couponDoc ||
                recreatedAfterOrder ||
                !couponDoc.isActive ||
                (couponDoc.usageLimit && couponDoc.usedCount >= couponDoc.usageLimit) ||
                userUses >= couponDoc.userUsageLimit
              ) {
                throw new CouponConflictError(latestOrder.coupon.code);
              }
              const couponUpdate = await Coupon.updateOne(
                {
                  _id: couponDoc._id,
                  isActive: true,
                  isDeleted: false,
                  "usedBy.orderId": { $ne: latestOrder._id },
                  ...(couponDoc.usageLimit ? { usedCount: { $lt: couponDoc.usageLimit } } : {}),
                },
                {
                  $inc: { usedCount: 1, __v: 1 },
                  $push: { usedBy: { user: latestOrder.user, usedAt: new Date(), orderId: latestOrder._id } },
                },
                { session }
              );
              if (couponUpdate.modifiedCount !== 1) {
                throw new CouponConflictError(latestOrder.coupon.code);
              }
            }
          }

          if (!latestOrder.stockHeld) {
            for (const item of latestOrder.items) {
              const activeQty = activeItemQuantity(item);
              if (activeQty <= 0) continue;
              const prodDoc = await Product.findById(item.product)
                .populate("category", "isDeleted")
                .select("category")
                .session(session);
              if (!prodDoc?.category || prodDoc.category.isDeleted) {
                throw new StockConflictError(item.name);
              }
              const stockUpdate = await Product.updateOne(
                {
                  _id: item.product,
                  isDeleted: { $ne: true },
                  isPublished: true,
                  isBlocked: { $ne: true },
                  stock: { $gte: activeQty },
                },
                { $inc: { stock: -activeQty, __v: 1 } },
                { session }
              );
              if (stockUpdate.modifiedCount !== 1) {
                throw new StockConflictError(item.name);
              }
            }
            latestOrder.stockHeld = true;
            stockModified = true;
            latestOrder.history.push({
              event: "stock_deducted",
              details: "Product inventory reduced upon zero-payable order confirmation",
              actor: latestOrder.user,
              actorRole: "system",
            });
          }
          latestOrder.status = "Confirmed";
          latestOrder.payment.status = "paid";
          latestOrder.payment.paidAt = latestOrder.payment.paidAt || new Date();
          await latestOrder.save({ session });
        }
        finalZeroOrder = latestOrder;
      });
    } catch (err) {
      if (err instanceof StockConflictError) {
        stockConflictName = err.productName;
      } else if (err instanceof CouponConflictError) {
        couponConflictCode = err.couponCode;
      } else {
        throw err;
      }
    } finally {
      await session.endSession();
    }

    if (stockConflictName || couponConflictCode) {
      const conflictReason = stockConflictName
        ? `${stockConflictName} went out of stock`
        : `Coupon ${couponConflictCode} is no longer available`;
      const conflictOrder = await Order.findById(order._id).select("+stockHeld");
      if (conflictOrder && conflictOrder.status === "Pending") {
        conflictOrder.status = "Cancelled";
        conflictOrder.stockHeld = false;
        conflictOrder.cancelledAt = new Date();
        conflictOrder.cancellationReason = conflictReason;
        conflictOrder.payment.status = "void";
        conflictOrder.history.push({
          event: stockConflictName ? "stock_conflict_cancelled" : "coupon_conflict_cancelled",
          details: `${conflictReason} during ₹0 order confirmation`,
          actor: conflictOrder.user,
          actorRole: "system",
        });
        await conflictOrder.save();
        if (conflictOrder.coupon?.code) {
          await Coupon.updateOne(
            {
              ...(conflictOrder.coupon.couponId
                ? { _id: conflictOrder.coupon.couponId }
                : { code: conflictOrder.coupon.code.toUpperCase() }),
              "usedBy.orderId": conflictOrder._id,
            },
            {
              $inc: { usedCount: -1, __v: 1 },
              $pull: { usedBy: { orderId: conflictOrder._id } },
            }
          );
        }
      }
      throw new OrderError(
        409,
        stockConflictName
          ? `Insufficient stock for ${stockConflictName}`
          : `Coupon ${couponConflictCode} is no longer available`
      );
    }

    if (stockModified) {
      invalidateCatalogCache();
    }

    return {
      order: sanitizeOrderForResponse(finalZeroOrder),
      idempotent: wasIdempotent,
      razorpay: null,
    };
  }

  if (order.payment.gatewayOrderId) {
    return {
      order: sanitizeOrderForResponse(order),
      idempotent: wasIdempotent,
      razorpay: {
        keyId: process.env.RAZORPAY_KEY_ID,
        orderId: order.payment.gatewayOrderId,
        amount: expectedGatewayOrderAmount(order, order.payment.gatewayOrderId),
        currency: "INR",
      },
    };
  }

  const now = new Date();
  const lease = new Date(now.getTime() + 30000);
  const claim = await Order.updateOne(
    {
      _id: order._id,
      status: "Pending",
      total: order.total,
      "payment.gatewayOrderId": { $exists: false },
      $or: [
        { "payment.initializingUntil": { $exists: false } },
        { "payment.initializingUntil": { $lte: now } },
      ],
    },
    { $set: { "payment.initializingUntil": lease } }
  );
  if (claim.modifiedCount !== 1) {
    const latest = await Order.findById(order._id);
    if (latest?.status === "Pending" && (latest.payment.gatewayOrderId || latest.total !== order.total)) {
      return ensureGatewayOrderOnPendingOrder(latest, wasIdempotent);
    }
    return {
      order: sanitizeOrderForResponse(latest),
      idempotent: wasIdempotent,
      razorpay: null,
      processing: true,
    };
  }

  const leaseFilter = { _id: order._id, "payment.initializingUntil": lease };
  const claimFilter = { ...leaseFilter, status: "Pending", total: order.total };
  try {
    const rzpOrder = await razorpay("orders", {
      body: {
        amount: amountPaise,
        currency: "INR",
        receipt: order.number,
        notes: {
          orderId: String(order._id),
          orderNumber: order.number,
        },
      },
    });
    if (
      !/^order_[a-z0-9]+$/i.test(rzpOrder.id) ||
      rzpOrder.amount !== amountPaise ||
      rzpOrder.currency !== "INR"
    ) {
      throw new OrderError(502, "Unexpected payment order details from Razorpay");
    }
    const saved = await Order.findOneAndUpdate(
      claimFilter,
      {
        $set: {
          "payment.gatewayOrderId": rzpOrder.id,
          "payment.gatewayOrderAmountPaise": amountPaise,
          "payment.status": "pending",
        },
        $unset: { "payment.initializingUntil": 1 },
        $inc: { __v: 1 },
        $push: { history: { event: "payment_initiated", details: `Razorpay order ${rzpOrder.id} created` } },
      },
      { returnDocument: "after" }
    );
    if (!saved) {
      // Keep the provider order discoverable if cancellation changed the payable while it was created.
      await Order.updateOne(
        { _id: order._id, "payment.gatewayOrderId": { $ne: rzpOrder.id } },
        {
          $addToSet: {
            "payment.previousGatewayOrderIds": rzpOrder.id,
            "payment.previousGatewayOrders": { gatewayOrderId: rzpOrder.id, amountPaise },
          },
          $inc: { __v: 1 },
        }
      );
      await Order.updateOne(leaseFilter, { $unset: { "payment.initializingUntil": 1 } });
      return {
        order: sanitizeOrderForResponse(await Order.findById(order._id)),
        idempotent: wasIdempotent,
        razorpay: null,
        processing: true,
      };
    }

    return {
      order: sanitizeOrderForResponse(saved),
      idempotent: wasIdempotent,
      razorpay: {
        keyId: process.env.RAZORPAY_KEY_ID,
        orderId: rzpOrder.id,
        amount: amountPaise,
        currency: "INR",
      },
    };
  } catch (err) {
    const failed = await Order.findOneAndUpdate(
      claimFilter,
      {
        $set: { "payment.status": "failed", "payment.lastFailureReason": err.message },
        $unset: { "payment.initializingUntil": 1 },
        $inc: { __v: 1 },
        $push: { history: { event: "payment_initiation_failed", details: err.message } },
      },
      { returnDocument: "after" }
    );
    if (!failed) await Order.updateOne(leaseFilter, { $unset: { "payment.initializingUntil": 1 } });
    return {
      order: sanitizeOrderForResponse(failed ?? (await Order.findById(order._id))),
      idempotent: wasIdempotent,
      razorpay: null,
      paymentInitError: err.message,
    };
  }
}

function expectedGatewayOrderAmount(order, gatewayOrderId) {
  if (!gatewayOrderId) return null;
  if (order.payment.gatewayOrderId === gatewayOrderId) {
    return order.payment.gatewayOrderAmountPaise ?? toPaise(order.total);
  }
  const archived = order.payment.previousGatewayOrders?.find((entry) => entry.gatewayOrderId === gatewayOrderId);
  if (archived) return archived.amountPaise;
  if (order.payment.previousGatewayOrderIds?.includes(gatewayOrderId)) {
    return toPaise(order.originalTotal ?? order.total);
  }
  return null;
}

function recordPartialCaptureRefund(order, refundPaise, reconcileKey, walletTx) {
  const originalGoodsPaise = Math.max(
    0, toPaise(order.originalTotal ?? order.total) - toPaise(order.originalShipping ?? order.shipping)
  );
  const { lines, totalWeight } = weightOrderItems(order.items);
  const positions = new Map(order.items.map((item, index) => [String(item._id), index]));
  const cancelledUnits = order.items.map((item) => Number(item.cancelledQuantity || 0));
  const records = [];
  let unallocated = refundPaise;

  // A superseded payment amount includes only cancellations newer than that gateway order.
  for (const cancellation of [...order.refundLedger].reverse()) {
    if (unallocated <= 0) break;
    if (cancellation.kind !== "item_cancel") continue;
    const index = positions.get(String(cancellation.itemId));
    if (index === undefined) continue;
    const quantity = Math.min(cancelledUnits[index], cancellation.quantity);
    cancelledUnits[index] -= quantity;
    if (cancellation.destination !== "none") continue;

    const allocated = Math.min(unallocated, allocateOrderAmount(
      originalGoodsPaise, lines[index], cancelledUnits[index], quantity, totalWeight
    ));
    if (allocated <= 0) continue;
    const item = order.items[index];
    item.refundAmount = fromPaise(toPaise(item.refundAmount) + allocated);
    item.refundStatus = "credited";
    item.refundDestination = "wallet";
    if (walletTx?._id) item.refundTransactionId = walletTx._id;
    records.push({ itemId: item._id, quantity, amount: fromPaise(allocated) });
    unallocated -= allocated;
  }

  if (unallocated > 0) records.push({ amount: fromPaise(unallocated) });
  order.refundLedger.push(...records.map((record, index) => ({
    ...record,
    kind: "late_capture_reconciliation",
    destination: "wallet",
    idempotencyKey: index === 0 ? reconcileKey : `${reconcileKey}:${index}`,
    walletTransactionId: walletTx?._id || null,
    reason: "Reconciled excess payment captured after pre-payment item cancellation",
  })));
}

async function recordAdditionalCapture(order, paymentId, amountPaise, actorId, actorRole, session) {
  if (order.refundLedger.some((entry) => entry.gatewayPaymentId === paymentId)) return;
  const amount = fromPaise(amountPaise);
  order.refundLedger.push({
    kind: "duplicate_capture",
    amount,
    destination: "razorpay",
    idempotencyKey: `additional-capture-${paymentId}`,
    gatewayPaymentId: paymentId,
    gatewayRefundStatus: "pending",
    gatewayRefundAttempt: 0,
    reason: "Full refund for a distinct captured payment beyond the primary order payment",
  });
  order.history.push({
    event: "additional_capture_recorded",
    details: `Additional payment of ₹${amount.toFixed(2)} recorded for Razorpay refund`,
    actor: actorId || order.user,
    actorRole,
  });
  await order.save({ session });
}

async function reconcileAdditionalCaptureRefund(order, capture, refund, actorId, actorRole) {
  const status = { pending: "processing", processed: "processed", failed: "failed" }[refund?.status];
  if (
    !status || !/^rfnd_[a-z0-9]+$/i.test(refund.id) ||
    refund.payment_id !== capture.gatewayPaymentId || refund.amount !== toPaise(capture.amount)
  ) throw new OrderError(502, "Unexpected refund details for the additional Razorpay payment");

  const activeStatuses = ["pending", "processing"];
  if (status === "processed") activeStatuses.push("failed");
  const updated = await Order.findOneAndUpdate(
    {
      _id: order._id,
      refundLedger: { $elemMatch: {
        _id: capture._id,
        gatewayRefundAttempt: capture.gatewayRefundAttempt,
        gatewayRefundId: { $in: ["", refund.id] },
        gatewayRefundStatus: { $in: activeStatuses },
        $or: [{ gatewayRefundStatus: { $ne: status } }, { gatewayRefundId: { $ne: refund.id } }],
      } },
    },
    {
      $set: {
        "refundLedger.$.gatewayRefundId": refund.id,
        "refundLedger.$.gatewayRefundStatus": status,
      },
      $inc: { __v: 1 },
      $push: { history: {
        event: `additional_capture_refund_${status}`,
        details: `Additional payment refund ${refund.id} (${status})`,
        actor: actorId || order.user,
        actorRole,
      } },
    },
    { returnDocument: "after" }
  );
  if (updated) broadcastOrderChange(updated.user);
  return updated ?? Order.findById(order._id);
}

export async function processAdditionalCaptureRefund(orderId, paymentId, actorId, actorRole = "system") {
  let order = await Order.findById(orderId);
  let capture = order?.refundLedger.find((entry) => entry.gatewayPaymentId === paymentId);
  if (!capture) throw new OrderError(404, "Additional captured payment not found");
  if (capture.gatewayRefundStatus === "processed") return order;

  // Retry a provider-confirmed failure with a new attempt. A lost response keeps the existing attempt key.
  if (capture.gatewayRefundStatus === "failed") {
    const updated = await Order.findOneAndUpdate(
      { _id: order._id, refundLedger: { $elemMatch: { _id: capture._id, gatewayRefundStatus: "failed" } } },
      {
        $set: {
          "refundLedger.$.gatewayRefundId": "",
          "refundLedger.$.gatewayRefundStatus": "pending",
        },
        $inc: { "refundLedger.$.gatewayRefundAttempt": 1, __v: 1 },
      },
      { returnDocument: "after" }
    );
    order = updated ?? await Order.findById(orderId);
    capture = order.refundLedger.id(capture._id);
  }
  if (capture.gatewayRefundStatus === "processed") return order;
  const refund = capture.gatewayRefundId
    ? await razorpay(`refunds/${capture.gatewayRefundId}`)
    : await razorpay(`payments/${paymentId}/refund`, {
      idempotencyKey: `${capture.idempotencyKey}-attempt-${capture.gatewayRefundAttempt}`,
      body: {
        amount: toPaise(capture.amount),
        notes: {
          orderNumber: order.number,
          additionalCaptureAttempt: String(capture.gatewayRefundAttempt),
        },
      },
    });
  return reconcileAdditionalCaptureRefund(order, capture, refund, actorId, actorRole);
}

export async function confirmPaidOrder({
  orderId,
  gatewayOrderId,
  paymentId,
  signature = null,
  actorId = null,
  actorRole = "user",
  source = "verify",
  capturedAmountPaise = null,
}) {
  const session = await mongoose.startSession();
  let finalOrder = null;
  let alreadyProcessed = false;
  let stockChanged = false;
  let stockConflictName = null;
  let couponConflictCode = null;
  let refundLatePayment = false;
  let refundAdditionalPayment = false;

  try {
    await session.withTransaction(async () => {
      refundLatePayment = false;
      refundAdditionalPayment = false;
      stockChanged = false;
      alreadyProcessed = false;
      const order = await Order.findById(orderId).select("+stockHeld").session(session);
      if (!order) {
        throw new OrderError(404, "Order not found");
      }
      if (
        order.payment.method !== "razorpay" ||
        !Number.isSafeInteger(capturedAmountPaise) ||
        capturedAmountPaise <= 0 ||
        capturedAmountPaise !== expectedGatewayOrderAmount(order, gatewayOrderId)
      ) {
        throw new OrderError(409, "Captured payment no longer matches the order's gateway details");
      }

      if (
        (order.payment.gatewayPaymentId && order.payment.gatewayPaymentId !== paymentId) ||
        (order.payment.status === "paid" && !order.payment.gatewayPaymentId && order.total === 0)
      ) {
        await recordAdditionalCapture(order, paymentId, capturedAmountPaise, actorId, actorRole, session);
        finalOrder = order;
        alreadyProcessed = true;
        refundAdditionalPayment = true;
        return;
      }

      if (
        order.payment.status === "paid" &&
        order.stockHeld === true &&
        order.status !== "Pending"
      ) {
        finalOrder = order;
        alreadyProcessed = true;
        return;
      }

      if (order.status === "Cancelled" || order.status === "Returned") {
        const alreadyRefunded =
          order.payment.status === "refunded" || order.payment.refundStatus === "processed";
        if (
          order.status === "Cancelled" &&
          !alreadyRefunded &&
          (!order.payment.gatewayPaymentId || order.payment.status !== "paid" || !order.payment.refundStatus)
        ) {
          order.payment.status = "paid";
          order.payment.gatewayPaymentId = order.payment.gatewayPaymentId || paymentId;
          order.payment.paidAt = order.payment.paidAt || new Date();
          if (Number.isFinite(capturedAmountPaise) && capturedAmountPaise > 0) {
            order.payment.capturedAmount = fromPaise(capturedAmountPaise);
          } else if (order.total === 0 && (order.originalTotal ?? 0) > 0) {
            order.total = order.originalTotal;
          }
          if (!order.payment.refundStatus) {
            order.payment.refundStatus = "pending";
          }
          if (!order.history.some((h) => h.event === "late_payment_captured")) {
            order.history.push({
              event: "late_payment_captured",
              details: "Payment captured after cancellation. Refund requested.",
            });
          }
          await order.save({ session });
        }
        finalOrder = order;
        alreadyProcessed = true;
        refundLatePayment =
          !alreadyRefunded &&
          (order.status === "Cancelled"
            ? ["pending", "failed"].includes(order.payment.refundStatus)
            : order.payment.refundStatus === "pending");
        return;
      }

      if (order.status !== "Pending") {
        finalOrder = order;
        alreadyProcessed = true;
        return;
      }

      if (order.coupon?.code) {
        const couponDoc = await Coupon.findOne(
          order.coupon.couponId
            ? { _id: order.coupon.couponId, isDeleted: false }
            : { code: order.coupon.code.toUpperCase(), isDeleted: false }
        ).session(session);
        const recreatedAfterOrder =
          !order.coupon.couponId &&
          couponDoc?.createdAt &&
          order.createdAt &&
          couponDoc.createdAt > order.createdAt;

        const alreadyRecorded = couponDoc?.usedBy?.some(
          (u) => u.orderId && String(u.orderId) === String(order._id)
        );

        if (!alreadyRecorded) {
          const userUses = (couponDoc?.usedBy || []).filter(
            (u) => String(u.user) === String(order.user)
          ).length;
          if (
            !couponDoc ||
            recreatedAfterOrder ||
            !couponDoc.isActive ||
            (couponDoc.usageLimit && couponDoc.usedCount >= couponDoc.usageLimit) ||
            userUses >= couponDoc.userUsageLimit
          ) {
            throw new CouponConflictError(order.coupon.code);
          }

          const couponUpdate = await Coupon.updateOne(
            {
              _id: couponDoc._id,
              isActive: true,
              isDeleted: false,
              "usedBy.orderId": { $ne: order._id },
              ...(couponDoc.usageLimit ? { usedCount: { $lt: couponDoc.usageLimit } } : {}),
            },
            {
              $inc: { usedCount: 1, __v: 1 },
              $push: { usedBy: { user: order.user, usedAt: new Date(), orderId: order._id } },
            },
            { session }
          );
          if (couponUpdate.modifiedCount !== 1) {
            throw new CouponConflictError(order.coupon.code);
          }
        }
      }

      if (!order.stockHeld) {
        for (const item of order.items) {
          const activeQty = activeItemQuantity(item);
          if (activeQty <= 0) continue;
          const prodDoc = await Product.findById(item.product)
            .populate("category", "isDeleted")
            .select("category")
            .session(session);
          if (!prodDoc?.category || prodDoc.category.isDeleted) {
            throw new StockConflictError(item.name);
          }
          const stockUpdate = await Product.updateOne(
            {
              _id: item.product,
              isDeleted: { $ne: true },
              isPublished: true,
              isBlocked: { $ne: true },
              stock: { $gte: activeQty },
            },
            { $inc: { stock: -activeQty, __v: 1 } },
            { session }
          );
          if (stockUpdate.modifiedCount !== 1) {
            throw new StockConflictError(item.name);
          }
        }
        stockChanged = true;
      }

      const activeTotalPaise = toPaise(order.total);
      const excessCapturedPaise =
        Number.isFinite(capturedAmountPaise) && capturedAmountPaise > activeTotalPaise
          ? Math.max(0, capturedAmountPaise - activeTotalPaise - toPaise(order.refundedAmount || 0))
          : 0;

      if (excessCapturedPaise > 0) {
        const diffRupees = fromPaise(excessCapturedPaise);
        const reconcileKey = `late-capture-diff:${order._id}:${paymentId}`;
        const updatedWallet = await creditWallet({
          userId: order.user,
          amount: diffRupees,
          source: "refund",
          description: `Wallet refund for pre-cancelled items on order #${order.number}`,
          orderId: order._id,
          idempotencyKey: reconcileKey,
          session,
        });
        const walletTx = updatedWallet?.transactions?.find((t) => t.idempotencyKey === reconcileKey);
        order.walletRefundedTotal = fromPaise(toPaise(order.walletRefundedTotal || 0) + excessCapturedPaise);
        order.refundedAmount = fromPaise(toPaise(order.refundedAmount || 0) + excessCapturedPaise);
        recordPartialCaptureRefund(order, excessCapturedPaise, reconcileKey, walletTx);
        order.history.push({
          event: "wallet_refunded",
          details: `₹${diffRupees.toFixed(2)} credited to GreenLeaf Wallet for items cancelled prior to payment capture`,
          actor: actorId || order.user,
          actorRole: "system",
        });
      }

      order.status = "Confirmed";
      order.stockHeld = true;
      order.payment.status = "paid";
      if (order.payment.gatewayOrderId && order.payment.gatewayOrderAmountPaise == null) {
        order.payment.gatewayOrderAmountPaise = toPaise(order.total);
      }
      order.payment.gatewayPaymentId = paymentId;
      if (Number.isFinite(capturedAmountPaise) && capturedAmountPaise > 0) {
        order.payment.capturedAmount = fromPaise(capturedAmountPaise);
      }
      if (signature) {
        order.payment.gatewaySignature = signature;
      }
      order.payment.lastFailureReason = "";
      order.payment.paidAt = order.payment.paidAt || new Date();

      order.history.push(
        {
          event: "payment_verified",
          details: `Razorpay payment ${paymentId} verified via ${source}`,
          actor: actorId || order.user,
          actorRole,
        },
        {
          event: "order_confirmed",
          details: "Order confirmed after successful online payment",
          actor: actorId || order.user,
          actorRole: "system",
        }
      );

      if (stockChanged) {
        order.history.push({
          event: "stock_deducted",
          details: "Product inventory reduced upon payment confirmation",
          actor: actorId || order.user,
          actorRole: "system",
        });
      }

      await order.save({ session });
      finalOrder = order;
    });
  } catch (err) {
    if (err instanceof StockConflictError) {
      stockConflictName = err.productName;
    } else if (err instanceof CouponConflictError) {
      couponConflictCode = err.couponCode;
    } else {
      throw err;
    }
  } finally {
    await session.endSession();
  }

  if (stockConflictName || couponConflictCode) {
    const conflictReason = stockConflictName
      ? `${stockConflictName} went out of stock before payment completed`
      : `Coupon ${couponConflictCode} reached its usage limit before payment completed`;
    const conflictOrder = await Order.findById(orderId).select("+stockHeld");
    if (
      conflictOrder &&
      conflictOrder.payment?.status !== "refunded" &&
      conflictOrder.payment?.refundStatus !== "processed" &&
      (conflictOrder.status === "Pending" ||
        (conflictOrder.status === "Cancelled" &&
          (conflictOrder.payment?.status !== "paid" ||
            !conflictOrder.payment?.gatewayPaymentId ||
            ["pending", "failed"].includes(conflictOrder.payment?.refundStatus))))
    ) {
      if (conflictOrder.status === "Pending") {
        conflictOrder.status = "Cancelled";
        conflictOrder.stockHeld = false;
        conflictOrder.cancelledAt = new Date();
        conflictOrder.cancellationReason = conflictReason;
        conflictOrder.history.push({
          event: stockConflictName ? "stock_conflict_cancelled" : "coupon_conflict_cancelled",
          details: `${conflictReason}; initiating refund`,
          actor: actorId || conflictOrder.user,
          actorRole: "system",
        });
      } else if (!conflictOrder.payment?.gatewayPaymentId) {
        conflictOrder.history.push({
          event: "late_payment_captured",
          details: `Payment ${paymentId} captured on cancelled order; initiating refund`,
          actor: actorId || conflictOrder.user,
          actorRole: "system",
        });
      }
      conflictOrder.payment.status = "paid";
      conflictOrder.payment.gatewayPaymentId = conflictOrder.payment.gatewayPaymentId || paymentId;
      if (Number.isFinite(capturedAmountPaise) && capturedAmountPaise > 0) {
        conflictOrder.payment.capturedAmount = fromPaise(capturedAmountPaise);
      }
      if (signature) conflictOrder.payment.gatewaySignature = signature;
      conflictOrder.payment.paidAt = conflictOrder.payment.paidAt || new Date();
      if (!conflictOrder.payment.refundStatus || conflictOrder.payment.refundStatus === "failed") {
        conflictOrder.payment.refundStatus = "pending";
      }
      await conflictOrder.save();
      if (conflictOrder.coupon?.code) {
        await Coupon.updateOne(
          {
            ...(conflictOrder.coupon.couponId
              ? { _id: conflictOrder.coupon.couponId }
              : { code: conflictOrder.coupon.code.toUpperCase() }),
            "usedBy.orderId": conflictOrder._id,
          },
          {
            $inc: { usedCount: -1, __v: 1 },
            $pull: { usedBy: { orderId: conflictOrder._id } },
          }
        );
      }
      await processRazorpayRefund(conflictOrder._id, actorId, "system");
    }
    throw new OrderError(
      409,
      stockConflictName
        ? `${stockConflictName} went out of stock while completing payment. Your order was cancelled and a refund has been initiated.`
        : `Coupon ${couponConflictCode} is no longer available. Your order was cancelled and a refund has been initiated.`
    );
  }

  if (stockChanged) {
    invalidateCatalogCache();
  }

  if (refundLatePayment) finalOrder = await processRazorpayRefund(orderId, actorId, actorRole);
  if (refundAdditionalPayment) {
    finalOrder = await processAdditionalCaptureRefund(orderId, paymentId, actorId, actorRole);
  }
  if (!alreadyProcessed && finalOrder) broadcastOrderChange(finalOrder.user);

  return {
    order: sanitizeOrderForResponse(finalOrder),
    alreadyProcessed,
  };
}

export async function cancelOrderWithStockRestore({
  orderId,
  actorId,
  actorRole = "user",
  reason = "",
}) {
  const cleanReason = typeof reason === "string" ? reason.trim().slice(0, 300) : "";
  const session = await mongoose.startSession();
  let updatedOrder = null;
  let alreadyCancelled = false;
  let stockRestored = false;
  let needsRefund = false;

  try {
    await session.withTransaction(async () => {
      stockRestored = false;
      needsRefund = false;
      alreadyCancelled = false;
      const order = await Order.findById(orderId).select("+stockHeld").session(session);
      if (!order) {
        throw new OrderError(404, "Order not found");
      }

      if (actorRole === "user" && !order.user.equals(actorId)) {
        throw new OrderError(403, "You are not authorized to cancel this order");
      }

      if (order.status === "Cancelled") {
        updatedOrder = order;
        alreadyCancelled = true;
        needsRefund = ["pending", "processing", "failed", "manual"].includes(
          order.payment.refundStatus
        );
        return;
      }

      if (!["Pending", "Confirmed"].includes(order.status)) {
        throw new OrderError(409, `Orders with status "${order.status}" cannot be cancelled`);
      }

      if (order.originalTotal == null) {
        order.originalSubtotal = order.subtotal;
        order.originalDiscount = order.discount || 0;
        order.originalShipping = order.shipping || 0;
        order.originalTax = order.tax || 0;
        order.originalTotal = order.total;
      }

      if (order.stockHeld === true) {
        for (const item of order.items) {
          const activeQty = activeItemQuantity(item);
          if (activeQty <= 0) continue;
          await Product.updateOne(
            { _id: item.product },
            { $inc: { stock: activeQty, __v: 1 } },
            { session }
          );
        }
        order.stockHeld = false;
        stockRestored = true;
        order.history.push({
          event: "stock_restored",
          details: "Inventory restored upon order cancellation",
          actor: actorId,
          actorRole: "system",
        });
      }

      const now = new Date();
      const newlyCancelledIndices = [];
      order.items.forEach((item, idx) => {
        const activeQty = activeItemQuantity(item);
        if (activeQty > 0) {
          newlyCancelledIndices.push({ idx, qty: activeQty });
          item.cancelledQuantity = item.quantity;
          item.status = "cancelled";
          item.cancelledAt = now;
          item.cancellationReason =
            cleanReason || (actorRole === "admin" ? "Cancelled by administrator" : "Cancelled by customer");
        }
      });

      order.status = "Cancelled";
      order.cancelledAt = now;
      order.cancellationReason =
        cleanReason || (actorRole === "admin" ? "Cancelled by administrator" : "Cancelled by customer");

      if (order.coupon?.code) {
        await Coupon.updateOne(
          {
            ...(order.coupon.couponId
              ? { _id: order.coupon.couponId }
              : { code: order.coupon.code.toUpperCase() }),
            "usedBy.orderId": order._id,
          },
          {
            $inc: { usedCount: -1, __v: 1 },
            $pull: { usedBy: { orderId: order._id } },
          },
          { session }
        );
      }

      const remainingRefundPaise = getRemainingGatewayRefundablePaise(order);
      const remainingRefundRupees = fromPaise(remainingRefundPaise);
      const fullOrderIdempotencyKey = `order-cancel:${order._id}`;

      if (remainingRefundPaise <= 0) {
        newlyCancelledIndices.forEach(({ idx }) => {
          const it = order.items[idx];
          if (it.refundStatus === "none") {
            it.refundStatus = "not_applicable";
            it.refundDestination = "none";
          }
        });
        order.payment.status = order.payment.status === "paid" ? "refunded" : "void";
        if (order.payment.status === "refunded") {
          order.payment.refundStatus = "processed";
        }
        order.history.push({
          event: "refund_processed",
          details: "No payment refund required for ₹0 zero-payable order",
          actor: actorId,
          actorRole,
        });
      } else if (["wallet", "razorpay"].includes(order.payment.method) && order.payment.status === "paid") {
        const updatedWallet = await creditWallet({
          userId: order.user,
          amount: remainingRefundRupees,
          source: "refund",
          description: `Refund for cancelled order #${order.number}`,
          orderId: order._id,
          idempotencyKey: fullOrderIdempotencyKey,
          session,
        });
        const walletTx = updatedWallet?.transactions?.find(
          (t) => t.idempotencyKey === fullOrderIdempotencyKey
        );
        if (newlyCancelledIndices.length > 0) {
          const weights = newlyCancelledIndices.map(({ idx, qty }) =>
            Math.max(0, toPaise(order.items[idx].unitAmount)) * qty
          );
          let totalW = weights.reduce((s, w) => s + w, 0);
          if (totalW === 0) {
            weights.forEach((_, i) => {
              weights[i] = newlyCancelledIndices[i].qty;
            });
            totalW = weights.reduce((s, w) => s + w, 0);
          }
          let offset = 0;
          newlyCancelledIndices.forEach(({ idx }, pos) => {
            const it = order.items[idx];
            const w = weights[pos];
            const sliceP =
              totalW > 0
                ? Math.round((remainingRefundPaise * (offset + w)) / totalW) -
                  Math.round((remainingRefundPaise * offset) / totalW)
                : 0;
            offset += w;
            it.refundAmount = fromPaise(toPaise(it.refundAmount || 0) + sliceP);
            it.refundDestination = "wallet";
            it.refundStatus = "credited";
            it.refundIdempotencyKey = fullOrderIdempotencyKey;
            if (walletTx?._id) {
              it.refundTransactionId = walletTx._id;
            }
          });
        }
        order.walletRefundedTotal = fromPaise(
          toPaise(order.walletRefundedTotal || 0) + remainingRefundPaise
        );
        order.refundedAmount = fromPaise(
          toPaise(order.refundedAmount || 0) + remainingRefundPaise
        );
        order.refundLedger.push({
          kind: "order_cancel",
          amount: remainingRefundRupees,
          destination: "wallet",
          idempotencyKey: fullOrderIdempotencyKey,
          walletTransactionId: walletTx?._id || null,
          reason: order.cancellationReason,
        });
        order.payment.status = "refunded";
        order.payment.refundStatus = "processed";
        order.history.push({
          event: "wallet_refunded",
          details: `₹${remainingRefundRupees.toFixed(2)} refunded directly to GreenLeaf Wallet`,
          actor: actorId,
          actorRole,
        });
      } else {
        order.payment.status = "void";
      }

      order.history.push({
        event: "order_cancelled",
        details: cleanReason ? `Order cancelled (${cleanReason})` : "Order cancelled",
        actor: actorId,
        actorRole,
      });

      await order.save({ session });
      updatedOrder = order;
    });
  } finally {
    await session.endSession();
  }

  if (stockRestored) {
    invalidateCatalogCache();
  }

  if (needsRefund && updatedOrder) {
    const refundedOrder = await processRazorpayRefund(updatedOrder._id, actorId, actorRole);
    return {
      order: sanitizeOrderForResponse(refundedOrder),
      alreadyCancelled,
      stockRestored,
    };
  }

  return {
    order: sanitizeOrderForResponse(updatedOrder),
    alreadyCancelled,
    stockRestored,
  };
}

export async function decideReturnRequest({
  orderId,
  decision,
  adminId,
  adminNote = "",
  allowDirectReturn = false,
}) {
  if (!["approved", "rejected"].includes(decision)) {
    throw new OrderError(400, "Decision must be approved or rejected");
  }
  const cleanNote = typeof adminNote === "string" ? adminNote.trim().slice(0, 300) : "";

  if (decision === "rejected") {
    const order = await Order.findById(orderId);
    if (!order) throw new OrderError(404, "Order not found");
    if (order.status !== "Delivered" || order.returnRequest?.status !== "requested") {
      throw new OrderError(409, "No pending return request to reject on this order");
    }
    order.returnRequest.status = "rejected";
    order.returnRequest.decidedAt = new Date();
    order.returnRequest.adminNote = cleanNote;
    order.returnHistory.push(order.returnRequest.toObject());
    order.history.push({
      event: "return_rejected",
      details: cleanNote ? `Return rejected: ${cleanNote}` : "Return request rejected by admin",
      actor: adminId,
      actorRole: "admin",
    });
    await order.save();
    return { order: sanitizeOrderForResponse(order), stockRestored: false };
  }

  const session = await mongoose.startSession();
  let updatedOrder = null;
  let alreadyProcessed = false;
  let stockRestored = false;
  let needsOnlineRefund = false;

  try {
    await session.withTransaction(async () => {
      stockRestored = false;
      needsOnlineRefund = false;
      alreadyProcessed = false;
      const order = await Order.findById(orderId).select("+stockHeld").session(session);
      if (!order) {
        throw new OrderError(404, "Order not found");
      }

      if (
        order.returnRequest?.status === "approved" &&
        (!allowDirectReturn || order.status === "Returned")
      ) {
        updatedOrder = order;
        alreadyProcessed = true;
        needsOnlineRefund = ["pending", "processing", "failed", "manual"].includes(
          order.returnRequest.refundStatus
        );
        return;
      }

      if (order.status !== "Delivered") {
        throw new OrderError(409, "Only delivered orders can be returned");
      }

      if (order.returnRequest?.status !== "requested") {
        if (allowDirectReturn) {
          if (
            order.returnHistory.some(
              (r) =>
                r.status === "approved" &&
                ["pending", "processing", "failed", "manual"].includes(r.refundStatus)
            )
          ) {
            throw new OrderError(409, "The previous refund must be completed first");
          }
          const returned = returnedQuantities(order);
          const items = order.items
            .map((item, itemIndex) => ({
              itemIndex,
              quantity: activeItemQuantity(item) - returned[itemIndex],
            }))
            .filter((item) => item.quantity > 0);
          if (!items.length) throw new OrderError(409, "All items have already been returned");
          order.returnRequest = {
            reason: cleanNote || "Returned by administrator",
            status: "requested",
            requestedAt: new Date(),
            items,
            refundAmount: returnRefundAmount(order, items),
          };
        } else {
          throw new OrderError(409, "No pending return request to approve on this order");
        }
      }

      const selected = order.returnRequest.items?.length
        ? validateReturnItems(order, order.returnRequest.items)
        : validateReturnItems(
            order,
            order.items
              .map((item, itemIndex) => ({ itemIndex, quantity: activeItemQuantity(item) }))
              .filter((entry) => entry.quantity > 0)
          );
      const rawRefundAmount = returnRefundAmount(order, selected);
      const paidBasePaise =
        order.payment.method === "razorpay" && (order.payment.capturedAmount ?? 0) > 0
          ? Math.max(toPaise(order.total), toPaise(order.payment.capturedAmount))
          : Math.max(toPaise(order.originalTotal ?? order.total), toPaise(order.total));
      const alreadyRefundedPaise = Math.max(
        toPaise(order.refundedAmount || 0),
        toPaise(order.walletRefundedTotal || 0) + toPaise(order.payment?.refundedAmount || 0)
      );
      const remainingPaidCeilingPaise = Math.max(0, paidBasePaise - alreadyRefundedPaise);
      const refundAmount = fromPaise(Math.min(toPaise(rawRefundAmount), remainingPaidCeilingPaise));

      for (const selection of selected) {
        const item = order.items[selection.itemIndex];
        await Product.updateOne(
          { _id: item.product },
          { $inc: { stock: selection.quantity, __v: 1 } },
          { session }
        );
      }
      order.stockHeld = false;
      stockRestored = true;
      order.history.push({
        event: "stock_restored",
        details: "Inventory restored after return approval",
        actor: adminId,
        actorRole: "system",
      });

      const previous = returnedQuantities(order);
      const selectedMap = new Map(selected.map((item) => [item.itemIndex, item.quantity]));
      const fullyReturned = order.items.every(
        (item, index) => previous[index] + (selectedMap.get(index) || 0) === activeItemQuantity(item)
      );
      if (fullyReturned) order.status = "Returned";
      order.returnRequest.status = "approved";
      order.returnRequest.decidedAt = new Date();
      order.returnRequest.adminNote = cleanNote;
      order.returnRequest.items = selected;
      order.returnRequest.refundAmount = refundAmount;

      if (order.payment.status === "paid" || order.payment.method === "cod") {
        if (refundAmount <= 0) {
          if (fullyReturned) order.payment.status = "refunded";
          order.payment.refundStatus = "processed";
          order.returnRequest.refundStatus = "processed";
          order.returnRequest.refundDestination = "none";
          order.history.push({
            event: "refund_processed",
            details: "No payment refund required for ₹0 zero-payable order",
            actor: adminId,
            actorRole: "admin",
          });
        } else if (["wallet", "cod", "razorpay"].includes(order.payment.method)) {
          const returnIdempotencyKey = `return-refund:${order._id}:${order.returnRequest.requestId}`;
          const updatedWallet = await creditWallet({
            userId: order.user,
            amount: refundAmount,
            source: "refund",
            description: `Refund for returned order #${order.number}`,
            orderId: order._id,
            idempotencyKey: returnIdempotencyKey,
            session,
          });
          const walletTx = updatedWallet?.transactions?.find(
            (t) => t.idempotencyKey === returnIdempotencyKey
          );
          order.walletRefundedTotal = fromPaise(
            toPaise(order.walletRefundedTotal || 0) + toPaise(refundAmount)
          );
          order.refundedAmount = fromPaise(
            toPaise(order.refundedAmount || 0) + toPaise(refundAmount)
          );
          order.refundLedger.push({
            kind: "return",
            amount: refundAmount,
            destination: "wallet",
            idempotencyKey: returnIdempotencyKey,
            walletTransactionId: walletTx?._id || null,
            reason: cleanNote || "Return approved",
          });
          if (fullyReturned) order.payment.status = "refunded";
          order.payment.refundStatus = "processed";
          order.returnRequest.refundStatus = "processed";
          order.returnRequest.refundDestination = "wallet";
          order.history.push({
            event: "wallet_refunded",
            details: `₹${refundAmount.toFixed(2)} refunded directly to GreenLeaf Wallet`,
            actor: adminId,
            actorRole: "admin",
          });
        } else {
          order.payment.refundStatus = "manual";
          order.returnRequest.refundStatus = "manual";
        }
      }

      order.returnHistory.push(order.returnRequest.toObject());
      order.history.push({
        event: "return_approved",
        details: cleanNote ? `Return approved: ${cleanNote}` : "Return request approved by admin",
        actor: adminId,
        actorRole: "admin",
      });

      await order.save({ session });
      updatedOrder = order;
    });
  } finally {
    await session.endSession();
  }

  if (stockRestored) {
    invalidateCatalogCache();
  }

  if (needsOnlineRefund && updatedOrder) {
    const refundedOrder = await processReturnRazorpayRefund(updatedOrder._id, adminId, "admin");
    return {
      order: sanitizeOrderForResponse(refundedOrder),
      alreadyProcessed,
      stockRestored,
    };
  }

  return {
    order: sanitizeOrderForResponse(updatedOrder),
    alreadyProcessed,
    stockRestored,
  };
}

export async function advanceOrderStatus({ orderId, targetStatus, adminId, reason = "" }) {
  if (targetStatus === "Cancelled") {
    return await cancelOrderWithStockRestore({
      orderId,
      actorId: adminId,
      actorRole: "admin",
      reason,
    });
  }

  if (targetStatus === "Returned") {
    return await decideReturnRequest({
      orderId,
      decision: "approved",
      adminId,
      adminNote: reason || "Marked as returned by administrator",
      allowDirectReturn: true,
    });
  }

  const order = await Order.findById(orderId);
  if (!order) {
    throw new OrderError(404, "Order not found");
  }

  if (order.status === targetStatus) {
    return { order: sanitizeOrderForResponse(order), alreadyUpdated: true };
  }

  const permittedNext = nextFulfillmentStatus[order.status];
  if (!permittedNext || permittedNext !== targetStatus) {
    throw new OrderError(
      409,
      `Cannot transition order from "${order.status}" to "${targetStatus}"`
    );
  }

  const cleanReason = typeof reason === "string" ? reason.trim().slice(0, 300) : "";

  order.status = targetStatus;
  if (targetStatus === "Delivered") {
    order.deliveredAt = new Date();
    if (order.payment.method === "cod" && order.payment.status === "unpaid") {
      order.payment.status = "paid";
      order.payment.paidAt = new Date();
      order.history.push({
        event: "cod_payment_collected",
        details: "Cash on Delivery payment collected upon delivery",
        actor: adminId,
        actorRole: "admin",
      });
    }
  }

  order.history.push({
    event: "status_updated",
    details: cleanReason
      ? `Order status changed to ${targetStatus} (${cleanReason})`
      : `Order status changed to ${targetStatus}`,
    actor: adminId,
    actorRole: "admin",
  });

  await order.save();
  return { order: sanitizeOrderForResponse(order), alreadyUpdated: false };
}

function mapOrderErrorResult(err, fallbackMessage) {
  if (err instanceof OrderError || err instanceof CartError) {
    return { status: err.status, body: { message: err.message } };
  }
  if (err?.name === "VersionError") {
    return {
      status: 409,
      body: { message: "This order was updated by another request. Please refresh and try again." },
    };
  }
  return { status: 500, body: { message: fallbackMessage } };
}

export function getPaymentConfig() {
  const enabled = razorpayAvailable();
  return {
    status: 200,
    body: {
      razorpayEnabled: enabled,
      keyId: enabled ? process.env.RAZORPAY_KEY_ID : null,
    },
  };
}

export async function getCheckoutPreview({ user, params }) {
  try {
    if (user?.role === "admin") {
      return { status: 403, body: { message: "Administrators cannot place customer orders" } };
    }

    const { productId, quantity, buyNow, selectedProductIds } = params || {};
    const isDirectBuy = Boolean(buyNow && productId && isObjectId(productId));

    const totalsPromise = isDirectBuy
      ? readBuyNowTotals(productId, quantity)
      : readCheckoutCart(user._id, null, selectedProductIds).then((r) => r.totals);

    const [totals, addresses, wallet] = await Promise.all([
      totalsPromise,
      Address.find({ userId: user._id }).sort({ isDefault: -1, createdAt: -1 }).lean(),
      getOrCreateWallet(user._id),
    ]);

    const enabled = razorpayAvailable();
    return {
      status: 200,
      body: {
        ...totals,
        taxRate: TAX_RATE,
        addresses,
        walletBalance: Math.round((Number(wallet.balance) || 0) * 100) / 100,
        razorpayEnabled: enabled,
        keyId: enabled ? process.env.RAZORPAY_KEY_ID : null,
        isBuyNow: isDirectBuy,
      },
    };
  } catch (error) {
    return {
      status: error.status || 500,
      body: { message: error.message || "Could not load checkout details" },
    };
  }
}

export async function placeOrder({ user, body }) {
  try {
    if (user?.role === "admin") {
      return { status: 403, body: { message: "Administrators cannot place customer orders" } };
    }

    const {
      addressId,
      paymentMethod,
      checkoutKey,
      expectedTotal,
      couponCode,
      buyNow,
      productId,
      quantity,
      selectedProductIds,
    } = body ?? {};

    const result = await createOrderFromCart({
      user,
      addressId,
      paymentMethod,
      checkoutKey,
      expectedTotal,
      couponCode,
      buyNow: Boolean(buyNow),
      productId,
      quantity,
      selectedProductIds,
    });

    if (result.paymentInitError) {
      return {
        status: 502,
        body: {
          message: result.paymentInitError,
          order: result.order,
          canRetry: true,
        },
      };
    }

    const isConfirmed =
      result.order?.status === "Confirmed" || result.order?.payment?.status === "paid";
    if (!result.idempotent && result.order && (isConfirmed || result.order.payment?.method === "cod")) {
      await emitAdminOrderEvent({ type: "order_placed", order: result.order });
      await notifyCustomerOrderEvent({ type: "order_confirmed", order: result.order });
    }

    return {
      status: result.idempotent ? 200 : 201,
      body: {
        message: result.idempotent
          ? "Existing order retrieved"
          : isConfirmed
            ? result.order.payment?.method === "wallet"
              ? "Order paid via GreenLeaf Wallet and confirmed!"
              : "Order placed and confirmed!"
            : result.order.payment?.method === "cod"
              ? "Order placed and confirmed!"
              : "Order created. Complete Razorpay payment to confirm.",
        ...result,
      },
    };
  } catch (err) {
    return mapOrderErrorResult(err, "Could not place order");
  }
}

export async function verifyOrderPayment({ user, orderId, body }) {
  try {
    if (user?.role === "admin") {
      return {
        status: 403,
        body: { message: "Administrators cannot verify customer payments" },
      };
    }

    if (!isObjectId(orderId)) {
      return { status: 400, body: { message: "Invalid order ID" } };
    }

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = body ?? {};
    if (
      typeof razorpay_order_id !== "string" ||
      typeof razorpay_payment_id !== "string" ||
      typeof razorpay_signature !== "string" ||
      !razorpay_order_id.trim() ||
      !/^pay_[a-z0-9]+$/i.test(razorpay_payment_id.trim()) ||
      !razorpay_signature.trim()
    ) {
      return { status: 400, body: { message: "Missing Razorpay payment verification details" } };
    }

    const order = await Order.findById(orderId).select("+stockHeld");
    if (!order) {
      return { status: 404, body: { message: "Order not found" } };
    }
    if (!order.user.equals(user._id)) {
      return { status: 403, body: { message: "You are not authorized to access this order" } };
    }
    if (order.payment.method !== "razorpay") {
      return { status: 400, body: { message: "This order does not use Razorpay payment" } };
    }

    const rzpOrderIdTrimmed = razorpay_order_id.trim();
    const expectedPaise = expectedGatewayOrderAmount(order, rzpOrderIdTrimmed);
    if (expectedPaise == null) {
      return { status: 400, body: { message: "Razorpay order ID mismatch" } };
    }

    const signatureValid = verifyRazorpayPaymentSignature({
      orderId: rzpOrderIdTrimmed,
      paymentId: razorpay_payment_id.trim(),
      signature: razorpay_signature.trim(),
    });
    if (!signatureValid) {
      return { status: 400, body: { message: "Invalid payment signature" } };
    }

    if (order.payment.gatewayPaymentId === razorpay_payment_id.trim() && order.status !== "Pending") {
      return {
        status: 200,
        body: {
          message: "Payment already verified",
          order: sanitizeOrderForResponse(order),
          alreadyProcessed: true,
        },
      };
    }

    const paymentId = razorpay_payment_id.trim();
    const matchesPayment = (entity) => entity?.order_id === rzpOrderIdTrimmed &&
      entity.id === paymentId && entity.amount === expectedPaise && entity.currency === "INR";
    let paymentEntity = await razorpay(`payments/${paymentId}`);
    if (!matchesPayment(paymentEntity)) {
      return { status: 400, body: { message: "Payment details do not match this order" } };
    }

    if (paymentEntity.status === "authorized" && order.status === "Pending") {
      paymentEntity = await razorpay(`payments/${paymentId}/capture`, {
        body: { amount: expectedPaise, currency: "INR" },
      });
    }

    if (!matchesPayment(paymentEntity) || paymentEntity.status !== "captured") {
      return { status: 400, body: { message: "Payment has not been captured by Razorpay" } };
    }

    const result = await confirmPaidOrder({
      orderId: order._id,
      gatewayOrderId: rzpOrderIdTrimmed,
      paymentId,
      signature: razorpay_signature.trim(),
      actorId: user._id,
      actorRole: "user",
      source: "checkout_verify",
      capturedAmountPaise: paymentEntity.amount,
    });

    if (result.order && !result.alreadyProcessed) {
      await emitAdminOrderEvent({ type: "order_placed", order: result.order });
      await notifyCustomerOrderEvent({ type: "order_confirmed", order: result.order });
    }

    return {
      status: 200,
      body: {
        message: result.alreadyProcessed
          ? "Payment already verified"
          : "Payment verified and order confirmed!",
        ...result,
      },
    };
  } catch (err) {
    return mapOrderErrorResult(err, "Could not verify payment");
  }
}

export async function recordPaymentFailure({ user, orderId, body }) {
  try {
    if (user?.role === "admin") {
      return {
        status: 403,
        body: { message: "Administrators cannot update customer payment status" },
      };
    }

    if (!isObjectId(orderId)) {
      return { status: 400, body: { message: "Invalid order ID" } };
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return { status: 404, body: { message: "Order not found" } };
    }
    if (!order.user.equals(user._id)) {
      return { status: 403, body: { message: "You are not authorized to access this order" } };
    }
    if (order.payment.method !== "razorpay") {
      return { status: 400, body: { message: "Only Razorpay orders support payment failure tracking" } };
    }

    if (order.status !== "Pending" || order.payment.status === "paid") {
      return { status: 200, body: { order: sanitizeOrderForResponse(order) } };
    }

    const reason = (
      queryText(body?.description) ||
      queryText(body?.reason) ||
      "Payment failed or cancelled"
    ).slice(0, 300);
    order.payment.status = "failed";
    order.payment.lastFailureReason = reason;
    order.history.push({
      event: "payment_failed",
      details: reason,
      actor: user._id,
      actorRole: "user",
    });
    await order.save();

    return {
      status: 200,
      body: {
        message: "Payment failure recorded. You can retry payment without creating a new order.",
        order: sanitizeOrderForResponse(order),
      },
    };
  } catch (err) {
    return mapOrderErrorResult(err, "Could not record payment status");
  }
}

export async function retryOrderPayment({ user, orderId }) {
  try {
    if (user?.role === "admin") {
      return { status: 403, body: { message: "Administrators cannot pay for orders" } };
    }

    if (!isObjectId(orderId)) {
      return { status: 400, body: { message: "Invalid order ID" } };
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return { status: 404, body: { message: "Order not found" } };
    }
    if (!order.user.equals(user._id)) {
      return { status: 403, body: { message: "You are not authorized to access this order" } };
    }
    if (order.payment.method !== "razorpay") {
      return { status: 400, body: { message: "Only Razorpay orders support payment retry" } };
    }
    if (order.payment.status === "paid") {
      return {
        status: 200,
        body: {
          message: "This order is already paid",
          order: sanitizeOrderForResponse(order),
          alreadyPaid: true,
        },
      };
    }
    if (order.status !== "Pending" || !["pending", "failed"].includes(order.payment.status)) {
      return { status: 409, body: { message: "This order is no longer eligible for payment retry" } };
    }

    if (razorpayAvailable()) {
      const gatewayCandidates = [];
      const seenGatewayIds = new Set();
      if (order.payment.gatewayOrderId) {
        seenGatewayIds.add(order.payment.gatewayOrderId);
        gatewayCandidates.push({
          gatewayOrderId: order.payment.gatewayOrderId,
          expectedPaise: expectedGatewayOrderAmount(order, order.payment.gatewayOrderId),
        });
      }
      for (const prevEntry of order.payment.previousGatewayOrders || []) {
        if (prevEntry?.gatewayOrderId && !seenGatewayIds.has(prevEntry.gatewayOrderId)) {
          seenGatewayIds.add(prevEntry.gatewayOrderId);
          gatewayCandidates.push({
            gatewayOrderId: prevEntry.gatewayOrderId,
            expectedPaise: prevEntry.amountPaise,
          });
        }
      }
      for (const prevId of order.payment.previousGatewayOrderIds || []) {
        if (prevId && !seenGatewayIds.has(prevId)) {
          seenGatewayIds.add(prevId);
          gatewayCandidates.push({
            gatewayOrderId: prevId,
            expectedPaise: Math.round((order.originalTotal ?? order.total) * 100),
          });
        }
      }

      for (const cand of gatewayCandidates) {
        const { items } = await razorpay(`orders/${cand.gatewayOrderId}/payments`);
        const candidates = (items ?? []).filter(
          (payment) =>
            payment.order_id === cand.gatewayOrderId &&
            payment.amount === cand.expectedPaise &&
            payment.currency === "INR" &&
            /^pay_[a-z0-9]+$/i.test(payment.id)
        );
        const captured = candidates.find((payment) => payment.status === "captured");
        if (captured) {
          const confirmed = await confirmPaidOrder({
            orderId: order._id,
            gatewayOrderId: cand.gatewayOrderId,
            paymentId: captured.id,
            actorId: user._id,
            actorRole: "user",
            source: "retry_reconcile",
            capturedAmountPaise: captured.amount,
          });
          if (confirmed.order && !confirmed.alreadyProcessed) {
            await emitAdminOrderEvent({ type: "order_placed", order: confirmed.order });
            await notifyCustomerOrderEvent({ type: "order_confirmed", order: confirmed.order });
          }
          return { status: 200, body: { ...confirmed, alreadyPaid: true } };
        }

        const authorized = candidates.find((payment) => payment.status === "authorized");
        if (authorized) {
          let capturedPayment = null;
          try {
            const captureResult = await razorpay(`payments/${authorized.id}/capture`, {
              body: { amount: cand.expectedPaise, currency: "INR" },
            });
            if (captureResult?.status === "captured") {
              capturedPayment = captureResult;
            }
          } catch {
            try {
              const refreshed = await razorpay(`payments/${authorized.id}`);
              if (refreshed?.status === "captured") {
                capturedPayment = refreshed;
              }
            } catch {}
          }

          if (
            capturedPayment?.id === authorized.id &&
            capturedPayment.order_id === cand.gatewayOrderId &&
            capturedPayment.amount === cand.expectedPaise &&
            capturedPayment.currency === "INR"
          ) {
            const confirmed = await confirmPaidOrder({
              orderId: order._id,
              gatewayOrderId: cand.gatewayOrderId,
              paymentId: capturedPayment.id,
              actorId: user._id,
              actorRole: "user",
              source: "retry_capture_reconcile",
              capturedAmountPaise: capturedPayment.amount,
            });
            if (confirmed.order && !confirmed.alreadyProcessed) {
              await emitAdminOrderEvent({ type: "order_placed", order: confirmed.order });
              await notifyCustomerOrderEvent({ type: "order_confirmed", order: confirmed.order });
            }
            return { status: 200, body: { ...confirmed, alreadyPaid: true } };
          }

          return {
            status: 200,
            body: { order: sanitizeOrderForResponse(order), processing: true },
          };
        }
      }
    }

    const activeItems = order.items.filter((item) => activeItemQuantity(item) > 0);
    const productIds = activeItems.map((item) => item.product);
    const products = await Product.find({ _id: { $in: productIds } })
      .populate("category", "isDeleted")
      .lean();
    const productMap = new Map(products.map((p) => [String(p._id), p]));

    for (const item of activeItems) {
      const prod = productMap.get(String(item.product));
      const activeQty = activeItemQuantity(item);
      if (!isProductVisible(prod)) {
        return {
          status: 409,
          body: {
            message: `${item.name} is currently unavailable. Please cancel this order and place a new one.`,
          },
        };
      }
      if (prod.stock < activeQty) {
        return {
          status: 409,
          body: { message: `Only ${prod.stock} unit(s) of ${item.name} left in stock.` },
        };
      }
    }

    const latest = await Order.findById(order._id);
    if (latest.status !== "Pending") {
      return {
        status: 200,
        body: {
          order: sanitizeOrderForResponse(latest),
          alreadyPaid: latest.payment.status === "paid",
        },
      };
    }
    const result = await ensureGatewayOrderOnPendingOrder(latest, true);
    return {
      status: result.paymentInitError ? 502 : 200,
      body: {
        ...(result.paymentInitError ? { message: result.paymentInitError } : {}),
        ...result,
      },
    };
  } catch (err) {
    return mapOrderErrorResult(err, "Could not initiate payment retry");
  }
}

export async function handleRazorpayWebhook({ signature, rawBody, body }) {
  try {
    if (!razorpayWebhookAvailable()) {
      return { status: 503, body: { message: "Webhook secret is not configured" } };
    }

    const payload = rawBody || JSON.stringify(body ?? {});
    if (!validSignature(payload, signature, process.env.RAZORPAY_WEBHOOK_SECRET)) {
      return { status: 400, body: { message: "Invalid webhook signature" } };
    }

    const event = body?.event;
    const paymentEntity = body?.payload?.payment?.entity;
    if (["refund.created", "refund.processed", "refund.failed"].includes(event)) {
      await reconcileRazorpayRefund(body?.payload?.refund?.entity);
      return { status: 200, body: { received: true } };
    }

    const gatewayOrderId = paymentEntity?.order_id || body?.payload?.order?.entity?.id;
    if (!gatewayOrderId) {
      return { status: 200, body: { received: true } };
    }

    const order = await Order.findOne({
      $or: [
        { "payment.gatewayOrderId": gatewayOrderId },
        { "payment.previousGatewayOrderIds": gatewayOrderId },
      ],
    });
    if (!order) {
      if (
        (event === "payment.captured" || event === "order.paid") &&
        paymentEntity?.status === "captured" &&
        paymentEntity.currency === "INR" &&
        /^pay_[a-z0-9]+$/i.test(paymentEntity.id) &&
        Number(paymentEntity.amount) > 0
      ) {
        const payloadOrderEntity = body?.payload?.order?.entity;
        const payloadOrderMatches =
          payloadOrderEntity &&
          typeof payloadOrderEntity === "object" &&
          payloadOrderEntity.id === gatewayOrderId;
        const webhookOrderNotes =
          payloadOrderMatches &&
          payloadOrderEntity.notes &&
          typeof payloadOrderEntity.notes === "object" &&
          !Array.isArray(payloadOrderEntity.notes)
            ? payloadOrderEntity.notes
            : {};
        let orderNotes = webhookOrderNotes;
        let verifiedOrderCurrency = payloadOrderMatches ? payloadOrderEntity.currency : undefined;
        let verifiedOrderAmount = payloadOrderMatches ? payloadOrderEntity.amount : undefined;

        if (!orderNotes.type || !orderNotes.userId) {
          if (!razorpayAvailable()) {
            return {
              status: 503,
              body: { message: "Razorpay gateway credentials unavailable for webhook order lookup" },
            };
          }
          const rzpOrder = await razorpay(`orders/${gatewayOrderId}`);
          if (!rzpOrder || rzpOrder.id !== gatewayOrderId) {
            return {
              status: 502,
              body: { message: "Could not verify Razorpay order during webhook recovery" },
            };
          }
          orderNotes =
            rzpOrder.notes && typeof rzpOrder.notes === "object" && !Array.isArray(rzpOrder.notes)
              ? rzpOrder.notes
              : {};
          verifiedOrderCurrency = rzpOrder.currency;
          verifiedOrderAmount = rzpOrder.amount;
        }

        const orderMatchesPayment =
          (!verifiedOrderCurrency || verifiedOrderCurrency === "INR") &&
          (!Number.isFinite(verifiedOrderAmount) ||
            Number(verifiedOrderAmount) === Number(paymentEntity.amount));

        if (
          orderMatchesPayment &&
          orderNotes?.type === "wallet_topup" &&
          isObjectId(String(orderNotes?.userId || ""))
        ) {
          const userExists = await User.exists({ _id: orderNotes.userId });
          if (userExists) {
            const topupAmount = Math.round(Number(paymentEntity.amount)) / 100;
            if (topupAmount > 0) {
              await creditWallet({
                userId: orderNotes.userId,
                amount: topupAmount,
                source: "wallet_topup",
                description: `Added ₹${topupAmount.toFixed(2)} via Razorpay (${paymentEntity.id})`,
                gatewayPaymentId: paymentEntity.id,
              });
              return { status: 200, body: { received: true, walletTopupRecovered: true } };
            }
          }
        }
      }
      return { status: 200, body: { received: true } };
    }

    const expectedAmountPaise = expectedGatewayOrderAmount(order, gatewayOrderId);

    if (event === "payment.captured" || event === "order.paid") {
      if (
        paymentEntity?.status === "captured" &&
        Number.isSafeInteger(expectedAmountPaise) && expectedAmountPaise > 0 &&
        paymentEntity.amount === expectedAmountPaise &&
        paymentEntity.currency === "INR" &&
        /^pay_[a-z0-9]+$/i.test(paymentEntity.id)
      ) {
        try {
          const confirmed = await confirmPaidOrder({
            orderId: order._id,
            gatewayOrderId,
            paymentId: paymentEntity.id,
            actorId: order.user,
            actorRole: "system",
            source: "webhook",
            capturedAmountPaise: paymentEntity.amount,
          });
          if (confirmed?.order && !confirmed?.alreadyProcessed) {
            await emitAdminOrderEvent({ type: "order_placed", order: confirmed.order });
            await notifyCustomerOrderEvent({ type: "order_confirmed", order: confirmed.order });
          }
        } catch (err) {
          if (err instanceof OrderError && err.status === 409) {
            const latestOrder = await Order.findById(order._id).lean();
            if (latestOrder?.status === "Cancelled" && latestOrder?.payment?.status === "paid") {
              return {
                status: 200,
                body: {
                  received: true,
                  conflictHandled: true,
                  refundStatus: latestOrder.payment.refundStatus || "pending",
                  message: err.message,
                },
              };
            }
            return {
              status: 409,
              body: {
                received: true,
                conflictHandled: false,
                message: err.message,
              },
            };
          }
          throw err;
        }
      }
    } else if (event === "payment.failed") {
      const reason = paymentEntity?.error_description || "Payment failed at gateway";
      await Order.updateOne(
        { _id: order._id, status: "Pending", "payment.gatewayOrderId": gatewayOrderId, "payment.status": "pending" },
        {
          $set: { "payment.status": "failed", "payment.lastFailureReason": reason },
          $inc: { __v: 1 },
          $push: {
            history: {
              event: "payment_failed",
              details: `Webhook failure: ${reason}`,
              actor: order.user,
              actorRole: "system",
            },
          },
        }
      );
    }

    return { status: 200, body: { received: true } };
  } catch (err) {
    return {
      status: err instanceof OrderError ? err.status : 500,
      body: { message: "Webhook processing error" },
    };
  }
}

export async function getMyOrders({ user, query }) {
  try {
    if (user?.role === "admin") {
      return { status: 403, body: { message: "Use the admin orders dashboard" } };
    }

    const page = Math.max(1, parseInt(query?.page, 10) || 1);
    const limit = Math.max(1, Math.min(50, parseInt(query?.limit, 10) || 10));
    const search = queryText(query?.search) || queryText(query?.q);
    const status = queryText(query?.status);

    const matchStage = { user: new mongoose.Types.ObjectId(String(user._id)) };
    const filteredMatch = {};

    if (status && status !== "all") {
      if (!fulfillmentStatuses.includes(status)) {
        return { status: 400, body: { message: "Invalid order status filter" } };
      }
      filteredMatch.status = status;
    }

    if (search) {
      const pattern = catalogSearch(search);
      filteredMatch.$or = [
        { number: pattern },
        { "items.name": pattern },
        { status: pattern },
      ];
    }

    const filteredPipeline = Object.keys(filteredMatch).length ? [{ $match: filteredMatch }] : [];

    const [agg] = await Order.aggregate([
      { $match: matchStage },
      {
        $facet: {
          allCount: [{ $count: "count" }],
          filteredCount: [...filteredPipeline, { $count: "count" }],
          orders: [
            ...filteredPipeline,
            { $sort: { createdAt: -1, _id: -1 } },
            { $skip: (page - 1) * limit },
            { $limit: limit },
            { $project: { stockHeld: 0, checkoutKey: 0, "payment.gatewaySignature": 0, "payment.initializingUntil": 0 } },
          ],
        },
      },
    ]);

    const total = agg?.filteredCount?.[0]?.count || 0;
    const allOrdersCount = agg?.allCount?.[0]?.count || 0;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const currentPage = Math.min(page, totalPages);

    let orders = agg?.orders || [];
    if (total > 0 && page > totalPages) {
      orders = await Order.find({ ...matchStage, ...filteredMatch })
        .sort({ createdAt: -1, _id: -1 })
        .skip((currentPage - 1) * limit)
        .limit(limit)
        .lean();
    }

    return {
      status: 200,
      body: {
        orders: orders.map(sanitizeOrderForResponse),
        total,
        allOrdersCount,
        page: currentPage,
        totalPages,
        limit,
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not load your orders" } };
  }
}

export async function getOrderDetails({ user, orderId }) {
  try {
    if (!isObjectId(orderId)) {
      return { status: 400, body: { message: "Invalid order ID" } };
    }

    const order = await Order.findById(orderId).lean();
    if (!order) {
      return { status: 404, body: { message: "Order not found" } };
    }

    const isOwner = String(order.user) === String(user._id);
    if (!isOwner && user.role !== "admin") {
      return { status: 403, body: { message: "You are not authorized to view this order" } };
    }

    return { status: 200, body: { order: sanitizeOrderForResponse(order) } };
  } catch {
    return { status: 500, body: { message: "Could not load order details" } };
  }
}

export async function cancelMyOrder({ user, orderId, reason }) {
  try {
    if (user?.role === "admin") {
      return {
        status: 403,
        body: { message: "Use the admin orders dashboard to cancel orders" },
      };
    }

    if (!isObjectId(orderId)) {
      return { status: 400, body: { message: "Invalid order ID" } };
    }

    const cleanReason = reason || "";
    const result = await cancelOrderWithStockRestore({
      orderId,
      actorId: user._id,
      actorRole: "user",
      reason: cleanReason,
    });

    if (!result.alreadyCancelled && result.order) {
      await emitAdminOrderEvent({ type: "order_cancelled", order: result.order, reason: cleanReason });
      await notifyCustomerOrderEvent({ type: "Cancelled", order: result.order, reason: cleanReason });
    }

    const walletRefunded = Number(result.order?.walletRefundedTotal || 0);
    return {
      status: 200,
      body: {
        message: result.alreadyCancelled
          ? "Order is already cancelled"
          : walletRefunded > 0
            ? `Order cancelled and ₹${walletRefunded.toFixed(2)} refunded to your GreenLeaf Wallet`
            : "Order cancelled successfully",
        ...result,
      },
    };
  } catch (err) {
    return mapOrderErrorResult(err, "Could not cancel order");
  }
}

export async function requestOrderReturn({ user, orderId, body }) {
  try {
    if (user?.role === "admin") {
      return {
        status: 403,
        body: { message: "Administrators cannot request order returns" },
      };
    }

    if (!isObjectId(orderId)) {
      return { status: 400, body: { message: "Invalid order ID" } };
    }

    const reason = queryText(body?.reason);
    if (!reason || reason.length < 5 || reason.length > 500) {
      return {
        status: 400,
        body: { message: "Please provide a return reason (between 5 and 500 characters)" },
      };
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return { status: 404, body: { message: "Order not found" } };
    }
    if (!order.user.equals(user._id)) {
      return { status: 403, body: { message: "You are not authorized to return this order" } };
    }
    if (order.status !== "Delivered") {
      return { status: 409, body: { message: "Only delivered orders are eligible for return" } };
    }
    if (order.returnRequest?.status === "requested") {
      return {
        status: 409,
        body: { message: "A return request is already awaiting review for this order" },
      };
    }

    if (
      order.returnHistory?.some(
        (request) =>
          request.status === "approved" &&
          ["pending", "processing", "failed", "manual"].includes(request.refundStatus)
      )
    ) {
      return { status: 409, body: { message: "Please wait until the previous refund is completed" } };
    }

    let items;
    try {
      const selected =
        body?.items ??
        order.items
          .map((item, itemIndex) => ({ itemIndex, quantity: activeItemQuantity(item) }))
          .filter((entry) => entry.quantity > 0);
      items = validateReturnItems(order, selected);
    } catch (error) {
      return { status: 400, body: { message: error.message } };
    }

    if (
      order.returnRequest?.status === "rejected" &&
      !order.returnHistory?.some(
        (request) => String(request.requestId) === String(order.returnRequest.requestId)
      )
    ) {
      order.returnHistory.push(order.returnRequest.toObject());
    }
    order.returnRequest = {
      status: "requested",
      reason,
      requestedAt: new Date(),
      items,
      refundAmount: returnRefundAmount(order, items),
    };
    order.history.push({
      event: "return_requested",
      details: `Return requested by customer: ${reason}`,
      actor: user._id,
      actorRole: "user",
    });

    await order.save();

    const sanitizedOrder = sanitizeOrderForResponse(order);
    await emitAdminOrderEvent({ type: "return_requested", order: sanitizedOrder, reason });

    return {
      status: 200,
      body: {
        message: "Return request submitted for admin review",
        order: sanitizedOrder,
      },
    };
  } catch (err) {
    return mapOrderErrorResult(err, "Could not submit return request");
  }
}

export async function generateOrderInvoice({ user, orderId }) {
  try {
    if (!isObjectId(orderId)) {
      return { status: 400, body: { message: "Invalid order ID" } };
    }

    const order = await Order.findById(orderId).lean();
    if (!order) {
      return { status: 404, body: { message: "Order not found" } };
    }

    const isOwner = String(order.user) === String(user._id);
    if (!isOwner && user.role !== "admin") {
      return {
        status: 403,
        body: { message: "You are not authorized to download this invoice" },
      };
    }

    const pdfBuffer = await buildInvoicePdfBuffer(order);
    return {
      status: 200,
      buffer: pdfBuffer,
      filename: `GreenLeaf-Invoice-${order.number}.pdf`,
    };
  } catch {
    return { status: 500, body: { message: "Could not generate PDF invoice" } };
  }
}
