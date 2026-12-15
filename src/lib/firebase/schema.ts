import "server-only";
import { createHash } from "node:crypto";
import { FieldValue, Timestamp, type DocumentSnapshot } from "firebase-admin/firestore";
import { db } from "./admin";
import type { Granularity } from "@/lib/dates";
import type { AccountRow, BudgetRow, CategoryRow, IncomeRow, MerchantRuleRow, ProfileRow, TransactionRow } from "@/lib/types";

/**
 * Firestore data model — everything a user owns lives under their uid:
 *
 *   users/{uid}                          profile (language, theme, privacy…)
 *   users/{uid}/categories/{id}          default ones use the slug as id ("food")
 *   users/{uid}/transactions/{id}        SMS imports use the dedup hash as id
 *   users/{uid}/merchantRules/{sha1}     remembered merchant → category
 *   users/{uid}/budgets/{categoryId}     monthly limit per category
 *   users/{uid}/accounts/{id}            bank accounts, cards and wallets
 *   users/{uid}/incomes/{id}             regular income (amount + how often)
 *   rateLimits/{key}                     server-only fixed windows
 *
 * Isolation: every query starts from users/{uid} where uid comes from the
 * verified session cookie, never from client input. Security Rules deny all
 * direct client access (firestore.rules).
 */
export const userDoc = (uid: string) => db().collection("users").doc(uid);
export const categoriesCol = (uid: string) => userDoc(uid).collection("categories");
export const transactionsCol = (uid: string) => userDoc(uid).collection("transactions");
export const rulesCol = (uid: string) => userDoc(uid).collection("merchantRules");
export const budgetsCol = (uid: string) => userDoc(uid).collection("budgets");
export const incomesCol = (uid: string) => userDoc(uid).collection("incomes");
export const accountsCol = (uid: string) => userDoc(uid).collection("accounts");

/** Firestore ids we generate or accept from clients. */
export const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export const ruleId = (pattern: string) => createHash("sha1").update(pattern).digest("hex");

const iso = (v: unknown): string =>
  v instanceof Timestamp ? v.toDate().toISOString() : typeof v === "string" ? v : new Date(0).toISOString();
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

const frequency = (v: unknown): Granularity => (v === "day" || v === "week" || v === "year" ? v : "month");

export function toProfile(snap: DocumentSnapshot): ProfileRow {
  const d = snap.data() ?? {};
  return {
    display_name: str(d.displayName),
    language: d.language === "en" ? "en" : "ar",
    currency: str(d.currency) ?? "SAR",
    theme: d.theme === "light" || d.theme === "dark" ? d.theme : "system",
    store_raw_sms: d.storeRawSms === true,
    budget_alert_pct: typeof d.budgetAlertPct === "number" ? d.budgetAlertPct : 80,
    savings_goal: d.savingsGoal
      ? { amount: Number(d.savingsGoal.amount ?? 0), frequency: frequency(d.savingsGoal.frequency) }
      : null,
  };
}

export function toCategory(snap: DocumentSnapshot): CategoryRow {
  const d = snap.data() ?? {};
  return {
    id: snap.id,
    slug: str(d.slug),
    name: str(d.name),
    color: str(d.color) ?? "#94a3b8",
    icon: str(d.icon) ?? "tag",
    is_default: d.isDefault === true,
    created_at: iso(d.createdAt),
  };
}

export function toTransaction(snap: DocumentSnapshot): TransactionRow {
  const d = snap.data() ?? {};
  return {
    id: snap.id,
    amount: Number(d.amount ?? 0),
    currency: str(d.currency) ?? "SAR",
    type: d.type === "income" ? "income" : "expense",
    kind: (str(d.kind) ?? "other") as TransactionRow["kind"],
    category_id: str(d.categoryId),
    merchant: str(d.merchant),
    occurred_at: iso(d.occurredAt),
    bank: str(d.bank),
    card_last4: str(d.cardLast4),
    payment_method: str(d.paymentMethod) as TransactionRow["payment_method"],
    source: d.source === "sms" || d.source === "statement" ? d.source : "manual",
    raw_sms: str(d.rawSms),
    note: str(d.note),
    account_id: str(d.accountId),
    transfer_id: str(d.transferId),
    date_only: d.dateOnly === true,
  };
}

const ACCOUNT_TYPES = new Set(["current", "savings", "credit", "wallet", "cash"]);

export function toAccount(snap: DocumentSnapshot): AccountRow {
  const d = snap.data() ?? {};
  return {
    id: snap.id,
    name: str(d.name) ?? "—",
    bank: str(d.bank),
    type: (ACCOUNT_TYPES.has(d.type) ? d.type : "current") as AccountRow["type"],
    last4: Array.isArray(d.last4) ? d.last4.filter((x: unknown): x is string => typeof x === "string") : [],
    color: str(d.color) ?? "#64748b",
    opening_balance: Number(d.openingBalance ?? 0),
    balance_date: iso(d.balanceDate),
    archived: d.archived === true,
    created_at: iso(d.createdAt),
  };
}

export function toRule(snap: DocumentSnapshot): MerchantRuleRow {
  const d = snap.data() ?? {};
  return { id: snap.id, merchant_pattern: String(d.pattern ?? ""), category_id: String(d.categoryId ?? "") };
}

export function toBudget(snap: DocumentSnapshot): BudgetRow {
  return { category_id: snap.id, monthly_limit: Number(snap.data()?.monthlyLimit ?? 0) };
}

export function toIncome(snap: DocumentSnapshot): IncomeRow {
  const d = snap.data() ?? {};
  return { id: snap.id, name: str(d.name) ?? "—", amount: Number(d.amount ?? 0), frequency: frequency(d.frequency) };
}

/** Fields written for a transaction (camelCase, Timestamp dates). */
export interface TransactionWrite {
  amount: number;
  currency: string;
  type: TransactionRow["type"];
  kind: TransactionRow["kind"];
  categoryId: string | null;
  merchant: string | null;
  merchantKey: string;
  occurredAt: Date;
  bank: string | null;
  cardLast4: string | null;
  paymentMethod: TransactionRow["payment_method"];
  source: TransactionRow["source"];
  rawSms?: string | null;
  note?: string | null;
  accountId?: string | null;
  transferId?: string | null;
  dateOnly?: boolean;
}

export function transactionData(t: TransactionWrite) {
  return {
    ...t,
    occurredAt: Timestamp.fromDate(t.occurredAt),
    updatedAt: FieldValue.serverTimestamp(),
  };
}

const DEFAULT_CATEGORIES: Array<[slug: string, color: string, icon: string]> = [
  ["food", "#f97316", "utensils"],
  ["groceries", "#22c55e", "shopping-basket"],
  ["transport", "#3b82f6", "fuel"],
  ["shopping", "#ec4899", "shopping-bag"],
  ["bills", "#eab308", "receipt"],
  ["subscriptions", "#8b5cf6", "repeat"],
  ["entertainment", "#06b6d4", "clapperboard"],
  ["health", "#ef4444", "heart-pulse"],
  ["education", "#14b8a6", "graduation-cap"],
  ["transfers", "#64748b", "arrow-left-right"],
  ["income", "#10b981", "wallet"],
  ["other", "#94a3b8", "circle-ellipsis"],
];

/**
 * First sign-in: create the profile and the default categories. Idempotent
 * (runs in a transaction and does nothing if the profile already exists).
 */
export async function ensureUserSetup(
  uid: string,
  opts: { displayName?: string | null; language: "ar" | "en" },
): Promise<ProfileRow> {
  const ref = userDoc(uid);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists) return;
    tx.set(ref, {
      displayName: opts.displayName?.slice(0, 80) ?? null,
      language: opts.language,
      currency: "SAR",
      theme: "system",
      storeRawSms: false,
      budgetAlertPct: 80,
      createdAt: FieldValue.serverTimestamp(),
    });
    DEFAULT_CATEGORIES.forEach(([slug, color, icon], i) => {
      tx.set(categoriesCol(uid).doc(slug), {
        slug,
        name: null,
        color,
        icon,
        isDefault: true,
        // Spread creation times so default categories keep their order.
        createdAt: Timestamp.fromMillis(Date.now() + i),
      });
    });
  });
  return toProfile(await ref.get());
}
