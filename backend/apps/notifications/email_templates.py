from django.utils.html import escape, strip_tags

BRAND_TAGLINE = "Restora — Run Your Restaurant Smarter."

# Workflows that genuinely exist in Restora
WORKFLOW_DEFAULTS = {
    "welcome_activation": {
        "title": "Welcome to Restora",
        "intro": "Your account has been created. Activate your account using the secure link below.",
        "cta_label": "Activate Account",
    },
    "employee_invitation": {
        "title": "You're Invited to Join Restora",
        "intro": "You have been invited to join your restaurant team on Restora.",
        "cta_label": "Accept Invitation",
    },
    "password_reset": {
        "title": "Reset Your Restora Password",
        "intro": "We received a request to reset your password. This single-use link expires in 30 minutes.",
        "cta_label": "Reset Password",
    },
    "email_verification": {
        "title": "Verify Your Email Address",
        "intro": "Confirm your email address using the expiring verification link below.",
        "cta_label": "Verify Email",
    },
    "restaurant_onboarding": {
        "title": "Restaurant Onboarding Ready",
        "intro": "Your restaurant workspace and branches are configured on Restora.",
        "cta_label": "Open Workspace",
    },
    "order_confirmation": {
        "title": "Order Confirmation",
        "intro": "Your order has been confirmed and sent to the kitchen.",
    },
    "order_status_update": {
        "title": "Order Status Update",
        "intro": "There is an update on your order status.",
    },
    "kitchen_order_ready": {
        "title": "Order Ready for Pickup / Service",
        "intro": "The kitchen has marked the order ready.",
    },
    "reservation_confirmation": {
        "title": "Reservation Confirmation",
        "intro": "Your table reservation details are confirmed below.",
    },
    "low_stock_alert": {
        "title": "Low Stock Alert",
        "intro": "One or more ingredients have fallen below their minimum stock threshold.",
    },
    "purchase_order_update": {
        "title": "Purchase Order & Receiving Update",
        "intro": "A procurement order or goods receipt has been updated.",
    },
    "payment_receipt": {
        "title": "Payment Receipt",
        "intro": "Your payment has been processed.",
    },
    "refund_processed": {
        "title": "Refund Processed",
        "intro": "A refund transaction has been completed.",
    },
    "attendance_leave_update": {
        "title": "Workforce Attendance & Leave Update",
        "intro": "Your shift, attendance, or leave request status has been updated.",
    },
    "subscription_invoice": {
        "title": "Subscription & Invoice Notification",
        "intro": "Your Restora subscription or billing statement has been updated.",
    },
    "scheduled_business_report": {
        "title": "Scheduled Business Report",
        "intro": "Your scheduled Restora operational report is ready.",
    },
}


def _safe_url(url: str) -> str:
    cleaned = (url or "").strip()
    if cleaned.startswith("https://") or cleaned.startswith("http://"):
        return cleaned
    return ""


def render_restora_email(*, event_type: str, subject: str, body: str, context: dict | None = None) -> tuple[str, str]:
    """Render a branded responsive HTML email and plain-text fallback.

    All dynamic context values are escaped to prevent HTML injection.
    """
    ctx = context or {}
    meta = WORKFLOW_DEFAULTS.get(event_type, {})
    heading = escape(ctx.get("heading") or meta.get("title") or subject or "Restora Notification")
    intro = escape(ctx.get("intro") or meta.get("intro") or "")
    safe_body = escape(body or "")
    cta_url = _safe_url(str(ctx.get("action_url") or ""))
    cta_label = escape(ctx.get("cta_label") or meta.get("cta_label") or "Open Restora")
    org_name = escape(ctx.get("organization_name") or "Restora Platform")

    cta_html = ""
    if cta_url:
        escaped_url = escape(cta_url)
        cta_html = (
            f'<p style="margin:24px 0;">'
            f'<a href="{escaped_url}" style="display:inline-block;background:#0a66c2;color:#ffffff;'
            f'text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600;font-size:14px;">'
            f"{cta_label}</a></p>"
            f'<p style="font-size:12px;color:#64748b;word-break:break-all;">'
            f"If the button does not work, copy this link: {escaped_url}</p>"
        )

    intro_html = f'<p style="margin:0 0 12px;color:#334155;font-size:15px;line-height:1.6;">{intro}</p>' if intro else ""
    body_html = f'<p style="margin:0 0 16px;color:#0f172a;font-size:15px;line-height:1.6;white-space:pre-line;">{safe_body}</p>' if safe_body else ""

    html_body = f"""<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:20px 28px;border-bottom:1px solid #e2e8f0;background:#ffffff;">
        <div style="font-size:18px;font-weight:700;letter-spacing:-0.02em;color:#0f172a;">Restora</div>
        <div style="font-size:12px;color:#64748b;margin-top:2px;">{escape(BRAND_TAGLINE)}</div>
      </td>
    </tr>
    <tr>
      <td style="padding:28px;">
        <h2 style="margin:0 0 12px;font-size:20px;font-weight:600;color:#0f172a;">{heading}</h2>
        {intro_html}
        {body_html}
        {cta_html}
      </td>
    </tr>
    <tr>
      <td style="padding:16px 28px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">
        Sent by {org_name} via {escape(BRAND_TAGLINE)}
      </td>
    </tr>
  </table>
</body>
</html>"""

    text_parts = [meta.get("title") or subject or "Restora Notification"]
    if intro:
        text_parts.append(strip_tags(intro))
    if body:
        text_parts.append(strip_tags(body))
    if cta_url:
        text_parts.append(f"{strip_tags(cta_label)}: {cta_url}")
    text_parts.append(f"--\n{BRAND_TAGLINE}")
    text_body = "\n\n".join(p for p in text_parts if p)

    return html_body, text_body
