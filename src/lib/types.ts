/**
 * App-facing record shapes. Firestore documents (camelCase, Timestamps) are
 * converted to these plain objects (ISO strings) in src/lib/firebase/schema.ts
 * so they can be passed to Client Components.
 */
import type { Granularity } from "@/lib/dates";

export type TxnType = "expense" | "income";
export type TxnKind = "purchase" | "transfer" | "withdrawal" | "refund" | "deposit" | "other";
export type PaymentMethod = "card" | "mada" | "apple_pay" | "cash" | "bank_transfer" | "wallet" | "other";

export interface ProfileRow {
  display_name: string | null;
  language: "ar" | "en";
  currency: string;
  theme: "system" | "light" | "dark";
  store_raw_sms: boolean;
  budget_alert_pct: number;
  /** How much the user wants to save regularly (null = no goal). */
  savings_goal: { amount: number; frequency: Granularity } | null;
}

/** Money the user receives regularly, e.g. a monthly salary. */
export interface IncomeRow {
  id: string;
  name: string;
  amount: number;
  frequency: Granularity;
}

export interface CategoryRow {
  id: string;
  slug: string | null;
  name: string | null;
  color: string;
  icon: string;
  is_default: boolean;
  created_at: string;
}

export interface TransactionRow {
  id: string;
  amount: number;
  currency: string;
  type: TxnType;
  kind: TxnKind;
  category_id: string | null;
  merchant: string | null;
  occurred_at: string;
  bank: string | null;
  card_last4: string | null;
  payment_method: PaymentMethod | null;
  source: "sms" | "manual" | "statement";
  raw_sms: string | null;
  note: string | null;
  /** The user's account this transaction belongs to (null = not linked). */
  account_id: string | null;
  /** Shared by both legs of a transfer between the user's own accounts. */
  transfer_id: string | null;
  /** Imported from a statement without a time of day (placed at 12:00). */
  date_only: boolean;
}

export type AccountType = "current" | "savings" | "credit" | "wallet" | "cash";

export interface AccountRow {
  id: string;
  name: string;
  bank: string | null;
  type: AccountType;
  /** Card / account last-4 digits used to match SMS messages to this account. */
  last4: string[];
  color: string;
  /** Balance at `balance_date`; later linked transactions move it. */
  opening_balance: number;
  balance_date: string;
  archived: boolean;
  created_at: string;
}

export interface MerchantRuleRow {
  id: string;
  merchant_pattern: string;
  category_id: string;
}

export interface BudgetRow {
  category_id: string;
  monthly_limit: number;
}
