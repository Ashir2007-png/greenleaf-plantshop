import mongoose from "mongoose";
import Order from "../models/Order.js";
import Product from "../models/Product.js";
import Coupon from "../models/Coupon.js";
import { OrderError } from "../utils/razorpay.js";
import { isObjectId } from "../utils/catalog.js";
import { creditWallet, getOrCreateWallet } from "./walletService.js";
import { sanitizeOrderForResponse } from "./orderService.js";
import { activeItemQuantity } from "../utils/returnItems.js";
import { invalidateCatalogCache } from "./catalogCache.js";
import { broadcastOrderChange, emitAdminOrderEvent } from "../utils/orderEvents.js";
import { notifyCustomerOrderEvent } from "../utils/orderNotifications.js";
import { allocateOrderAmount, weightOrderItems } from "../utils/orderItemAmounts.js";

function toPaise(value) {
  return Math.max(0, Math.round((Number(value) || 0) * 100));
}

function fromPaise(paise) {
  return Math.round(Number(paise) || 0) / 100;
}

function ensureOriginalSnapshots(order) {
  if (order.originalTotal == null) {
    order.originalSubtotal = Number(order.subtotal || 0);
    order.originalDiscount = Number(order.discount || 0);
    order.originalShipping = Number(order.shipping || 0);
    order.originalTax = Number(order.tax || 0);
    order.originalTotal = Number(order.total || 0);
  }
}

export async function cancelOrderItem({
  orderId,
  itemId,
  quantity = null,
  expectedCancelledQuantity = null,
  actorId,
  actorRole = "user",
  reason = "",
  idempotencyKey = "",
}) {
  if (!isObjectId(orderId) || !isObjectId(itemId)) {
    throw new OrderError(400, "Invalid order or order item ID");
  }

  let requestedQuantity = null;
  if (
    expectedCancelledQuantity != null &&
    (!Number.isInteger(expectedCancelledQuantity) || expectedCancelledQuantity < 0)
  ) {
    throw new OrderError(400, "Expected cancelled quantity must be a non-negative whole number");
  }
  if (quantity !== null && quantity !== undefined && quantity !== "") {
    const parsedQty = Number(quantity);
    if (!Number.isInteger(parsedQty) || parsedQty < 1) {
      throw new OrderError(400, "Cancellation quantity must be a positive whole number");
    }
    requestedQuantity = parsedQty;
  }

  const cleanReason =
    typeof reason === "string"
      ? reason.trim().slice(0, 300)
      : "";

  const cleanHeaderKey =
    typeof idempotencyKey === "string" && idempotencyKey.trim()
      ? idempotencyKey.trim().slice(0, 120)
      : "";

  const scopedIdempotencyKey = cleanHeaderKey
    ? `item-cancel:${orderId}:${itemId}:${cleanHeaderKey}`
    : "";

  const session = await mongoose.startSession();
  let updatedOrder = null;
  let walletSnapshot = null;
  let refundedAmount = 0;
  let refundDestination = "none";
  let stockRestored = 0;
  let idempotent = false;
  let orderCancelled = false;

  try {
    await session.withTransaction(async () => {
      updatedOrder = null;
      walletSnapshot = null;
      refundedAmount = 0;
      refundDestination = "none";
      stockRestored = 0;
      idempotent = false;
      orderCancelled = false;

      const order = await Order.findById(orderId).select("+stockHeld").session(session);
      if (!order) {
        throw new OrderError(404, "Order not found");
      }

      if (actorRole === "user" && !order.user.equals(actorId)) {
        throw new OrderError(403, "You are not authorized to cancel items in this order");
      }

      if (scopedIdempotencyKey) {
        const existingEntry = (order.refundLedger || []).find(
          (entry) => entry.idempotencyKey === scopedIdempotencyKey
        );
        if (existingEntry) {
          updatedOrder = order;
          refundedAmount = Number(existingEntry.amount || 0);
          refundDestination = existingEntry.destination || "none";
          idempotent = true;
          orderCancelled = order.status === "Cancelled";
          walletSnapshot = await getOrCreateWallet(order.user, session);
          return;
        }
      }

      if (!["Pending", "Confirmed"].includes(order.status)) {
        throw new OrderError(
          409,
          `Orders with status "${order.status}" cannot have items cancelled`
        );
      }

      const targetIndex = order.items.findIndex((item) => String(item._id) === String(itemId));
      if (targetIndex === -1) {
        throw new OrderError(404, "Order item not found");
      }

      const targetItem = order.items[targetIndex];
      const prevCancelledQty = Number(targetItem.cancelledQuantity || 0);
      if (expectedCancelledQuantity != null && expectedCancelledQuantity !== prevCancelledQty) {
        throw new OrderError(409, "The cancelled quantity changed. Refresh this order before trying again");
      }
      const remainingQty = activeItemQuantity(targetItem);
      if (targetItem.status === "cancelled" || remainingQty <= 0) {
        throw new OrderError(409, "This item has already been cancelled");
      }

      const cancelQty = requestedQuantity === null ? remainingQty : requestedQuantity;
      if (cancelQty > remainingQty) {
        throw new OrderError(
          409,
          `Cannot cancel ${cancelQty} unit(s); only ${remainingQty} active unit(s) remain`
        );
      }

      ensureOriginalSnapshots(order);
      const preCancelTotalPaise = toPaise(order.total);

      const origDiscP = toPaise(order.originalDiscount);
      const origShipP = toPaise(order.originalShipping);
      const origTotalP = toPaise(order.originalTotal);
      const nonShipTotalP = Math.max(0, origTotalP - origShipP);

      const { lines, totalWeight } = weightOrderItems(order.items);
      const sliceNonShipP = allocateOrderAmount(
        nonShipTotalP, lines[targetIndex], prevCancelledQty, cancelQty, totalWeight
      );

      const now = new Date();
      targetItem.cancelledQuantity = prevCancelledQty + cancelQty;
      const newRemainingQty = activeItemQuantity(targetItem);
      targetItem.status = newRemainingQty === 0 ? "cancelled" : "active";
      targetItem.cancelledAt = now;
      if (cleanReason) {
        targetItem.cancellationReason = cleanReason;
      }

      const remainingActiveUnits = order.items.reduce(
        (sum, item) => sum + activeItemQuantity(item),
        0
      );
      const isFinalActiveCancellation = remainingActiveUnits === 0;

      let cumCancelledNonShipP = 0;
      let cumCancelledDiscP = 0;
      let activeSubP = 0;
      for (let idx = 0; idx < order.items.length; idx += 1) {
        const it = order.items[idx];
        const qty = Number(it.quantity || 0);
        const cancelledQty = Number(it.cancelledQuantity || 0);
        const activeQty = Math.max(0, qty - cancelledQty);
        activeSubP += toPaise(it.unitAmount) * activeQty;
        cumCancelledNonShipP += allocateOrderAmount(nonShipTotalP, lines[idx], 0, cancelledQty, totalWeight);
        cumCancelledDiscP += allocateOrderAmount(origDiscP, lines[idx], 0, cancelledQty, totalWeight);
      }

      if (isFinalActiveCancellation) {
        order.subtotal = 0;
        order.discount = 0;
        order.shipping = 0;
        order.tax = 0;
        order.total = 0;
      } else {
        const activeNonShipP = Math.max(0, nonShipTotalP - cumCancelledNonShipP);
        const activeDiscP = Math.min(activeSubP, Math.max(0, origDiscP - cumCancelledDiscP));
        const activeDiscountedSubP = Math.max(0, activeSubP - activeDiscP);
        const activeTaxP = Math.max(0, activeNonShipP - activeDiscountedSubP);
        order.subtotal = fromPaise(activeSubP);
        order.discount = fromPaise(activeDiscP);
        order.shipping = fromPaise(origShipP);
        order.tax = fromPaise(activeTaxP);
        order.total = fromPaise(activeNonShipP + origShipP);
      }

      if (order.stockHeld === true) {
        const prodUpdate = await Product.updateOne(
          { _id: targetItem.product },
          { $inc: { stock: cancelQty, __v: 1 } },
          { session }
        );
        if (prodUpdate.modifiedCount !== 1) {
          throw new OrderError(409, "The product inventory could not be restored. Contact support");
        }
        stockRestored = cancelQty;
        order.history.push({
          event: "stock_restored",
          details: `Restored ${cancelQty} unit(s) of ${targetItem.name} to inventory`,
          actor: actorId,
          actorRole: "system",
        });
      }

      const isPaid = order.payment?.status === "paid";
      const alreadyRefundedP =
        toPaise(order.walletRefundedTotal || 0) +
        toPaise(order.payment?.refundedAmount || 0);

      let refundPaise = 0;
      if (isPaid) {
        const rawSliceRefundP = isFinalActiveCancellation
          ? sliceNonShipP + origShipP
          : sliceNonShipP;
        const capturedP = toPaise(order.payment?.capturedAmount || 0);
        const paidCeilingP =
          capturedP > 0
            ? capturedP
            : Math.min(origTotalP, preCancelTotalPaise + alreadyRefundedP);
        const maxRemainingRefundableP = Math.max(0, paidCeilingP - alreadyRefundedP);
        if (isFinalActiveCancellation && maxRemainingRefundableP > rawSliceRefundP && totalWeight > 0) {
          refundPaise = maxRemainingRefundableP;
        } else {
          refundPaise = Math.min(rawSliceRefundP, maxRemainingRefundableP);
        }
      }

      const durableKey =
        scopedIdempotencyKey ||
        `item-cancel:${order._id}:${targetItem._id}:qty:${targetItem.cancelledQuantity}`;

      targetItem.refundIdempotencyKey = durableKey;

      if (isPaid && refundPaise > 0) {
        refundedAmount = fromPaise(refundPaise);
        refundDestination = "wallet";
        walletSnapshot = await creditWallet({
          userId: order.user,
          amount: refundedAmount,
          source: "refund",
          description: `Refund for cancelled item "${targetItem.name}" (x${cancelQty}) in order #${order.number}`,
          orderId: order._id,
          idempotencyKey: durableKey,
          session,
        });
        const walletTx = walletSnapshot?.transactions?.find(
          (tx) => tx.idempotencyKey === durableKey
        );

        targetItem.refundAmount = fromPaise(toPaise(targetItem.refundAmount || 0) + refundPaise);
        targetItem.refundDestination = "wallet";
        targetItem.refundStatus = "credited";
        if (walletTx?._id) {
          targetItem.refundTransactionId = walletTx._id;
        }

        order.walletRefundedTotal = fromPaise(toPaise(order.walletRefundedTotal || 0) + refundPaise);
        order.refundedAmount = fromPaise(toPaise(order.refundedAmount || 0) + refundPaise);
        order.refundLedger.push({
          kind: "item_cancel",
          itemId: targetItem._id,
          quantity: cancelQty,
          amount: refundedAmount,
          destination: "wallet",
          idempotencyKey: durableKey,
          walletTransactionId: walletTx?._id || null,
          reason: cleanReason,
        });
        order.history.push({
          event: "wallet_refunded",
          details: `₹${refundedAmount.toFixed(2)} refunded to GreenLeaf Wallet for cancelled item "${targetItem.name}" (x${cancelQty})`,
          actor: actorId,
          actorRole,
        });
      } else {
        if (!targetItem.refundAmount) targetItem.refundStatus = "not_applicable";
        order.refundLedger.push({
          kind: "item_cancel",
          itemId: targetItem._id,
          quantity: cancelQty,
          amount: 0,
          destination: "none",
          idempotencyKey: durableKey,
          reason: cleanReason,
        });
        walletSnapshot = await getOrCreateWallet(order.user, session);
      }

      if (
        !isPaid &&
        order.payment?.method === "razorpay" &&
        order.payment?.gatewayOrderId
      ) {
        const oldGatewayOrderId = order.payment.gatewayOrderId;
        if (!Array.isArray(order.payment.previousGatewayOrderIds)) {
          order.payment.previousGatewayOrderIds = [];
        }
        if (!order.payment.previousGatewayOrderIds.includes(oldGatewayOrderId)) {
          order.payment.previousGatewayOrderIds.push(oldGatewayOrderId);
        }
        if (!Array.isArray(order.payment.previousGatewayOrders)) {
          order.payment.previousGatewayOrders = [];
        }
        if (!order.payment.previousGatewayOrders.some((e) => e.gatewayOrderId === oldGatewayOrderId)) {
          order.payment.previousGatewayOrders.push({
            gatewayOrderId: oldGatewayOrderId,
            amountPaise: order.payment.gatewayOrderAmountPaise ?? preCancelTotalPaise,
          });
        }
        order.payment.gatewayOrderId = undefined;
        order.payment.gatewayOrderAmountPaise = undefined;
      }

      if (isFinalActiveCancellation) {
        order.status = "Cancelled";
        order.stockHeld = false;
        order.cancelledAt = now;
        order.cancellationReason =
          cleanReason || `All items cancelled (${targetItem.name})`;
        orderCancelled = true;

        if (isPaid) {
          order.payment.status = "refunded";
          order.payment.refundStatus = "processed";
        } else {
          order.payment.status = "void";
        }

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

        order.history.push({
          event: "order_cancelled",
          details: cleanReason
            ? `Order cancelled after cancelling final remaining active item "${targetItem.name}" (${cleanReason})`
            : `Order cancelled after cancelling final remaining active item "${targetItem.name}"`,
          actor: actorId,
          actorRole,
        });
      } else {
        order.history.push({
          event: "item_cancelled",
          details: cleanReason
            ? `Cancelled "${targetItem.name}" (x${cancelQty}): ${cleanReason}`
            : `Cancelled "${targetItem.name}" (x${cancelQty})`,
          actor: actorId,
          actorRole,
        });
      }

      await order.save({ session });
      updatedOrder = order;
    });
  } finally {
    await session.endSession();
  }

  if (stockRestored > 0) {
    invalidateCatalogCache();
  }

  const sanitizedOrder = sanitizeOrderForResponse(updatedOrder);
  if (!idempotent && sanitizedOrder) {
    broadcastOrderChange(sanitizedOrder.user);
    await emitAdminOrderEvent({
      type: orderCancelled ? "order_cancelled" : "item_cancelled",
      order: sanitizedOrder,
      reason: cleanReason,
    });
    if (orderCancelled) {
      await notifyCustomerOrderEvent({
        type: "Cancelled",
        order: sanitizedOrder,
        reason: cleanReason,
      });
    }
  }

  return {
    order: sanitizedOrder,
    refundedAmount,
    refundDestination,
    stockRestored,
    idempotent,
    orderCancelled,
    wallet: walletSnapshot
      ? {
          balance: Math.round((Number(walletSnapshot.balance) || 0) * 100) / 100,
          currency: walletSnapshot.currency || "INR",
          transactions: walletSnapshot.transactions || [],
        }
      : null,
  };
}

export async function handleCancelOrderItemRequest({
  orderId,
  itemId,
  quantity,
  expectedCancelledQuantity,
  actorId,
  actorRole = "user",
  userRole = "",
  reason = "",
  idempotencyKey = "",
}) {
  if (actorRole === "user" && userRole === "admin") {
    return {
      status: 403,
      body: { message: "Use the admin orders dashboard to cancel order items" },
    };
  }
  try {
    const result = await cancelOrderItem({
      orderId,
      itemId,
      quantity,
      expectedCancelledQuantity,
      actorId,
      actorRole,
      reason,
      idempotencyKey,
    });

    const msg = result.idempotent
      ? "Item cancellation already processed"
      : result.refundedAmount > 0
        ? `Item cancelled and ₹${result.refundedAmount.toFixed(2)} refunded to your GreenLeaf Wallet`
        : result.orderCancelled
          ? "Final item cancelled and order marked Cancelled"
          : "Order item cancelled successfully";

    return {
      status: 200,
      body: {
        message: msg,
        ...result,
      },
    };
  } catch (err) {
    if (err instanceof OrderError) {
      return { status: err.status, body: { message: err.message } };
    }
    if (err?.name === "VersionError" || err?.code === 11000) {
      return {
        status: 409,
        body: {
          message: "Concurrent update detected on this order. Please refresh and try again.",
        },
      };
    }
    return { status: 500, body: { message: "Could not cancel order item" } };
  }
}
