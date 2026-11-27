import { createHmac, timingSafeEqual } from "node:crypto";

export class OrderError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function razorpayAvailable() {
  return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

export function razorpayWebhookAvailable() {
  return Boolean(process.env.RAZORPAY_WEBHOOK_SECRET);
}

export function validSignature(payload, signature, secret) {
  if (!secret || typeof signature !== "string" || !/^[a-f0-9]{64}$/i.test(signature)) {
    return false;
  }
  const expected = createHmac("sha256", secret).update(payload).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

export function verifyRazorpayPaymentSignature({ orderId, paymentId, signature }) {
  return validSignature(`${orderId}|${paymentId}`, signature, process.env.RAZORPAY_KEY_SECRET);
}

export async function razorpay(path, { body, idempotencyKey } = {}) {
  if (!razorpayAvailable()) {
    throw new OrderError(503, "Online payments are temporarily unavailable");
  }
  const credentials = Buffer.from(
    `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`
  ).toString("base64");
  let response;
  try {
    response = await fetch(`https://api.razorpay.com/v1/${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: `Basic ${credentials}`,
        "Content-Type": "application/json",
        ...(idempotencyKey && { "X-Refund-Idempotency": idempotencyKey }),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new OrderError(502, "Razorpay did not respond. Try again shortly.");
  }
  if (!response.ok) {
    let reason = "Razorpay could not complete the request. Try again shortly.";
    try {
      const errData = await response.json();
      if (errData?.error?.description) {
        reason = errData.error.description;
      }
    } catch {}
    throw new OrderError(502, reason);
  }
  return response.json();
}
