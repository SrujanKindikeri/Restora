import crypto from "crypto";
import dns from "dns";
import { ObjectId } from "mongodb";
import nodemailer, { Transporter } from "nodemailer";
import { logger } from "../../config/logger.js";
import { getDb } from "../../database/mongo.js";
import { AppError } from "../../shared/errors.js";
import { renderEmailTemplate, RestoraEmailType } from "./email.templates.js";

export interface SmtpConfigSummary {
  host: string;
  port: number;
  secure: boolean;
  timeoutMs: number;
  from: string;
  usernameConfigured: boolean;
  passwordConfigured: boolean;
  testRecipientConfigured: boolean;
}

export function getSmtpConfig() {
  const host = process.env.EMAIL_HOST || "smtp.gmail.com";
  const port = Number(process.env.EMAIL_PORT || 587);
  const secure = (process.env.EMAIL_USE_SSL || "False").toLowerCase() === "true" || port === 465;
  const user = (process.env.EMAIL_HOST_USER || "").trim();
  const pass = (process.env.EMAIL_HOST_PASSWORD || "").trim();
  const from = (process.env.DEFAULT_FROM_EMAIL || (user ? `Restora <${user}>` : "Restora <noreply@restora.app>")).trim();
  const timeoutMs = Number(process.env.EMAIL_TIMEOUT || 20) * 1000;
  const testRecipient = (process.env.EMAIL_TEST_RECIPIENT || "").trim();

  return { host, port, secure, user, pass, from, timeoutMs, testRecipient };
}

export function getSanitizedSmtpStatus(): SmtpConfigSummary {
  const cfg = getSmtpConfig();
  return {
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    timeoutMs: cfg.timeoutMs,
    from: cfg.from,
    usernameConfigured: Boolean(cfg.user),
    passwordConfigured: Boolean(cfg.pass && !cfg.pass.includes("your-")),
    testRecipientConfigured: Boolean(cfg.testRecipient),
  };
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

function assertCleanHeader(val: string, field: string): string {
  const cleaned = (val || "").trim();
  if (/[\r\n]/.test(cleaned)) {
    throw new AppError(`Invalid newline character in ${field}.`, 400, "HEADER_INJECTION");
  }
  return cleaned;
}

export function createSmtpTransporter(): Transporter {
  const cfg = getSmtpConfig();
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    requireTLS: !cfg.secure,
    auth: cfg.user && cfg.pass ? { user: cfg.user, pass: cfg.pass } : undefined,
    connectionTimeout: cfg.timeoutMs,
    greetingTimeout: cfg.timeoutMs,
    socketTimeout: cfg.timeoutMs,
  });
}

export async function verifySmtpConnection(transporter: Transporter = createSmtpTransporter()): Promise<{
  dnsResolved: boolean;
  smtpConnected: boolean;
  authenticated: boolean;
  error?: string;
}> {
  const cfg = getSmtpConfig();
  try {
    await dns.promises.lookup(cfg.host);
  } catch (err) {
    return {
      dnsResolved: false,
      smtpConnected: false,
      authenticated: false,
      error: `DNS resolution failed (${err instanceof Error ? err.name : "Error"})`,
    };
  }

  if (!cfg.user || !cfg.pass || cfg.pass.includes("your-")) {
    return {
      dnsResolved: true,
      smtpConnected: false,
      authenticated: false,
      error: "EMAIL_HOST_USER or EMAIL_HOST_PASSWORD is not configured in .env.",
    };
  }

  try {
    await transporter.verify();
    return {
      dnsResolved: true,
      smtpConnected: true,
      authenticated: true,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isAuth = /535|auth|Invalid login|Username and Password not accepted/i.test(msg);
    logger.warn({ errName: err instanceof Error ? err.name : "Error", isAuth }, "SMTP verification failed");
    return {
      dnsResolved: true,
      smtpConnected: !isAuth ? false : true,
      authenticated: false,
      error: msg,
    };
  }
}

export interface SendEmailInput {
  type: RestoraEmailType;
  to: string;
  subject: string;
  body: string;
  actionUrl?: string;
  ctaLabel?: string;
  idempotencyKey?: string;
  organizationId?: string | null;
  maxRetries?: number;
  transporter?: Transporter;
}

function isPermanentSmtpError(err: unknown): boolean {
  const code = (err as { code?: string; responseCode?: number })?.code || "";
  const respCode = (err as { responseCode?: number })?.responseCode || 0;
  return code === "EAUTH" || respCode === 535 || respCode === 550 || respCode === 553;
}

export async function sendRestoraEmail(input: SendEmailInput): Promise<{
  status: "sent_to_provider" | "duplicate_skipped" | "permanently_failed";
  messageId?: string;
  accepted?: string[];
  rejected?: string[];
  pending?: string[];
  smtpResponse?: string;
  deliveryId: string;
  attempts: number;
  error?: string;
}> {
  const to = assertCleanHeader(input.to, "to");
  if (!to || !to.includes("@")) {
    throw new AppError("Valid recipient email address is required.", 400);
  }
  if (to.toLowerCase() === "recipient@example.com") {
    throw new AppError("Placeholder EMAIL_TEST_RECIPIENT (recipient@example.com) cannot be used.", 400);
  }
  const subject = assertCleanHeader(input.subject, "subject");
  const cfg = getSmtpConfig();
  const idempKey = input.idempotencyKey || `email-${crypto.randomUUID()}`;

  let dbAvailable = true;
  let db;
  try {
    db = getDb();
  } catch {
    dbAvailable = false;
  }

  if (dbAvailable && db) {
    const existing = await db.collection("notification_deliveries").findOne({
      channel: "email",
      idempotency_key: idempKey,
      status: "sent_to_provider",
    });
    if (existing) {
      return {
        status: "duplicate_skipped",
        messageId: String(existing.provider_message_id || ""),
        deliveryId: String(existing.id),
        attempts: 0,
      };
    }
  }

  const { html, text } = renderEmailTemplate({
    type: input.type,
    subject,
    body: input.body,
    actionUrl: input.actionUrl,
    ctaLabel: input.ctaLabel,
  });

  const transporter = input.transporter || createSmtpTransporter();
  const maxRetries = input.maxRetries ?? 3;
  const deliveryId = crypto.randomUUID();
  let lastError = "";
  let attempts = 0;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    attempts = attempt;
    try {
      const info = await transporter.sendMail({
        from: cfg.from,
        to,
        subject,
        text,
        html,
      });
      const acceptedList = Array.isArray(info.accepted) ? info.accepted.map((a) => maskEmail(String(a))) : [];
      const rejectedList = Array.isArray(info.rejected) ? info.rejected.map((a) => maskEmail(String(a))) : [];
      const pendingList = Array.isArray(info.pending) ? info.pending.map((a) => maskEmail(String(a))) : [];
      const smtpResponse = String(info.response || "");
      const messageId = String(info.messageId || `smtp-${deliveryId}`);

      if (rejectedList.length > 0 || (Array.isArray(info.accepted) && acceptedList.length === 0)) {
        lastError = `SMTP server rejected recipient(s): ${rejectedList.join(", ") || "none accepted"}`;
        logger.warn(
          { deliveryId, type: input.type, acceptedCount: acceptedList.length, rejectedCount: rejectedList.length, smtpResponse },
          "Email rejected by SMTP server"
        );
        if (dbAvailable && db) {
          await db.collection("notification_deliveries").insertOne({
            _id: new ObjectId(),
            id: deliveryId,
            idempotency_key: idempKey,
            organization_id: input.organizationId ?? null,
            channel: "email",
            event_type: input.type,
            recipient_masked: maskEmail(to),
            subject,
            status: "permanently_failed",
            error_message: lastError.slice(0, 255),
            smtp_response: smtpResponse,
            attempts,
            created_at: new Date(),
          });
        }
        return {
          status: "permanently_failed",
          messageId,
          accepted: acceptedList,
          rejected: rejectedList,
          pending: pendingList,
          smtpResponse,
          deliveryId,
          attempts,
          error: lastError,
        };
      }

      logger.info(
        {
          deliveryId,
          type: input.type,
          messageId,
          accepted: acceptedList,
          rejected: rejectedList,
          pending: pendingList,
          smtpResponse,
          attempts,
        },
        "Email accepted by SMTP server"
      );

      if (dbAvailable && db) {
        await db.collection("notification_deliveries").insertOne({
          _id: new ObjectId(),
          id: deliveryId,
          idempotency_key: idempKey,
          organization_id: input.organizationId ?? null,
          channel: "email",
          event_type: input.type,
          recipient_masked: maskEmail(to),
          subject,
          status: "sent_to_provider",
          provider_message_id: messageId,
          smtp_response: smtpResponse,
          attempts,
          created_at: new Date(),
        });
      }

      return {
        status: "sent_to_provider",
        messageId,
        accepted: acceptedList,
        rejected: rejectedList,
        pending: pendingList,
        smtpResponse,
        deliveryId,
        attempts,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      logger.warn({ deliveryId, attempt, permanent: isPermanentSmtpError(err) }, "Email send attempt failed");
      if (isPermanentSmtpError(err) || attempt === maxRetries) {
        break;
      }
      await new Promise((r) => setTimeout(r, 100 * 2 ** (attempt - 1)));
    }
  }

  if (dbAvailable && db) {
    await db.collection("notification_deliveries").insertOne({
      _id: new ObjectId(),
      id: deliveryId,
      idempotency_key: idempKey,
      organization_id: input.organizationId ?? null,
      channel: "email",
      event_type: input.type,
      recipient_masked: maskEmail(to),
      subject,
      status: "permanently_failed",
      error_message: lastError.slice(0, 255),
      attempts,
      created_at: new Date(),
    });
  }

  return {
    status: "permanently_failed",
    deliveryId,
    attempts,
    error: lastError,
  };
}
