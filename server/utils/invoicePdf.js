import PDFDocument from "pdfkit";

function formatMoney(amount) {
  const num = Number(amount || 0);
  return `Rs. ${num.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDate(value) {
  if (!value) return "N/A";
  return new Date(value).toLocaleDateString("en-IN", {
    year: "numeric",
    month: "short",
    day: "2-digit",
  });
}

export function buildInvoicePdfBuffer(order) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 48 });
    const chunks = [];

    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const pageWidth = doc.page.width - 96;

    doc.rect(48, 42, pageWidth, 84).fill("#16533c");
    doc
      .fillColor("#ffffff")
      .font("Helvetica-Bold")
      .fontSize(19)
      .text("GreenLeaf Botanical Sanctuary", 66, 55, { width: pageWidth - 36 });
    doc
      .font("Helvetica")
      .fontSize(10)
      .fillColor("#d1fae5")
      .text("Order Invoice & Receipt", 66, 80);

    doc
      .font("Helvetica-Bold")
      .fontSize(9.5)
      .fillColor("#ffffff")
      .text(`INVOICE #INV-${order.number}`, 66, 103, { width: pageWidth - 150 });
    doc
      .font("Helvetica")
      .fontSize(9.5)
      .fillColor("#d1fae5")
      .text(`Date: ${formatDate(order.createdAt)}`, 48, 103, { width: pageWidth - 18, align: "right" });

    let y = 148;
    doc.fillColor("#173827").font("Helvetica-Bold").fontSize(10.5).text("Billed & Shipped To", 48, y);
    doc.text("Order Summary", 320, y);

    y += 18;
    doc.font("Helvetica").fontSize(9.5).fillColor("#334155");
    const addr = order.address || {};
    const addressLines = [
      addr.fullName || order.customer?.name || "Customer",
      addr.addressLine1,
      addr.addressLine2,
      [addr.city, addr.state, addr.postalCode].filter(Boolean).join(", "),
      addr.country,
      addr.phone ? `Phone: ${addr.phone}` : "",
      order.customer?.email ? `Email: ${order.customer.email}` : "",
    ].filter(Boolean);

    let addressY = y;
    addressLines.forEach((line) => {
      const height = doc.heightOfString(line, { width: 245 });
      doc.text(line, 48, addressY, { width: 245 });
      addressY += Math.max(14, height + 3);
    });

    const paymentLabel =
      order.payment?.method === "razorpay"
        ? "Online (Razorpay)"
        : order.payment?.method === "wallet"
        ? "GreenLeaf Wallet"
        : "Cash on Delivery";
    const paymentStatus = String(order.payment?.status || "pending").toUpperCase();
    const metaLines = [
      `Order ID: ${order.number}`,
      `Order Date: ${formatDate(order.createdAt)}`,
      `Order Status: ${order.status}`,
      `Payment Method: ${paymentLabel}`,
      `Payment Status: ${paymentStatus}`,
      order.payment?.gatewayPaymentId ? `Transaction ID: ${order.payment.gatewayPaymentId}` : "",
      order.payment?.refundStatus ? `Refund Status: ${String(order.payment.refundStatus).toUpperCase()}` : "",
    ].filter(Boolean);

    let metaY = y;
    metaLines.forEach((line) => {
      const height = doc.heightOfString(line, { width: pageWidth - 272 });
      doc.text(line, 320, metaY, { width: pageWidth - 272 });
      metaY += Math.max(14, height + 3);
    });

    y = Math.max(addressY, metaY) + 24;

    doc.rect(48, y, pageWidth, 24).fill("#eef6f1");
    doc.fillColor("#16533c").font("Helvetica-Bold").fontSize(9.5);
    doc.text("Item Description", 58, y + 7, { width: 240 });
    doc.text("Qty", 308, y + 7, { width: 45, align: "right" });
    doc.text("Unit Price", 365, y + 7, { width: 80, align: "right" });
    doc.text("Amount", 455, y + 7, { width: 82, align: "right" });

    y += 28;
    doc.font("Helvetica").fontSize(9.5).fillColor("#1e293b");

    for (const item of order.items || []) {
      const originalQty = Math.max(0, Number(item.quantity) || 0);
      const cancelledQty = Math.min(originalQty, Math.max(0, Number(item.cancelledQuantity) || 0));
      const activeQty = Math.max(0, originalQty - cancelledQty);
      const statusSuffix =
        cancelledQty >= originalQty && originalQty > 0
          ? " [Cancelled]"
          : cancelledQty > 0
            ? ` [${activeQty} active, ${cancelledQty} cancelled]`
            : "";
      const itemLabel = `${item.name || "Botanical Item"}${statusSuffix}`;
      const rowHeight = Math.max(22, doc.heightOfString(itemLabel, { width: 240 }) + 10);
      if (y + rowHeight > 720) {
        doc.addPage();
        y = 54;
      }
      const lineTotal = (Math.round((Number(item.unitAmount) || 0) * 100) * activeQty) / 100;
      doc.text(itemLabel, 58, y, { width: 240 });
      doc.text(String(activeQty), 308, y, { width: 45, align: "right" });
      doc.text(formatMoney(item.unitAmount), 365, y, { width: 80, align: "right" });
      doc.text(formatMoney(lineTotal), 455, y, { width: 82, align: "right" });

      y += rowHeight;
      doc
        .moveTo(48, y - 4)
        .lineTo(48 + pageWidth, y - 4)
        .strokeColor("#e2e8f0")
        .lineWidth(0.5)
        .stroke();
    }

    y += 14;
    if (y > 660) {
      doc.addPage();
      y = 54;
    }

    const summaryX = 325;
    const labelW = 120;
    const valueW = 92;

    const returnHistory =
      Array.isArray(order.returnHistory) && order.returnHistory.length > 0
        ? order.returnHistory
        : order.returnRequest?.status === "approved"
          ? [order.returnRequest]
          : [];
    const processedReturnTotal =
      returnHistory.reduce((sum, entry) => {
        if (entry?.status !== "approved") return sum;
        if (entry.refundStatus && entry.refundStatus !== "processed") return sum;
        return sum + Math.round((Number(entry.refundAmount) || 0) * 100);
      }, 0) / 100;
    const processedGatewayReturnTotal =
      returnHistory.reduce((sum, entry) => {
        if (entry?.status !== "approved") return sum;
        if (entry.refundStatus && entry.refundStatus !== "processed") return sum;
        if (entry.refundDestination === "wallet" || entry.refundDestination === "none") return sum;
        return sum + Math.round((Number(entry.refundAmount) || 0) * 100);
      }, 0) / 100;

    const walletRefunded = Math.round((Number(order.walletRefundedTotal || 0) + Number.EPSILON) * 100) / 100;
    const explicitGatewayRefunded =
      order.payment?.refundStatus === "processed"
        ? Math.round((Number(order.payment?.refundedAmount || 0) + Number.EPSILON) * 100) / 100
        : 0;
    const isRazorpay = order.payment?.method === "razorpay";
    const gatewayRefunded = isRazorpay
      ? Math.max(explicitGatewayRefunded, processedGatewayReturnTotal)
      : explicitGatewayRefunded;
    const totalRefunded =
      Math.round(
        Math.max(
          Number(order.refundedAmount || 0),
          Math.round((walletRefunded + gatewayRefunded) * 100) / 100,
          isRazorpay ? 0 : processedReturnTotal
        ) * 100
      ) / 100;
    const effectiveDiscount = Number(order.discount ?? order.coupon?.discount ?? 0);

    const rows = [
      ...(Number(order.originalTotal || 0) > Number(order.total || 0)
        ? [["Original Order Total", formatMoney(order.originalTotal)]]
        : []),
      ["Subtotal", formatMoney(order.subtotal)],
      ...(effectiveDiscount > 0
        ? [
            [
              order.coupon?.code
                ? `Coupon Discount (${order.coupon.code})`
                : "Coupon Discount",
              `-${formatMoney(effectiveDiscount)}`,
            ],
          ]
        : []),
      ["Express Shipping", Number(order.shipping || 0) === 0 ? "FREE" : formatMoney(order.shipping)],
      ["Tax (5% GST)", formatMoney(order.tax || 0)],
      ...(walletRefunded > 0 && gatewayRefunded > 0
        ? [
            ["Refunded to Wallet", formatMoney(walletRefunded)],
            ["Refunded via Razorpay", formatMoney(gatewayRefunded)],
            ["Total Refunded", formatMoney(totalRefunded)],
          ]
        : walletRefunded > 0
          ? [
              ["Refunded to Wallet", formatMoney(walletRefunded)],
              ...(totalRefunded > walletRefunded
                ? [["Total Refunded", formatMoney(totalRefunded)]]
                : []),
            ]
          : totalRefunded > 0
            ? [["Refunded Amount", formatMoney(totalRefunded)]]
            : []),
    ];

    doc.font("Helvetica").fontSize(9.5).fillColor("#475569");
    rows.forEach(([label, val]) => {
      doc.text(label, summaryX, y, { width: labelW });
      doc.text(val, summaryX + labelW, y, { width: valueW, align: "right" });
      y += 18;
    });

    doc.rect(summaryX - 8, y + 2, labelW + valueW + 16, 26).fill("#16533c");
    doc.font("Helvetica-Bold").fontSize(10.5).fillColor("#ffffff");
    doc.text("Total Payable", summaryX, y + 9, { width: labelW });
    doc.text(formatMoney(order.total), summaryX + labelW, y + 9, { width: valueW, align: "right" });

    y += 48;
    doc
      .font("Helvetica")
      .fontSize(8.5)
      .fillColor("#64748b")
      .text(
        "Thank you for shopping with GreenLeaf Botanical Sanctuary. This is a computer-generated invoice and does not require a physical signature.",
        48,
        y,
        { width: pageWidth, align: "center" }
      );

    doc.end();
  });
}
