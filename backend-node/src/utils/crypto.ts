import crypto from "crypto";
import argon2 from "argon2";
import { Decimal128 } from "mongodb";

export async function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

export function generateOpaqueToken(bytes = 32): { raw: string; hash: string } {
  const raw = crypto.randomBytes(bytes).toString("base64url");
  return { raw, hash: sha256Hex(raw) };
}

/**
 * Exact monetary representation using BSON Decimal128 (never JS float arithmetic).
 */
export function toDecimal128(amount: string | number): Decimal128 {
  const str = typeof amount === "number" ? amount.toFixed(2) : String(amount).trim();
  if (!/^-?\d+(\.\d{1,4})?$/.test(str)) {
    throw new Error(`Invalid monetary amount: ${str}`);
  }
  return Decimal128.fromString(str);
}

export function decimal128ToString(val: Decimal128 | string | number | null | undefined): string {
  if (val === null || val === undefined) return "0.00";
  return typeof val === "string" ? val : val.toString();
}
