/**
 * App-facing record shapes. Firestore documents (camelCase, Timestamps) are
 * converted to these plain objects (ISO strings) in src/lib/firebase/schema.ts
 * so they can be passed to Client Components.
 */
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
  source: "sms" | "manual";
  raw_sms: string | null;
  note: string | null;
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
