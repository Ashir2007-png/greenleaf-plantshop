export function loadRazorpayScript() {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);

  return new Promise((resolve) => {
    const existing = document.querySelector('script[src*="checkout.razorpay.com"]');
    if (existing) {
      existing.addEventListener("load", () => resolve(Boolean(window.Razorpay)));
      existing.addEventListener("error", () => resolve(false));
      setTimeout(() => resolve(Boolean(window.Razorpay)), 2500);
      return;
    }

    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export async function openRazorpayCheckout({
  keyId,
  orderId,
  amount,
  currency = "INR",
  orderNumber,
  customer,
  onSuccess,
  onFailure,
  onDismiss,
}) {
  const loaded = await loadRazorpayScript();
  if (!loaded || !window.Razorpay) {
    throw new Error("Could not load Razorpay Checkout SDK. Check your internet connection.");
  }

  let settled = false;

  const rzp = new window.Razorpay({
    key: keyId,
    amount,
    currency,
    name: "GreenLeaf Botanical Sanctuary",
    description: `Order ${orderNumber || ""}`.trim(),
    order_id: orderId,
    prefill: {
      name: customer?.name || "",
      email: customer?.email || "",
      contact: customer?.phone || "",
    },
    theme: {
      color: "#16533c",
    },
    modal: {
      ondismiss: () => {
        if (!settled && typeof onDismiss === "function") {
          settled = true;
          onDismiss();
        }
      },
    },
    handler: async (response) => {
      settled = true;
      if (typeof onSuccess === "function") {
        await onSuccess(response);
      }
    },
  });

  rzp.on("payment.failed", async (response) => {
    settled = true;
    if (typeof onFailure === "function") {
      await onFailure(response?.error || { description: "Payment failed at Razorpay" });
    }
  });

  rzp.open();
}
