import crypto from "crypto";
import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb, withMongoTransaction } from "../../database/mongo.js";
import { requireAuth } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { AppError, ConflictError, NotFoundError } from "../../shared/errors.js";
import {
  centsToDecimal128,
  centsToString,
  parseCents,
  resolveWorkspaceScope,
} from "../workspace/scope.js";

export const financeRouter = Router();
financeRouter.use(requireAuth);

financeRouter.get("/dashboard/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const [orders, expenses, journals] = await Promise.all([
      db.collection("pos_orders").find({ organization_id: scope.orgId, status: { $ne: "cancelled" } }).toArray(),
      db.collection("expenses").find({ organization_id: scope.orgId }).toArray(),
      db.collection("journal_entries").countDocuments({ organization_id: scope.orgId, status: "posted" }),
    ]);

    let revenueCents = 0n;
    let netSalesCents = 0n;
    let discountCents = 0n;
    for (const o of orders) {
      revenueCents += parseCents(o.paid_amount);
      netSalesCents += parseCents(o.total_amount);
      discountCents += parseCents(o.discount_total);
    }
    let expenseCents = 0n;
    for (const e of expenses) expenseCents += parseCents(e.amount);

    const netSalesStr = centsToString(netSalesCents);
    const expenseStr = centsToString(expenseCents);
    res.status(200).json({
      currency: String(scope.org.default_currency || "USD"),
      collected_revenue: centsToString(revenueCents),
      total_expenses: expenseStr,
      net_sales: netSalesStr,
      gross_profit: netSalesStr,
      operating_expenses: expenseStr,
      payroll_expenses: "0.00",
      net_profit: centsToString(revenueCents - expenseCents),
      discounts: centsToString(discountCents),
      refunds: "0.00",
      unmatched_reconciliations: 0,
      open_cash_sessions: 0,
      posted_journal_entries: journals,
    });
  } catch (err) {
    next(err);
  }
});

financeRouter.get("/accounts/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    res.status(200).json(await db.collection("chart_of_accounts").find({ organization_id: scope.orgId }).toArray());
  } catch (err) {
    next(err);
  }
});

financeRouter.post(
  "/accounts/",
  validateBody(
    z.object({
      code: z.string().min(2),
      name: z.string().min(2),
      category: z.enum(["asset", "liability", "equity", "income", "expense"]),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
      const doc = {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        organization_id: scope.orgId,
        code: req.body.code,
        name: req.body.name,
        category: req.body.category,
        is_active: true,
        created_at: new Date(),
      };
      await db.collection("chart_of_accounts").insertOne(doc);
      res.status(201).json(doc);
    } catch (err) {
      next(err);
    }
  }
);

const journalEntrySchema = z.object({
  idempotency_key: z.string().min(4).optional(),
  description: z.string().min(2),
  lines: z
    .array(
      z.object({
        account_code: z.string().min(1),
        debit: z.union([z.string(), z.number()]).default("0.00"),
        credit: z.union([z.string(), z.number()]).default("0.00"),
      })
    )
    .min(2),
});

financeRouter.get("/journal-entries/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const rows = await db
      .collection("journal_entries")
      .find({ organization_id: scope.orgId })
      .sort({ created_at: -1 })
      .toArray();
    res.status(200).json(
      rows.map((j) => ({
        ...j,
        total_debit: centsToString(parseCents(j.total_debit)),
        total_credit: centsToString(parseCents(j.total_credit)),
      }))
    );
  } catch (err) {
    next(err);
  }
});

financeRouter.post("/journal-entries/", validateBody(journalEntrySchema), async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const idempKey = req.body.idempotency_key || `jrn-${crypto.randomUUID()}`;

    const existing = await db.collection("journal_entries").findOne({
      organization_id: scope.orgId,
      idempotency_key: idempKey,
    });
    if (existing) {
      res.status(200).json(existing);
      return;
    }

    let totalDebit = 0n;
    let totalCredit = 0n;
    const formattedLines = req.body.lines.map(
      (l: { account_code: string; debit: string | number; credit: string | number }) => {
        const d = parseCents(l.debit);
        const c = parseCents(l.credit);
        if (d < 0n || c < 0n) throw new AppError("Debit and credit amounts must be non-negative.", 400);
        totalDebit += d;
        totalCredit += c;
        return {
          account_code: l.account_code,
          debit: centsToDecimal128(d),
          credit: centsToDecimal128(c),
        };
      }
    );

    if (totalDebit === 0n || totalDebit !== totalCredit) {
      throw new ConflictError("Journal entry must balance: Total Debits must equal Total Credits.");
    }

    const doc = await withMongoTransaction(async (session) => {
      const entry = {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        entry_number: `JRN-${Date.now().toString().slice(-6)}`,
        idempotency_key: idempKey,
        organization_id: scope.orgId,
        currency: String(scope.org.default_currency || "USD"),
        description: req.body.description,
        status: "posted",
        total_debit: centsToDecimal128(totalDebit),
        total_credit: centsToDecimal128(totalCredit),
        lines: formattedLines,
        posted_by: req.authUser!.id,
        created_at: new Date(),
      };
      await db.collection("journal_entries").insertOne(entry, { session });
      return entry;
    });

    res.status(201).json({
      ...doc,
      total_debit: centsToString(totalDebit),
      total_credit: centsToString(totalCredit),
    });
  } catch (err) {
    next(err);
  }
});

financeRouter.post("/journal-entries/:entryId/reverse/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const orig = await db.collection("journal_entries").findOne({
      id: String(req.params.entryId),
      organization_id: scope.orgId,
    });
    if (!orig) throw new NotFoundError("Journal entry not found.");
    if (orig.status === "reversed") throw new ConflictError("Journal entry is already reversed.");

    const reversal = await withMongoTransaction(async (session) => {
      await db.collection("journal_entries").updateOne(
        { id: orig.id },
        { $set: { status: "reversed", reversed_at: new Date() } },
        { session }
      );
      const revLines = (orig.lines as Array<Record<string, unknown>>).map((l) => ({
        account_code: l.account_code,
        debit: l.credit,
        credit: l.debit,
      }));
      const revDoc = {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        entry_number: `REV-${orig.entry_number}`,
        idempotency_key: `rev:${orig.id}`,
        organization_id: scope.orgId,
        currency: orig.currency,
        description: `Reversal of ${orig.entry_number}: ${orig.description}`,
        status: "posted",
        reverses_entry_id: orig.id,
        total_debit: orig.total_credit,
        total_credit: orig.total_debit,
        lines: revLines,
        posted_by: req.authUser!.id,
        created_at: new Date(),
      };
      await db.collection("journal_entries").insertOne(revDoc, { session });
      return revDoc;
    });

    res.status(201).json(reversal);
  } catch (err) {
    next(err);
  }
});

financeRouter.get("/expenses/", async (req, res, next) => {
  try {
    const db = getDb();
    const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
    const rows = await db.collection("expenses").find({ organization_id: scope.orgId }).toArray();
    res.status(200).json(rows.map((e) => ({ ...e, amount: centsToString(parseCents(e.amount)) })));
  } catch (err) {
    next(err);
  }
});

financeRouter.post(
  "/expenses/",
  validateBody(z.object({ title: z.string().min(2), amount: z.union([z.string(), z.number()]), category: z.string().optional().default("operations") })),
  async (req, res, next) => {
    try {
      const db = getDb();
      const scope = await resolveWorkspaceScope(req.authUser!, req.query as Record<string, unknown>);
      const cents = parseCents(req.body.amount);
      const doc = {
        _id: new ObjectId(),
        id: crypto.randomUUID(),
        organization_id: scope.orgId,
        branch_id: scope.branchId || "",
        title: req.body.title,
        category: req.body.category,
        amount: centsToDecimal128(cents),
        status: "approved",
        created_at: new Date(),
      };
      await db.collection("expenses").insertOne(doc);
      res.status(201).json({ ...doc, amount: centsToString(cents) });
    } catch (err) {
      next(err);
    }
  }
);
