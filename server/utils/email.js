import nodemailer from "nodemailer";
import "../config/loadEnv.js";

const emailTransporter = nodemailer.createTransport({
  service: "gmail",
  pool: true,
  maxConnections: 1,
  maxMessages: 50,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

export function formatOtpEmail({ title, headline, otp, expiryMinutes = 5, note }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title || "GreenLeaf Verification Code"}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f4; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #2d3748; line-height: 1.6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f4f7f4; padding: 32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 520px; background-color: #ffffff; border-radius: 14px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.06); border: 1px solid #e2e8f0;" cellspacing="0" cellpadding="0">
          <tr>
            <td style="background-color: #1b4332; padding: 28px 32px; text-align: center;">
              <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: 700; letter-spacing: 0.5px;">GreenLeaf</h1>
              <p style="margin: 6px 0 0; color: #b7e4c7; font-size: 13px; letter-spacing: 0.5px; text-transform: uppercase;">Curated Botanical Sanctuary</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px 32px 24px;">
              <h2 style="margin: 0 0 12px; color: #1b4332; font-size: 20px; font-weight: 600;">${headline || "Security Verification Code"}</h2>
              <p style="margin: 0 0 20px; color: #4a5568; font-size: 15px;">
                ${note || "Use the one-time verification code below to complete your authentication with GreenLeaf:"}
              </p>
              
              <div style="background-color: #eef7f2; border: 2px dashed #52b788; border-radius: 10px; padding: 20px 16px; text-align: center; margin: 24px 0;">
                <span style="font-family: 'Courier New', Courier, monospace; font-size: 34px; font-weight: 800; letter-spacing: 8px; color: #1b4332; display: inline-block;">${otp}</span>
                <p style="margin: 8px 0 0; color: #2d6a4f; font-size: 12px; font-weight: 600;">Valid for ${expiryMinutes} minutes</p>
              </div>

              <p style="margin: 0 0 16px; color: #718096; font-size: 13px;">
                <strong>Security notice:</strong> GreenLeaf will never ask you to share your verification code. If you did not initiate this request, you can safely ignore this email.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color: #f8fafc; padding: 20px 32px; border-top: 1px solid #edf2f7; text-align: center;">
              <p style="margin: 0; color: #a0aec0; font-size: 12px;">© 2026 GreenLeaf Plants Inc. All rights reserved.</p>
              <p style="margin: 4px 0 0; color: #a0aec0; font-size: 11px;">Dedicated to bringing nature into your living space.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function formatLinkEmail({ title, headline, message, actionText, actionUrl, expiryMinutes = 15 }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title || "GreenLeaf Account Notification"}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f4; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #2d3748; line-height: 1.6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f4f7f4; padding: 32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 520px; background-color: #ffffff; border-radius: 14px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.06); border: 1px solid #e2e8f0;" cellspacing="0" cellpadding="0">
          <tr>
            <td style="background-color: #1b4332; padding: 28px 32px; text-align: center;">
              <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: 700; letter-spacing: 0.5px;">GreenLeaf</h1>
              <p style="margin: 6px 0 0; color: #b7e4c7; font-size: 13px; letter-spacing: 0.5px; text-transform: uppercase;">Curated Botanical Sanctuary</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px 32px 24px;">
              <h2 style="margin: 0 0 12px; color: #1b4332; font-size: 20px; font-weight: 600;">${headline}</h2>
              <p style="margin: 0 0 24px; color: #4a5568; font-size: 15px;">
                ${message}
              </p>
              
              <div style="text-align: center; margin: 28px 0;">
                <a href="${actionUrl}" style="background-color: #2d6a4f; color: #ffffff; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 15px; display: inline-block; box-shadow: 0 3px 8px rgba(45, 106, 79, 0.25);" target="_blank">
                  ${actionText || "Proceed"}
                </a>
                <p style="margin: 10px 0 0; color: #718096; font-size: 12px;">Link valid for ${expiryMinutes} minutes</p>
              </div>

              <p style="margin: 20px 0 8px; color: #718096; font-size: 13px;">
                If the button above does not work, copy and paste this link into your browser:
              </p>
              <p style="margin: 0 0 20px; font-size: 12px; word-break: break-all; color: #2d6a4f; background-color: #f7fafc; padding: 8px 12px; border-radius: 6px; border: 1px solid #edf2f7;">
                <a href="${actionUrl}" style="color: #2d6a4f; text-decoration: underline;">${actionUrl}</a>
              </p>

              <p style="margin: 0; color: #a0aec0; font-size: 12px;">
                If you did not request this, you can safely ignore this email.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color: #f8fafc; padding: 20px 32px; border-top: 1px solid #edf2f7; text-align: center;">
              <p style="margin: 0; color: #a0aec0; font-size: 12px;">© 2026 GreenLeaf Plants Inc. All rights reserved.</p>
              <p style="margin: 4px 0 0; color: #a0aec0; font-size: 11px;">Dedicated to bringing nature into your living space.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function formatOrderStatusEmail({
  customerName,
  orderNumber,
  status,
  headline,
  message,
  orderUrl,
  items = [],
  total,
  actionLabel = "View Order Status",
}) {
  const safeName = String(customerName || "Plant Lover").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const safeStatus = String(status || "Updated").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const safeOrderNo = String(orderNumber || "").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const safeAction = String(actionLabel || "View Order Status").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const itemRows = (items || [])
    .slice(0, 6)
    .map((item) => {
      const name = String(item?.name || "Plant").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const qty = Number(item?.quantity || 1);
      return `<tr>
        <td style="padding: 8px 0; border-bottom: 1px solid #edf2ef; font-size: 14px; color: #1b4332;">${name}</td>
        <td style="padding: 8px 0; border-bottom: 1px solid #edf2ef; font-size: 14px; color: #4a5568; text-align: right;">Qty ${qty}</td>
      </tr>`;
    })
    .join("");
  const totalBlock =
    typeof total === "number"
      ? `<p style="margin: 12px 0 0; font-size: 14px; font-weight: 700; color: #1b4332; text-align: right;">Order Total: ₹${Number(total).toFixed(2)}</p>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>GreenLeaf Order #${safeOrderNo}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f4; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #2d3748; line-height: 1.6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f4f7f4; padding: 32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 560px; background-color: #ffffff; border-radius: 14px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.06); border: 1px solid #e2e8e0;" cellspacing="0" cellpadding="0">
          <tr>
            <td style="background-color: #1b4332; padding: 26px 32px; text-align: center;">
              <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: 700; letter-spacing: 0.5px;">GreenLeaf</h1>
              <p style="margin: 6px 0 0; color: #b7e4c7; font-size: 12px; letter-spacing: 0.5px; text-transform: uppercase;">Order Status Notification</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 28px 32px 24px;">
              <p style="margin: 0 0 10px; font-size: 14px; color: #4a5568;">Hi ${safeName},</p>
              <span style="display: inline-block; background-color: #e6f4ea; color: #1b4332; padding: 5px 12px; border-radius: 999px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;">${safeStatus}</span>
              <h2 style="margin: 14px 0 10px; color: #1b4332; font-size: 20px; font-weight: 700;">${headline}</h2>
              <p style="margin: 0 0 20px; color: #4a5568; font-size: 15px;">${message}</p>
              ${
                itemRows
                  ? `<div style="background-color: #f8fbf8; border: 1px solid #e2ebe3; border-radius: 10px; padding: 14px 16px; margin-bottom: 22px;">
                      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">${itemRows}</table>
                      ${totalBlock}
                    </div>`
                  : ""
              }
              <div style="text-align: center; margin: 22px 0;">
                <a href="${orderUrl}" style="background-color: #2d6a4f; color: #ffffff; padding: 13px 28px; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 15px; display: inline-block;" target="_blank">${safeAction}</a>
              </div>
            </td>
          </tr>
          <tr>
            <td style="background-color: #f8fafc; padding: 18px 32px; border-top: 1px solid #edf2f7; text-align: center;">
              <p style="margin: 0; color: #94a3b8; font-size: 12px;">© 2026 GreenLeaf Botanical Sanctuary. All rights reserved.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function sendEmail(to, subject, text, html) {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS || !to) return;
  const mailOptions = {
    from: {
      name: "GreenLeaf Botanical Sanctuary",
      address: process.env.EMAIL_USER,
    },
    to: to,
    subject: subject,
    text: text,
    html: html || undefined,
  };
  try {
    return await emailTransporter.sendMail(mailOptions);
  } catch (err) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    try {
      return await emailTransporter.sendMail(mailOptions);
    } catch (retryErr) {
      console.error("Email send failed:", retryErr?.message || err?.message || "Unknown SMTP error");
      throw retryErr;
    }
  }
}

export default emailTransporter;
