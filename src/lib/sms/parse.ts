/**
 * Bank SMS parser.
 *
 * Saudi bank messages come in two broad shapes:
 *   1. "label: value" lines   (شراء\nبطاقة:4567;مدى\nمبلغ:SAR 45.50\nلدى:JAHEZ …)
 *   2. a single sentence      (Purchase of SAR 89.75 at JAHEZ with card ending 3344 on …)
 *
 * The generic extractors below handle both shapes in Arabic and English.
 * Bank patterns (banks.ts) only identify the bank and resolve ambiguities;
 * see README → "Adding a new bank SMS format".
 */
import { BANKS, detectBank, findBank } from "./banks";
import { maskSensitive } from "./mask";
import { normalizeSms, splitMessages } from "./normalize";
import type {
  BankPattern,
  FailedParse,
  ParseResult,
  ParseWarning,
  ParsedTransaction,
  PaymentMethod,
  TxnKind,
} from "./types";

export interface ParseOptions {
  /** Used when a message has no date. Defaults to the current time. */
  now?: Date;
  /** Bank to assume when none is detected (chosen by the user in the UI). */
  defaultBank?: string | null;
  /** Bank registry; injectable for tests. */
  banks?: BankPattern[];
}

const MAX_SMS_LENGTH = 1000;
/** Saudi Arabia is UTC+3 all year (no DST). */
const RIYADH_OFFSET_HOURS = 3;

// ---------------------------------------------------------------------------
// Keyword tables
// ---------------------------------------------------------------------------

const OTP_RE =
  /\b(?:OTP|one[- ]time (?:pass(?:word|code)?|code)|verification code|activation code|passcode)\b|رمز التحقق|رمز التفعيل|كلمة المرور المؤقتة|رمز الدخول|لا تشارك(?:ه)? (?:هذا )?(?:الرمز|رمز)/i;

const DECLINED_RE =
  /\b(?:declined|rejected|unsuccessful|failed|insufficient)\b|مرفوض|رفض|لم تتم|لم تنجح|غير ناجحة|فشل|غير كاف/i;

/** Ordered: the first kind whose regex matches wins. */
const KIND_RULES: Array<[TxnKind, RegExp]> = [
  ["refund", /\b(?:refund(?:ed)?|reversal|reversed|returned|cash ?back)\b|مسترد|مسترجع|استرداد|استرجاع|ارجاع|إرجاع|عكس/i],
  ["withdrawal", /\b(?:ATM|withdrawal|withdrawn|cash withdraw)\b|سحب|صراف/i],
  ["deposit", /\b(?:credited|deposit(?:ed)?|received|incoming|salary|payroll)\b|إيداع|ايداع|وارد|استلام|استلمت|راتب|تم إضافة|تمت إضافة|اضافة رصيد|إضافة رصيد/i],
  ["transfer", /\b(?:transfer(?:red)?|sent|remittance|sarie)\b|حوال|تحويل|حولت|صادرة|إرسال|ارسال/i],
  ["purchase", /\b(?:purchase[ds]?|POS|payment|paid|pay|spent|online|e-?commerce|debit(?:ed)?|used for|charged)\b|شراء|مشتريات|دفع|سداد|نقاط البيع|خصم|مدفوعات|تم استخدام/i],
];

/** The transaction kind suggested by keywords in a text (SMS or statement description). */
export function detectKind(text: string): TxnKind | null {
  for (const [kind, re] of KIND_RULES) if (re.test(text)) return kind;
  return null;
}

// ---------------------------------------------------------------------------
// Amounts & currencies
// ---------------------------------------------------------------------------

const SAR_TOKENS = String.raw`SAR|SR|ر\.\s?س\.?|ريال(?:\s?سعودي)?`;
const FOREIGN_TOKENS = String.raw`USD|US\$|EUR|GBP|AED|KWD|BHD|QAR|OMR|EGP|JOD|TRY|INR|CNY|JPY|درهم|دولار|يورو|جنيه|\$|€|£`;
const CUR = `(?:${SAR_TOKENS}|${FOREIGN_TOKENS})`;
const NUM = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?`;

/** Currency before the number: "SAR 45.50", "SAR:45.50" */
const AMOUNT_CUR_FIRST = new RegExp(`(?<![A-Za-z\\u0600-\\u06FF])(${CUR}) *:? *(${NUM})(?![\\d.,]*\\d)`, "gi");
/** Number before the currency: "45.50 ريال", "32.00 SAR" */
const AMOUNT_CUR_LAST = new RegExp(`(?<![\\d.,])(${NUM}) *(${CUR})(?![A-Za-z])`, "gi");
/** Labeled amount without currency: "مبلغ: 45.50", "Amount 45.50" */
const AMOUNT_LABELED = new RegExp(
  `(?:amount|amt|المبلغ|مبلغ|بمبلغ|بقيمة|قيمة) *:? *(${NUM})(?![\\d.,]*\\d)`,
  "gi",
);

/** Words that mean "this number is not the transaction amount". */
const NOT_AMOUNT_CONTEXT = /balance|\bbal\b|avl|available|limit|fees?\b|vat|رصيد|الرصيد|المتاح|متاح|الحد|حد |رسوم|ضريبة/i;

const CURRENCY_MAP: Array<[RegExp, string]> = [
  [new RegExp(`^(?:${SAR_TOKENS})$`, "i"), "SAR"],
  [/^(?:USD|US\$|\$|دولار)$/i, "USD"],
  [/^(?:EUR|€|يورو)$/i, "EUR"],
  [/^(?:GBP|£|جنيه)$/i, "GBP"],
  [/^(?:AED|درهم)$/i, "AED"],
];

function currencyCode(token: string | undefined): string {
  if (!token) return "SAR";
  const t = token.trim();
  for (const [re, code] of CURRENCY_MAP) if (re.test(t)) return code;
  return /^[A-Z]{3}$/i.test(t) ? t.toUpperCase() : "SAR";
}

interface AmountCandidate {
  index: number;
  end: number;
  value: number;
  currency: string;
}

function findAmounts(text: string): AmountCandidate[] {
  const found: AmountCandidate[] = [];
  const push = (index: number, len: number, num: string, cur: string | undefined) => {
    const value = Number(num.replace(/,/g, ""));
    if (!Number.isFinite(value) || value <= 0) return;
    // Ignore a match overlapping one we already have (same number seen twice).
    if (found.some((f) => index < f.end && index + len > f.index)) return;
    found.push({ index, end: index + len, value, currency: currencyCode(cur) });
  };
  for (const m of text.matchAll(AMOUNT_CUR_FIRST)) push(m.index!, m[0].length, m[2], m[1]);
  for (const m of text.matchAll(AMOUNT_CUR_LAST)) push(m.index!, m[0].length, m[1], m[2]);
  for (const m of text.matchAll(AMOUNT_LABELED)) push(m.index!, m[0].length, m[1], undefined);
  found.sort((a, b) => a.index - b.index);

  // Drop balances / limits / fees: look at the ~25 chars before each amount
  // on the same line (and not further back than the previous amount).
  return found.filter((c, i) => {
    const lineStart = text.lastIndexOf("\n", c.index - 1) + 1;
    const prevEnd = i > 0 ? found[i - 1].end : 0;
    const from = Math.max(lineStart, prevEnd, c.index - 25);
    return !NOT_AMOUNT_CONTEXT.test(text.slice(from, c.index));
  });
}

/**
 * Pick the charged amount. For foreign purchases banks often show both the
 * original and the SAR amount; the SAR one is what left the account.
 */
function pickAmount(cands: AmountCandidate[]): AmountCandidate | undefined {
  if (cands.length === 0) return undefined;
  const first = cands[0];
  if (first.currency !== "SAR") {
    const sar = cands.find((c) => c.currency === "SAR");
    if (sar) return sar;
  }
  return first;
}

// ---------------------------------------------------------------------------
// Card / account last 4
// ---------------------------------------------------------------------------

const CARD_PATTERNS: RegExp[] = [
  // Al Rajhi style "4567;mada" / "4567;مدى"
  /(?<![\d.,])(\d{4})\s*;\s*(?:mada|مدى|visa|فيزا|master|ماستر|credit|ائتمان|apple|ابل|أبل)/i,
  // "ending 3344" / "المنتهية ب 3344"
  /(?:ending(?:\s+(?:with|in))?|ends with|المنتهية\s?ب|المنتهي\s?ب|ينتهي\s?ب)\s*:?\s*[*xX•]*(\d{4})(?![\d.,]*\d)/i,
  // Masked: "****3344", "**3344"
  /[*xX•]{2,}(\d{4})(?![\d.,]*\d)/,
  // Keyword followed (closely) by 4 digits: "card 3344", "بطاقة: 3344", "حساب 6655"
  /(?:card|بطاقة|البطاقة|بطاقتك|account|acct|a\/c|acc|حساب|الحساب|حسابك)[^\n\d]{0,15}?(?<![\d.,])(\d{4})(?![\d.,]*\d)/i,
];

function findCardLast4(text: string): string | null {
  for (const re of CARD_PATTERNS) {
    const m = re.exec(text);
    if (!m) continue;
    // Reject if a currency token sits between keyword and digits ("card purchase SAR 1250").
    if (new RegExp(CUR, "i").test(m[0].slice(0, m[0].length - 4))) continue;
    return m[1];
  }
  return null;
}

// ---------------------------------------------------------------------------
// Payment method
// ---------------------------------------------------------------------------

function findPaymentMethod(text: string, kind: TxnKind, bank: string | null): PaymentMethod | null {
  if (/apple\s?pay|ابل\s?باي|أبل\s?باي/i.test(text)) return "apple_pay";
  if (bank === "stcpay" || bank === "urpay" || bank === "barq") return "wallet";
  if (kind === "withdrawal") return "cash";
  if (/\bmada\b|مدى/i.test(text)) return "mada";
  if (kind === "transfer" || kind === "deposit") return "bank_transfer";
  if (/visa|master\s?card|credit card|فيزا|ماستر|ائتمان/i.test(text)) return "card";
  if (/card|بطاقة/i.test(text)) return "card";
  return null;
}

// ---------------------------------------------------------------------------
// Merchant / counterparty
// ---------------------------------------------------------------------------

type Role = "merchant" | "to" | "from";

/** "label: value" line labels, normalized to lowercase. */
const LABELS: Record<Role, string[]> = {
  merchant: [
    "at", "merchant", "merchant name", "store", "location", "place",
    "لدى", "المتجر", "التاجر", "اسم التاجر", "عند", "الموقع", "المكان", "الجهة", "نقطة البيع",
  ],
  to: [
    "to", "beneficiary", "beneficiary name", "recipient",
    "إلى", "الى", "المستفيد", "اسم المستفيد", "لصالح", "المحول له", "المحول إليه",
  ],
  from: ["from", "sender", "sender name", "من", "المرسل", "اسم المرسل", "المحول"],
};

const STOP = String.raw`(?=\s+(?:on|using|via|with|by|for|card|credited|debited|from|to|at|ref|balance|avl|available|amount)\b|\s+(?:في|بتاريخ|يوم|بمبلغ|مبلغ|من|عبر|بواسطة|ببطاقة|بطاقة|رصيد|الساعة|المبلغ)(?=\s|:|$)|[.,،;!]\s|[.;!]?\s*\n|[.;!]?\s*$|\s+\d{1,4}[-/.]\d{1,2}[-/.])`;

const INLINE: Record<Role, RegExp[]> = {
  merchant: [
    new RegExp(String.raw`\b(?:at|@)\s+([^\n]+?)${STOP}`, "gi"),
    new RegExp(String.raw`(?:لدى|عند|في متجر|من متجر)\s*:?\s+([^\n]+?)${STOP}`, "g"),
  ],
  to: [
    new RegExp(String.raw`\bto\s+(?!(?:your|card|account|acc|a\/c)\b)([^\n]+?)${STOP}`, "gi"),
    new RegExp(String.raw`(?:إلى|الى|لصالح|للمستفيد)\s*:?\s+([^\n]+?)${STOP}`, "g"),
  ],
  from: [
    new RegExp(String.raw`\bfrom\s+(?!(?:your|card|account|acc|a\/c)\b)([^\n]+?)${STOP}`, "gi"),
    new RegExp(String.raw`(?:^|\s)من\s+(?!حساب|بطاقة|رصيد|الحساب|البطاقة)([^\n]+?)${STOP}`, "g"),
  ],
};

/** Bill payments: "سداد فاتورة الكهرباء SEC بمبلغ …", "Bill payment to STC for …" */
const BILLER_RE =
  /(?:سداد\s+فاتورة|سداد|bill payment(?:\s+to)?)\s*:?\s*([^\n]+?)(?=\s+(?:بمبلغ|مبلغ|for|SAR|ريال|من\s+حساب|from|on|في|بتاريخ)\b|\s+(?:بمبلغ|مبلغ|في|بتاريخ)(?=\s|$)|\s+\d|\n|$)/i;

const ROLE_ORDER: Record<TxnKind, Role[]> = {
  purchase: ["merchant", "from", "to"],
  refund: ["merchant", "from"],
  withdrawal: ["merchant"],
  deposit: ["from", "merchant"],
  transfer: ["to", "merchant"],
  other: ["merchant", "to", "from"],
};

/** Returns a cleaned merchant name, or null when the value is not a name. */
function cleanMerchant(value: string): string | null {
  let v = value
    .replace(/\s+(?:on|في|بتاريخ)\s+\d.*$/i, "") // trailing " on 08/12/2024 …"
    .replace(/\s+\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}.*$/, "") // trailing date
    .replace(/\s+\d{1,2}:\d{2}.*$/, "") // trailing time
    .replace(/^[\s:\-–—*]+|[\s:\-–—.,،;]+$/g, "")
    .trim();
  if (!v) return null;
  // Account / card numbers, masked numbers, amounts or times are not names.
  if (/^[\d\s*xX•;:.,\-/]+$/.test(v)) return null;
  if (/^\d{1,2}:\d{2}/.test(v)) return null;
  if (/^(?:حساب|الحساب|بطاقة|البطاقة|account|card|your)\b/i.test(v)) return null;
  if (new RegExp(`^(?:${CUR})\\s*\\d`, "i").test(v)) return null;
  if (v.length > 80) v = v.slice(0, 80).trim();
  return v;
}

function labeledValues(text: string): Array<{ label: string; value: string }> {
  const out: Array<{ label: string; value: string }> = [];
  for (const line of text.split("\n")) {
    const m = /^([^:\n\d]{1,25}?)\s*:\s*(.+)$/.exec(line);
    if (m) out.push({ label: m[1].trim().toLowerCase(), value: m[2].trim() });
  }
  return out;
}

function findMerchant(text: string, kind: TxnKind): string | null {
  const labeled = labeledValues(text);
  const roles = ROLE_ORDER[kind];

  // 1) "label: value" lines, in role priority order
  for (const role of roles) {
    for (const { label, value } of labeled) {
      if (!LABELS[role].includes(label)) continue;
      const v = cleanMerchant(value);
      if (v) return v;
    }
  }
  // 2) inline sentence patterns
  for (const role of roles) {
    for (const re of INLINE[role]) {
      for (const m of text.matchAll(re)) {
        const v = cleanMerchant(m[1]);
        if (v) return v;
      }
    }
  }
  // 3) bill payments
  const bill = BILLER_RE.exec(text);
  if (bill) return cleanMerchant(bill[1]);
  return null;
}

// ---------------------------------------------------------------------------
// Date & time (bank times are Asia/Riyadh)
// ---------------------------------------------------------------------------

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
  يناير: 1, فبراير: 2, مارس: 3, أبريل: 4, ابريل: 4, مايو: 5, يونيو: 6, يوليو: 7,
  أغسطس: 8, اغسطس: 8, سبتمبر: 9, أكتوبر: 10, اكتوبر: 10, نوفمبر: 11, ديسمبر: 12,
};

const DATE_NUMERIC = /(?<![\d.,])(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})(?![\d.,]*\d)/;
const DATE_NAMED = new RegExp(
  String.raw`(?<!\d)(\d{1,2})[-\s]?(${Object.keys(MONTHS).join("|")})[a-z]*[-\s,]*(\d{2,4})(?!\d)`,
  "i",
);
const TIME_RE =
  /(?<![\d.])(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(a\.?m\.?|p\.?m\.?|صباحاً|صباحا|مساءً|مساء|ص|م)(?=$|[\s.,،)]))?/i;

function validYmd(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const fullYear = (y: number) => (y < 100 ? 2000 + y : y);

function resolveNumericDate(
  a: string,
  b: string,
  c: string,
  order: "DMY" | "YMD",
): [number, number, number] | null {
  const [na, nb, nc] = [Number(a), Number(b), Number(c)];
  const ymd: [number, number, number] = [fullYear(na), nb, nc];
  const dmy: [number, number, number] = [fullYear(nc), nb, na];
  if (a.length === 4 || na > 31) return validYmd(...ymd) ? ymd : null;
  if (c.length === 4 || nc > 31) return validYmd(...dmy) ? dmy : null;
  const [first, second] = order === "YMD" ? [ymd, dmy] : [dmy, ymd];
  if (validYmd(...first)) return first;
  return validYmd(...second) ? second : null;
}

function findDate(text: string, order: "DMY" | "YMD"): Date | null {
  let ymd: [number, number, number] | null = null;
  let after = 0;

  const named = DATE_NAMED.exec(text);
  if (named) {
    const month = MONTHS[named[2].toLowerCase()] ?? MONTHS[named[2]];
    const y = fullYear(Number(named[3]));
    if (month && validYmd(y, month, Number(named[1]))) {
      ymd = [y, month, Number(named[1])];
      after = named.index + named[0].length;
    }
  }
  if (!ymd) {
    const num = DATE_NUMERIC.exec(text);
    if (num) {
      ymd = resolveNumericDate(num[1], num[2], num[3], order);
      after = num.index + num[0].length;
    }
  }
  if (!ymd) return null;

  // Prefer a time right after the date, else anywhere in the message.
  const t = TIME_RE.exec(text.slice(after)) ?? TIME_RE.exec(text);
  let hours = 12; // no time -> midday keeps the calendar date stable in any timezone
  let minutes = 0;
  let seconds = 0;
  if (t) {
    hours = Number(t[1]);
    minutes = Number(t[2]);
    seconds = t[3] ? Number(t[3]) : 0;
    const suffix = t[4]?.toLowerCase().replace(/\./g, "");
    const pm = suffix === "pm" || (suffix !== undefined && /^(?:م|مساء|مساءً)$/.test(suffix));
    const am = suffix === "am" || (suffix !== undefined && /^(?:ص|صباحا|صباحاً)$/.test(suffix));
    if (pm && hours < 12) hours += 12;
    if (am && hours === 12) hours = 0;
    if (hours > 23 || minutes > 59 || seconds > 59) {
      hours = 12;
      minutes = 0;
      seconds = 0;
    }
  }
  const [y, m, d] = ymd;
  return new Date(Date.UTC(y, m - 1, d, hours - RIYADH_OFFSET_HOURS, minutes, seconds));
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

function fail(raw: string, reason: FailedParse["reason"]): FailedParse {
  return { ok: false, raw: raw.slice(0, MAX_SMS_LENGTH), reason };
}

/** Parse a single SMS message. Never throws. */
export function parseSms(input: string, options: ParseOptions = {}): ParseResult {
  const banks = options.banks ?? BANKS;
  // Normalize first (so Arabic digits are visible to the masker), then mask.
  const text = maskSensitive(normalizeSms(input));
  if (text.length > MAX_SMS_LENGTH) return fail(text, "too_long");

  if (OTP_RE.test(text)) return fail(text, "not_transaction");
  if (DECLINED_RE.test(text)) return fail(text, "declined");

  const kind: TxnKind = KIND_RULES.find(([, re]) => re.test(text))?.[0] ?? "other";

  const amounts = findAmounts(text);
  const amount = pickAmount(amounts);
  if (!amount) return fail(text, "no_amount");

  const cardLast4 = findCardLast4(text);

  // Promotions ("20% cashback up to SAR 100") mention amounts but no account.
  if (/\d\s?%/.test(text) && !cardLast4) return fail(text, "not_transaction");

  const merchant = findMerchant(text, kind);
  // Without a transaction keyword or a counterparty this is not a transaction.
  if (kind === "other" && !merchant) return fail(text, "not_transaction");

  const bankPattern = detectBank(text, banks) ?? findBank(options.defaultBank ?? null);
  const warnings: ParseWarning[] = [];

  const date = findDate(text, bankPattern?.dateOrder ?? "DMY");
  if (!date) warnings.push("date_missing");
  if (!merchant) warnings.push("merchant_missing");
  if (amount.currency !== "SAR") warnings.push("foreign_currency");
  if (!bankPattern) warnings.push("bank_unknown");
  if ((text.match(/(?:^|\n)\s*(?:amount|المبلغ|مبلغ)\s*:/gim) ?? []).length > 1) {
    warnings.push("multiple_amounts");
  }

  let parsed: ParsedTransaction = {
    ok: true,
    raw: text,
    amount: Math.round(amount.value * 100) / 100,
    currency: amount.currency,
    merchant,
    occurredAt: (date ?? options.now ?? new Date()).toISOString(),
    kind,
    type: kind === "deposit" || kind === "refund" ? "income" : "expense",
    cardLast4,
    bank: bankPattern?.id ?? null,
    paymentMethod: findPaymentMethod(text, kind, bankPattern?.id ?? null),
    warnings,
  };
  if (bankPattern?.refine) parsed = bankPattern.refine(text, parsed);
  return parsed;
}

/** Split a paste into messages and parse each one. */
export function parseMany(paste: string, options: ParseOptions = {}): ParseResult[] {
  const now = options.now ?? new Date();
  return splitMessages(paste).map((m) => parseSms(m, { ...options, now }));
}
