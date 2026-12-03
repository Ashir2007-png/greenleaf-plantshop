import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import Order, { nextFulfillmentStatus } from "../models/Order.js";
import Product from "../models/Product.js";
import Cart from "../models/Cart.js";
import Address from "../models/Address.js";
import { readCheckoutCart } from "../controllers/cartController.js";
import { invalidateCatalogCache } from "../controllers/productController.js";
import {
  applyOfferToProduct,
  calculateOrderBreakdown,
  effectivePrice,
  FREE_SHIPPING_THRESHOLD,
  isObjectId,
  isProductVisible,
  MAX_QUANTITY_PER_ITEM,
  numericValue,
  STANDARD_SHIPPING_FEE,
} from "./catalog.js";
import { getBestActiveOfferForProduct } from "../controllers/offerController.js";
import { OrderError, razorpay, razorpayAvailable } from "./razorpay.js";
import Coupon from "../models/Coupon.js";
import { debitWallet, creditWallet } from "./walletService.js";
import { returnedQuantities, validateReturnItems, returnRefundAmount } from "./returnItems.js";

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

function sanitizeOrderForResponse(orderDoc) {
  if (!orderDoc) return null;
  const obj = typeof orderDoc.toObject === "function" ? orderDoc.toObject() : { ...orderDoc };
  delete obj.stockHeld;
  delete obj.checkoutKey;
  if (obj.payment) {
    delete obj.payment.gatewaySignature;
    delete obj.payment.initializingUntil;
  }
  return obj;
}

export async function processRazorpayRefund(orderId, actorId, actorRole = "system") {
  const order = await Order.findById(orderId);
  if (order?.returnRequest?.status === "approved" && order.returnRequest.items?.length && order.returnRequest.refundStatus && order.payment?.method === "razorpay") {
    return processReturnRazorpayRefund(orderId, actorId, actorRole);
  }
  if (!order || order.payment?.method !== "razorpay" || order.payment?.status !== "paid") {
    return order;
  }
  if (order.total <= 0) {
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
          amount: Math.round(order.total * 100),
          notes: { orderNumber: order.number },
        },
        idempotencyKey,
      });
    if (refund.payment_id !== order.payment.gatewayPaymentId || refund.amount !== Math.round(order.total * 100)) {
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
  const order = await Order.findOne({ "payment.method": "razorpay", "payment.gatewayPaymentId": refund.payment_id });
  if (!order) return null;
  const returnId = refund.notes?.returnRequestId;
  const matchingReturn = order.returnHistory?.find((entry) => entry.status === "approved" && (
    (entry.gatewayRefundId && entry.gatewayRefundId === refund.id) ||
    (returnId && String(entry.requestId) === String(returnId) && Number(refund.notes?.returnAttempt || 0) === (entry.refundAttempt || 0))
  ));
  if (matchingReturn) return reconcileReturnRazorpayRefund(order, matchingReturn, refund, actorId, actorRole);
  if (returnId || order.returnHistory?.some((entry) => entry.status === "approved" && entry.items?.length)) return order;
  if (refund.amount !== Math.round(order.total * 100) ||
      !["Cancelled", "Returned"].includes(order.status) || !order.payment.refundStatus ||
      (order.payment.gatewayRefundId && order.payment.gatewayRefundId !== refund.id && order.payment.refundStatus !== "failed")) return order;

  const allowed = ["pending", "processing", "failed", "manual"];
  const incFields = {
    __v: 1,
    ...(status === "failed" && order.payment.refundStatus !== "failed" ? { "payment.refundAttempt": 1 } : {}),
  };

  const updated = await Order.findOneAndUpdate({
    _id: order._id,
    "payment.refundStatus": { $in: allowed },
    $or: [
      { "payment.refundStatus": { $ne: status } },
      { "payment.gatewayRefundId": { $ne: refund.id } },
    ],
  }, {
    $set: {
      "payment.gatewayRefundId": refund.id,
      "payment.refundStatus": status,
      ...(status === "processed" && { "payment.status": "refunded" }),
    },
    $inc: incFields,
    $push: { history: { event: `refund_${status}`, details: `Razorpay refund ${refund.id} (${status})`, actor: actorId, actorRole } },
  }, { returnDocument: "after" });
  return updated ?? Order.findById(order._id);
}

async function reconcileReturnRazorpayRefund(order, entry, refund, actorId, actorRole) {
  const status = { pending: "processing", processed: "processed", failed: "failed" }[refund?.status];
  if (!status || refund.payment_id !== order.payment.gatewayPaymentId || refund.amount !== Math.round(entry.refundAmount * 100)) return order;
  if (entry.gatewayRefundId && entry.gatewayRefundId !== refund.id) return order;
  const allowed = status === "processed" ? ["pending", "processing", "failed", "manual"] : status === "failed" ? ["pending", "processing", "manual"] : ["pending", "processing", "manual"];
  const update = {
    $set: {
      "returnRequest.gatewayRefundId": refund.id,
      "returnRequest.refundStatus": status,
      "returnHistory.$[request].gatewayRefundId": refund.id,
      "returnHistory.$[request].refundStatus": status,
      "payment.refundStatus": status,
      ...(status === "processed" && order.status === "Returned" ? { "payment.status": "refunded" } : {}),
    },
    $inc: { __v: 1 },
    $push: { history: { event: `refund_${status}`, details: `Razorpay refund ${refund.id} (${status})`, actor: actorId, actorRole } },
  };
  const updated = await Order.findOneAndUpdate({
    _id: order._id,
    "returnRequest.requestId": entry.requestId,
    "returnRequest.refundStatus": { $in: allowed },
    $or: [{ "returnRequest.gatewayRefundId": { $exists: false } }, { "returnRequest.gatewayRefundId": refund.id }],
  }, update, { arrayFilters: [{ "request.requestId": entry.requestId }], returnDocument: "after" });
  return updated || Order.findById(order._id);
}

export async function processReturnRazorpayRefund(orderId, actorId, actorRole = "system") {
  let order = await Order.findById(orderId);
  let request = order?.returnRequest;
  if (!request || request.status !== "approved" || order.payment.method !== "razorpay" || request.refundStatus === "processed") return order;
  let entry = order.returnHistory.find((item) => String(item.requestId) === String(request.requestId));
  if (!entry) return order;
  if (!order.payment.gatewayPaymentId || !razorpayAvailable()) {
    await Order.updateOne({ _id: order._id, "returnRequest.requestId": request.requestId, "returnRequest.refundStatus": { $in: ["pending", "manual"] } }, {
      $set: { "returnRequest.refundStatus": "manual", "returnHistory.$[request].refundStatus": "manual", "payment.refundStatus": "manual" },
      $inc: { __v: 1 },
    }, { arrayFilters: [{ "request.requestId": request.requestId }] });
    return Order.findById(orderId);
  }
  if (request.refundStatus === "failed" && request.gatewayRefundId) {
    const claimed = await Order.findOneAndUpdate({ _id: order._id, "returnRequest.requestId": request.requestId, "returnRequest.refundStatus": "failed", "returnRequest.gatewayRefundId": request.gatewayRefundId }, {
      $set: { "returnRequest.refundStatus": "pending", "returnHistory.$[request].refundStatus": "pending", "payment.refundStatus": "pending" },
      $unset: { "returnRequest.gatewayRefundId": "", "returnHistory.$[request].gatewayRefundId": "" },
      $inc: { "returnRequest.refundAttempt": 1, "returnHistory.$[request].refundAttempt": 1, __v: 1 },
    }, { arrayFilters: [{ "request.requestId": request.requestId }], returnDocument: "after" });
    if (!claimed) return Order.findById(orderId);
    order = claimed;
    request = order.returnRequest;
    entry = order.returnHistory.find((item) => String(item.requestId) === String(request.requestId));
  }
  try {
    const refund = request.gatewayRefundId
      ? await razorpay(`refunds/${request.gatewayRefundId}`)
      : await razorpay(`payments/${order.payment.gatewayPaymentId}/refund`, {
        body: { amount: Math.round(request.refundAmount * 100), notes: { orderNumber: order.number, returnRequestId: String(request.requestId), returnAttempt: String(request.refundAttempt || 0) } },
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
  const cleanAddressId = typeof addressId === "string" ? addressId : String(addressId?._id || addressId || "");
  if (!isObjectId(cleanAddressId)) {
    throw new OrderError(400, "Select a valid delivery address");
  }
  if (!["cod", "razorpay", "wallet"].includes(paymentMethod)) {
    throw new OrderError(400, "Select a valid payment method (COD, Razorpay, or Wallet)");
  }
  if (typeof checkoutKey !== "string" || checkoutKey.trim().length < 8 || checkoutKey.trim().length > 120) {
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
      razorpay: preExisting.payment.method === "razorpay" && preExisting.status === "Pending"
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
      const existingInTx = await Order.findOne({ user: user._id, checkoutKey: cleanKey }).session(session);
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
        if (Math.round(totals.subtotal * 100) < Math.round((Number(foundCoupon.minOrderAmount) || 0) * 100)) {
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
      const orderItems = totals.items.map((entry) => ({
        product: entry.product._id,
        name: entry.product.name,
        image: entry.product.images?.[0] || "",
        quantity: entry.quantity,
        unitAmount: entry.product.effectivePrice,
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
            status: isConfirmedImmediately ? "Confirmed" : "Pending",
            stockHeld: isConfirmedImmediately,
            payment: {
              method: paymentMethod,
              status: (isWallet || isZeroPayable) ? "paid" : isCod ? "unpaid" : "pending",
              ...((isWallet || isZeroPayable) ? { paidAt: new Date() } : {}),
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
          { $pull: { items: { product: { $in: orderItems.map((item) => item.product) } } }, $inc: { __v: 1 } },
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
                  stock: { $gte: item.quantity },
                },
                { $inc: { stock: -item.quantity, __v: 1 } },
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
        amount: Math.round(order.total * 100),
        currency: "INR",
      },
    };
  }

  const now = new Date();
  const lease = new Date(now.getTime() + 30000);
  const claim = await Order.updateOne({
    _id: order._id, status: "Pending", "payment.gatewayOrderId": { $exists: false },
    $or: [{ "payment.initializingUntil": { $exists: false } }, { "payment.initializingUntil": { $lte: now } }],
  }, { $set: { "payment.initializingUntil": lease } });
  if (claim.modifiedCount !== 1) {
    const latest = await Order.findById(order._id);
    if (latest?.status === "Pending" && latest.payment.gatewayOrderId) {
      return ensureGatewayOrderOnPendingOrder(latest, wasIdempotent);
    }
    return { order: sanitizeOrderForResponse(latest), idempotent: wasIdempotent, razorpay: null, processing: true };
  }

  const claimFilter = { _id: order._id, status: "Pending", "payment.initializingUntil": lease };
  try {
    const rzpOrder = await razorpay("orders", {
      body: {
        amount: Math.round(order.total * 100),
        currency: "INR",
        receipt: order.number,
        notes: {
          orderId: String(order._id),
          orderNumber: order.number,
        },
      },
    });
    if (!/^order_[a-z0-9]+$/i.test(rzpOrder.id) || rzpOrder.amount !== Math.round(order.total * 100) || rzpOrder.currency !== "INR") {
      throw new OrderError(502, "Unexpected payment order details from Razorpay");
    }
    const saved = await Order.findOneAndUpdate(claimFilter, {
      $set: { "payment.gatewayOrderId": rzpOrder.id, "payment.status": "pending" },
      $unset: { "payment.initializingUntil": 1 },
      $inc: { __v: 1 },
      $push: { history: { event: "payment_initiated", details: `Razorpay order ${rzpOrder.id} created` } },
    }, { returnDocument: "after" });
    if (!saved) {
      return { order: sanitizeOrderForResponse(await Order.findById(order._id)), idempotent: wasIdempotent, razorpay: null, processing: true };
    }

    return {
      order: sanitizeOrderForResponse(saved),
      idempotent: wasIdempotent,
      razorpay: {
        keyId: process.env.RAZORPAY_KEY_ID,
        orderId: rzpOrder.id,
        amount: Math.round(order.total * 100),
        currency: "INR",
      },
    };
  } catch (err) {
    const failed = await Order.findOneAndUpdate(claimFilter, {
      $set: { "payment.status": "failed", "payment.lastFailureReason": err.message },
      $unset: { "payment.initializingUntil": 1 },
      $inc: { __v: 1 },
      $push: { history: { event: "payment_initiation_failed", details: err.message } },
    }, { returnDocument: "after" });
    return {
      order: sanitizeOrderForResponse(failed ?? await Order.findById(order._id)),
      idempotent: wasIdempotent,
      razorpay: null,
      paymentInitError: err.message,
    };
  }
}

export async function confirmPaidOrder({
  orderId,
  paymentId,
  signature = null,
  actorId = null,
  actorRole = "user",
  source = "verify",
}) {
  const session = await mongoose.startSession();
  let finalOrder = null;
  let alreadyProcessed = false;
  let stockChanged = false;
  let stockConflictName = null;
  let couponConflictCode = null;
  let refundLatePayment = false;

  try {
    await session.withTransaction(async () => {
      refundLatePayment = false;
      stockChanged = false;
      alreadyProcessed = false;
      const order = await Order.findById(orderId).select("+stockHeld").session(session);
      if (!order) {
        throw new OrderError(404, "Order not found");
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
              stock: { $gte: item.quantity },
            },
            { $inc: { stock: -item.quantity, __v: 1 } },
            { session }
          );
          if (stockUpdate.modifiedCount !== 1) {
            throw new StockConflictError(item.name);
          }
        }
        stockChanged = true;
      }

      order.status = "Confirmed";
      order.stockHeld = true;
      order.payment.status = "paid";
      order.payment.gatewayPaymentId = paymentId;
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
        needsRefund = ["pending", "processing", "failed", "manual"].includes(order.payment.refundStatus);
        return;
      }

      if (!["Pending", "Confirmed"].includes(order.status)) {
        throw new OrderError(409, `Orders with status "${order.status}" cannot be cancelled`);
      }

      if (order.stockHeld === true) {
        for (const item of order.items) {
          await Product.updateOne(
            { _id: item.product },
            { $inc: { stock: item.quantity, __v: 1 } },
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

      order.status = "Cancelled";
      order.cancelledAt = new Date();
      order.cancellationReason = cleanReason || (actorRole === "admin" ? "Cancelled by administrator" : "Cancelled by customer");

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

      if (order.total <= 0) {
        order.payment.status = "refunded";
        order.payment.refundStatus = "processed";
        order.history.push({
          event: "refund_processed",
          details: "No payment refund required for ₹0 zero-payable order",
          actor: actorId,
          actorRole,
        });
      } else if (order.payment.method === "wallet" && order.payment.status === "paid") {
        await creditWallet({
          userId: order.user,
          amount: order.total,
          source: "refund",
          description: `Refund for cancelled order #${order.number}`,
          orderId: order._id,
          session,
        });
        order.payment.status = "refunded";
        order.payment.refundStatus = "processed";
        order.history.push({
          event: "wallet_refunded",
          details: `₹${order.total.toFixed(2)} refunded directly to GreenLeaf Wallet`,
          actor: actorId,
          actorRole,
        });
      } else if (order.payment.method === "razorpay" && order.payment.status === "paid") {
        order.payment.refundStatus = "pending";
        needsRefund = true;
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

      if (order.returnRequest?.status === "approved" && (!allowDirectReturn || order.status === "Returned")) {
        updatedOrder = order;
        alreadyProcessed = true;
        needsOnlineRefund = ["pending", "processing", "failed", "manual"].includes(order.returnRequest.refundStatus);
        return;
      }

      if (order.status !== "Delivered") {
        throw new OrderError(409, "Only delivered orders can be returned");
      }

      if (order.returnRequest?.status !== "requested") {
        if (allowDirectReturn) {
          if (order.returnHistory.some((r) => r.status === "approved" && ["pending", "processing", "failed", "manual"].includes(r.refundStatus))) {
            throw new OrderError(409, "The previous refund must be completed first");
          }
          const returned = returnedQuantities(order);
          const items = order.items.map((item, itemIndex) => ({ itemIndex, quantity: item.quantity - returned[itemIndex] })).filter((item) => item.quantity > 0);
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
        : validateReturnItems(order, order.items.map((item, itemIndex) => ({ itemIndex, quantity: item.quantity })));
      const refundAmount = returnRefundAmount(order, selected);
      {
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
      }

      const previous = returnedQuantities(order);
      const selectedMap = new Map(selected.map((item) => [item.itemIndex, item.quantity]));
      const fullyReturned = order.items.every((item, index) => previous[index] + (selectedMap.get(index) || 0) === item.quantity);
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
          order.history.push({
            event: "refund_processed",
            details: "No payment refund required for ₹0 zero-payable order",
            actor: adminId,
            actorRole: "admin",
          });
        } else if (order.payment.method === "wallet" || order.payment.method === "cod") {
          await creditWallet({
            userId: order.user,
            amount: refundAmount,
            source: "refund",
            description: `Refund for returned order #${order.number}`,
            orderId: order._id,
            session,
          });
          if (fullyReturned) order.payment.status = "refunded";
          order.payment.refundStatus = "processed";
          order.returnRequest.refundStatus = "processed";
          order.history.push({
            event: "wallet_refunded",
            details: `₹${refundAmount.toFixed(2)} refunded directly to GreenLeaf Wallet`,
            actor: adminId,
            actorRole: "admin",
          });
        } else if (order.payment.method === "razorpay") {
          order.payment.refundStatus = "pending";
          order.returnRequest.refundStatus = "pending";
          needsOnlineRefund = true;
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

export { sanitizeOrderForResponse };
