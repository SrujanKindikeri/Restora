export type RestoraEmailType =
  | "welcome"
  | "email_verification"
  | "password_reset"
  | "password_changed"
  | "restaurant_invitation"
  | "order_notification"
  | "subscription_billing"
  | "admin_notification"
  | "test_delivery";

const TEMPLATE_META: Record<
  RestoraEmailType,
  { heading: string; intro: string; ctaLabel?: string }
> = {
  welcome: {
    heading: "Welcome to Restora",
    intro: "Your Restora account is ready. Sign in to manage your restaurant operations.",
    ctaLabel: "Open Restora",
  },
  email_verification: {
    heading: "Verify Your Email Address",
    intro: "Please confirm your email address using the expiring verification link below.",
    ctaLabel: "Verify Email",
  },
  password_reset: {
    heading: "Reset Your Restora Password",
    intro: "We received a password reset request. This single-use link expires in 30 minutes.",
    ctaLabel: "Reset Password",
  },
  password_changed: {
    heading: "Password Changed",
    intro: "Your Restora account password was recently changed. All other active sessions were revoked.",
  },
  restaurant_invitation: {
    heading: "You're Invited to Join a Restora Restaurant",
    intro: "An administrator invited you to join their Restora workspace.",
    ctaLabel: "Accept Invitation",
  },
  order_notification: {
    heading: "Order Notification",
    intro: "There is an update on your restaurant order.",
  },
  subscription_billing: {
    heading: "Subscription & Billing Notification",
    intro: "Your Restora subscription or billing status has been updated.",
  },
  admin_notification: {
    heading: "Restora Platform Notification",
    intro: "Important update from Restora Platform Administration.",
  },
  test_delivery: {
    heading: "Restora V3 - Email Delivery Test",
    intro: "",
  },
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeUrl(url: string): string {
  const trimmed = (url || "").trim();
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    return trimmed;
  }
  return "";
}

export function renderEmailTemplate(input: {
  type: RestoraEmailType;
  subject: string;
  body: string;
  actionUrl?: string;
  ctaLabel?: string;
}): { html: string; text: string } {
  const meta = TEMPLATE_META[input.type];
  const heading = escapeHtml(meta.heading || input.subject);
  const intro = meta.intro ? escapeHtml(meta.intro) : "";
  const body = escapeHtml(input.body);
  const url = safeUrl(input.actionUrl || "");
  const ctaLabel = escapeHtml(input.ctaLabel || meta.ctaLabel || "Open Restora");

  const ctaHtml = url
    ? `<p style="margin:24px 0;"><a href="${escapeHtml(url)}" style="display:inline-block;background:#0a66c2;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600;font-size:14px;">${ctaLabel}</a></p>`
    : "";

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:20px 28px;border-bottom:1px solid #e2e8f0;">
        <div style="font-size:18px;font-weight:700;color:#0f172a;">Restora</div>
        <div style="font-size:12px;color:#64748b;margin-top:2px;">Restora — Run Your Restaurant Smarter.</div>
      </td>
    </tr>
    <tr>
      <td style="padding:28px;">
        <h2 style="margin:0 0 12px;font-size:20px;font-weight:600;color:#0f172a;">${heading}</h2>
        ${intro ? `<p style="margin:0 0 12px;color:#334155;font-size:15px;line-height:1.6;">${intro}</p>` : ""}
        <p style="margin:0 0 16px;color:#0f172a;font-size:15px;line-height:1.6;white-space:pre-line;">${body}</p>
        ${ctaHtml}
      </td>
    </tr>
    <tr>
      <td style="padding:16px 28px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">
        Restora — Run Your Restaurant Smarter.
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textParts = [meta.heading || input.subject, meta.intro, input.body];
  if (url) textParts.push(`${input.ctaLabel || meta.ctaLabel || "Open"}: ${url}`);
  textParts.push("--\nRestora — Run Your Restaurant Smarter.");

  return {
    html,
    text: textParts.filter(Boolean).join("\n\n"),
  };
}
