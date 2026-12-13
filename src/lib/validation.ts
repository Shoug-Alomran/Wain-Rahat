/**
 * Server-side input validation. Every Server Action and Route Handler parses
 * its input with one of these schemas before touching the database.
 */
import { z } from "zod";
import { BANKS } from "@/lib/sms/banks";

/** Removes control characters (keeps \n and \t) and trims. */
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();

const text = (max: number) => z.string().transform(clean).pipe(z.string().max(max));
const optionalText = (max: number) =>
  z
    .string()
    .nullish()
    .transform((v) => (v == null ? null : clean(v) || null))
    .pipe(z.string().max(max).nullable());

export const TXN_TYPES = ["expense", "income"] as const;
export const TXN_KINDS = ["purchase", "transfer", "withdrawal", "refund", "deposit", "other"] as const;
export const PAYMENT_METHODS = ["card", "mada", "apple_pay", "cash", "bank_transfer", "wallet", "other"] as const;
export const BANK_IDS = BANKS.map((b) => b.id) as [string, ...string[]];

export const CATEGORY_ICONS = [
  "tag", "utensils", "shopping-basket", "fuel", "shopping-bag", "receipt", "repeat", "clapperboard",
  "heart-pulse", "graduation-cap", "arrow-left-right", "wallet", "circle-ellipsis", "home", "car",
  "plane", "gift", "baby", "dumbbell", "coffee", "shirt", "smartphone", "paw-print", "briefcase",
] as const;

const amount = z.coerce
  .number({ error: "amount" })
  .positive("amount")
  .max(999_999_999, "amount")
  .transform((n) => Math.round(n * 100) / 100);

/** Firestore document id (auto ids, slugs like "food", 64-char hashes). */
const docId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const nullableUuid = z
  .union([docId, z.literal(""), z.null(), z.undefined()])
  .transform((v) => (v ? v : null));

const last4 = z
  .string()
  .nullish()
  .transform((v) => (v ? v.replace(/\D/g, "").slice(-4) : null))
  .pipe(z.string().regex(/^\d{4}$/).nullable());

// ---------------------------------------------------------------- SMS ------

export const parseSmsInput = z.object({
  text: z.string().min(1, "pasteRequired").max(50_000, "pasteTooLong"),
  defaultBank: z.enum(BANK_IDS).nullish(),
});

/** One edited preview row sent back by the client for saving. */
export const smsRowInput = z.object({
  amount,
  currency: z.string().regex(/^[A-Z]{3}$/).default("SAR"),
  type: z.enum(TXN_TYPES),
  kind: z.enum(TXN_KINDS),
  categoryId: nullableUuid,
  merchant: optionalText(120),
  occurredAt: z.iso.datetime({ offset: true }),
  bank: z.enum(BANK_IDS).nullish().transform((v) => v ?? null),
  cardLast4: last4,
  paymentMethod: z.enum(PAYMENT_METHODS).nullish().transform((v) => v ?? null),
  raw: optionalText(2000),
  /** Set when the user changed the suggested category: remember it. */
  rememberCategory: z.boolean().optional().default(false),
});

export const saveSmsInput = z.object({
  rows: z.array(smsRowInput).min(1).max(300),
});

// ------------------------------------------------------- transactions ------

export const transactionInput = z.object({
  amount,
  type: z.enum(TXN_TYPES),
  kind: z.enum(TXN_KINDS).default("other"),
  categoryId: nullableUuid,
  merchant: optionalText(120),
  /** Riyadh local time from <input type="datetime-local">, e.g. 2024-12-10T21:35 */
  occurredAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "date"),
  paymentMethod: z.enum(PAYMENT_METHODS).nullish().or(z.literal("")).transform((v) => v || null),
  bank: z.enum(BANK_IDS).nullish().or(z.literal("")).transform((v) => v || null),
  cardLast4: last4.or(z.literal("").transform(() => null)),
  note: optionalText(500),
  rememberRule: z
    .union([z.literal("on"), z.literal("true"), z.boolean(), z.null(), z.undefined()])
    .transform((v) => v === "on" || v === "true" || v === true),
});

export const transactionUpdateInput = transactionInput.extend({ id: docId });

export const idInput = z.object({ id: docId });

/** Transactions list query string. Unknown / invalid values fall back to defaults. */
export const transactionQuery = z.object({
  q: z.string().max(100).optional().catch(undefined),
  category: z.union([docId, z.literal("none")]).optional().catch(undefined),
  type: z.enum(TXN_TYPES).optional().catch(undefined),
  kind: z.enum(TXN_KINDS).optional().catch(undefined),
  bank: z.enum(BANK_IDS).optional().catch(undefined),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined),
  min: z.coerce.number().nonnegative().optional().catch(undefined),
  max: z.coerce.number().positive().optional().catch(undefined),
  sort: z.enum(["newest", "oldest", "amount_desc", "amount_asc", "merchant"]).catch("newest"),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});
export type TransactionQuery = z.infer<typeof transactionQuery>;

// --------------------------------------------------- categories/budgets ----

export const categoryInput = z.object({
  name: text(40).pipe(z.string().min(1)),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  icon: z.enum(CATEGORY_ICONS).catch("tag"),
});

export const categoryUpdateInput = categoryInput.extend({ id: docId });

export const budgetInput = z.object({
  categoryId: docId,
  monthlyLimit: z.coerce.number().positive().max(99_999_999),
});

// ------------------------------------------------------------ profile ------

export const profileInput = z.object({
  displayName: optionalText(80),
  storeRawSms: z.union([z.literal("on"), z.null(), z.undefined()]).transform((v) => v === "on"),
  budgetAlertPct: z.coerce.number().int().min(50).max(100),
});

export const preferenceInput = z.object({
  language: z.enum(["ar", "en"]).optional(),
  theme: z.enum(["system", "light", "dark"]).optional(),
});

// --------------------------------------------------------------- auth ------

export const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
/** Password policy, checked in the browser before calling Firebase (also configure it in Firebase Auth). */
export const password = z
  .string()
  .min(8, "passwordRules")
  .max(128, "passwordRules")
  .regex(/[A-Za-z]/, "passwordRules")
  .regex(/\d/, "passwordRules");

/** Only allow same-site relative redirects (prevents open redirects). */
export function safeNext(next: unknown, fallback = "/dashboard"): string {
  if (typeof next !== "string") return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}
