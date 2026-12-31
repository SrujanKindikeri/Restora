import { Transporter } from "nodemailer";
import { describe, expect, it, vi } from "vitest";
import {
  getSanitizedSmtpStatus,
  maskEmail,
  sendRestoraEmail,
  verifySmtpConnection,
} from "../src/modules/notifications/email.service.js";
import { renderEmailTemplate } from "../src/modules/notifications/email.templates.js";

describe("Restora V3 — Nodemailer Email Service & Templates", () => {
  it("renders branded HTML and plain-text templates with XSS escaping", () => {
    const rendered = renderEmailTemplate({
      type: "password_reset",
      subject: "Reset Password",
      body: "Click below <script>alert(1)</script>",
      actionUrl: "https://app.restora.example.com/reset-password?token=abc",
    });
    expect(rendered.html).toContain("Restora — Run Your Restaurant Smarter.");
    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(rendered.text).toContain("https://app.restora.example.com/reset-password?token=abc");
  });

  it("masks recipient email and never exposes SMTP password in status", () => {
    expect(maskEmail("kindikeri11@gmail.com")).toBe("ki***@gmail.com");
    process.env.EMAIL_HOST_PASSWORD = "secret-app-password";
    const status = getSanitizedSmtpStatus();
    expect(status.passwordConfigured).toBe(true);
    expect(JSON.stringify(status)).not.toContain("secret-app-password");
  });

  it("retries transient SMTP failures and stops immediately on EAUTH", async () => {
    const sendMailTransient = vi
      .fn()
      .mockRejectedValueOnce(new Error("ETIMEDOUT"))
      .mockResolvedValueOnce({ messageId: "<msg-123@gmail.com>" });

    const ok = await sendRestoraEmail({
      type: "test_delivery",
      to: "user@example.com",
      subject: "Restora V3 - Email Delivery Test",
      body: "Test body",
      transporter: { sendMail: sendMailTransient } as unknown as Transporter,
    });
    expect(ok.status).toBe("sent_to_provider");
    expect(ok.attempts).toBe(2);
    expect(ok.messageId).toBe("<msg-123@gmail.com>");

    const authErr = Object.assign(new Error("535 Invalid login"), { code: "EAUTH", responseCode: 535 });
    const sendMailAuth = vi.fn().mockRejectedValue(authErr);
    const failed = await sendRestoraEmail({
      type: "welcome",
      to: "user@example.com",
      subject: "Welcome",
      body: "Hello",
      transporter: { sendMail: sendMailAuth } as unknown as Transporter,
    });
    expect(failed.status).toBe("permanently_failed");
    expect(failed.attempts).toBe(1);

    // Rejected recipient in sendMail() response must NOT report success
    const rejectedSend = vi.fn().mockResolvedValue({
      messageId: "<rej-1@gmail.com>",
      accepted: [],
      rejected: ["bad@invalid.test"],
      pending: [],
      response: "550 5.1.1 User unknown",
    });
    const rejRes = await sendRestoraEmail({
      type: "welcome",
      to: "bad@invalid.test",
      subject: "Welcome",
      body: "Hi",
      transporter: { sendMail: rejectedSend } as unknown as Transporter,
    });
    expect(rejRes.status).toBe("permanently_failed");
    expect(rejRes.rejected).toEqual(["ba***@invalid.test"]);

    // Placeholder recipient@example.com must be rejected
    await expect(
      sendRestoraEmail({
        type: "test_delivery",
        to: "recipient@example.com",
        subject: "Test",
        body: "Hi",
      })
    ).rejects.toThrow(/Placeholder/);
  });

  it("rejects header injection and verifies SMTP transport handling", async () => {
    await expect(
      sendRestoraEmail({
        type: "admin_notification",
        to: "user@example.com",
        subject: "Bad\r\nBcc: attacker@evil.com",
        body: "Hi",
      })
    ).rejects.toThrow(/Invalid newline/);

    process.env.EMAIL_HOST = "smtp.gmail.com";
    process.env.EMAIL_HOST_USER = "sender@gmail.com";
    process.env.EMAIL_HOST_PASSWORD = "app-password-value";
    const verifyRes = await verifySmtpConnection({
      verify: vi.fn().mockResolvedValue(true),
    } as unknown as Transporter);
    expect(verifyRes.dnsResolved).toBe(true);
    expect(verifyRes.smtpConnected).toBe(true);
    expect(verifyRes.authenticated).toBe(true);
  });
});
