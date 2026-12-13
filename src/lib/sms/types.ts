/** What happened, as reported by the bank. Mirrors transactions.kind. */
export type TxnKind = "purchase" | "transfer" | "withdrawal" | "refund" | "deposit" | "other";

/** Direction of money. Mirrors transactions.type. */
export type TxnType = "expense" | "income";

export type PaymentMethod =
  | "card"
  | "mada"
  | "apple_pay"
  | "cash"
  | "bank_transfer"
  | "wallet"
  | "other";

/** Warning codes shown next to a parsed row in the preview (translated in the UI). */
export type ParseWarning =
  | "date_missing" // no date found; the paste time was used
  | "merchant_missing" // no merchant / recipient found
  | "foreign_currency" // amount is not in SAR
  | "multiple_amounts" // chunk might contain more than one message
  | "bank_unknown"; // no bank pattern matched

/** Reasons a chunk of text could not become a transaction. */
export type FailReason =
  | "no_amount" // could not find an amount
  | "not_transaction" // e.g. OTP, promo or balance-only message
  | "declined" // a declined / failed transaction
  | "too_long"; // chunk is suspiciously long for one SMS

export interface ParsedTransaction {
  ok: true;
  /** The message text with card/account/IBAN numbers masked. */
  raw: string;
  amount: number;
  currency: string;
  merchant: string | null;
  /** ISO 8601 timestamp (UTC). Bank times are interpreted as Asia/Riyadh. */
  occurredAt: string;
  kind: TxnKind;
  type: TxnType;
  cardLast4: string | null;
  /** Id of the matched bank pattern (see banks.ts) or null. */
  bank: string | null;
  paymentMethod: PaymentMethod | null;
  warnings: ParseWarning[];
}

export interface FailedParse {
  ok: false;
  raw: string;
  reason: FailReason;
}

export type ParseResult = ParsedTransaction | FailedParse;

/**
 * A pluggable bank format. Generic extraction (see parse.ts) already handles
 * most "label: value" Saudi SMS layouts; a bank pattern only needs to:
 *   1. recognise its own messages (`detect`), and
 *   2. optionally say how to read ambiguous dates or override any field.
 * See README → "Adding a new bank SMS format".
 */
export interface BankPattern {
  /** Stable id stored in transactions.bank, e.g. "alrajhi". */
  id: string;
  name: { en: string; ar: string };
  /** Returns true when this message most likely comes from this bank. */
  detect: (text: string) => boolean;
  /**
   * How to read an all-two-digit date such as "24-12-10":
   *   "YMD" -> 2024-12-10,  "DMY" -> 24 Dec 2010.
   * Only used when the date is ambiguous (a 4-digit year or a part > 31
   * decides on its own). Defaults to "DMY".
   */
  dateOrder?: "DMY" | "YMD";
  /** Optional bank-specific tweaks applied after generic extraction. */
  refine?: (text: string, parsed: ParsedTransaction) => ParsedTransaction;
}
