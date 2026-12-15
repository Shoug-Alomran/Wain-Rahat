/**
 * Bank statement parsing: turn a table (rows of cells, from CSV, Excel or a
 * PDF) into transactions. Works for any bank by recognising the usual column
 * headers in Arabic and English; the user can correct the mapping.
 *
 * Pure functions, no browser or server APIs: unit-tested.
 */
import { fromLocalInputValue } from "@/lib/dates";
import { detectKind } from "@/lib/sms/parse";
import { toAsciiDigits } from "@/lib/sms/normalize";
import type { TxnKind } from "@/lib/types";

export type Table = string[][];

export const FIELDS = ["date", "description", "debit", "credit", "amount", "balance"] as const;
export type Field = (typeof FIELDS)[number];
/** Column index for each field (null = not present). */
export type Mapping = Record<Field, number | null>;

export type DateOrder = "DMY" | "MDY" | "YMD";
/** For a single signed amount column: which sign means money out. */
export type AmountSign = "negative-out" | "positive-out";

export interface StatementRow {
  /** Index of the source row in the table (for stable keys / dedup). */
  line: number;
  /** ISO instant. Date-only rows are placed at 12:00 Riyadh time. */
  occurredAt: string;
  dateOnly: boolean;
  description: string;
  merchant: string | null;
  amount: number;
  type: "expense" | "income";
  kind: TxnKind;
  /** Running balance after this row, when the statement has one. */
  balance: number | null;
}

// --------------------------------------------------------------- headers ---

/**
 * Header keywords per field, checked in this order so that e.g. "Credit
 * balance" is a balance and "Transaction date" is a date, not a description.
 */
const HEADER_RULES: Array<[Field, RegExp]> = [
  ["balance", /balance|\bbal\b|الرصيد|رصيد/i],
  ["date", /date|تاريخ|التاريخ/i],
  ["debit", /debit|withdraw|paid out|money out|\bout\b|مدين|المدين|سحب|مسحوب|المسحوبات|خصم|^\s*منه\s*$/i],
  ["credit", /credit|deposit|paid in|money in|\bin\b|دائن|الدائن|ايداع|إيداع|الإيداعات|الايداعات|^\s*له\s*$/i],
  ["amount", /amount|value|المبلغ|مبلغ|القيمة/i],
  ["description", /descr|detail|narrat|particular|transaction|merchant|remark|memo|reference|البيان|بيان|التفاصيل|تفاصيل|الوصف|وصف|العملية|نوع العملية|ملاحظات/i],
];

const clean = (s: unknown) =>
  toAsciiDigits(String(s ?? ""))
    .replace(/[‎‏‪-‮⁦-⁩]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Map header cells to fields. Each field and each column is used once. */
export function mapHeader(cells: string[]): Mapping {
  const mapping: Mapping = { date: null, description: null, debit: null, credit: null, amount: null, balance: null };
  const used = new Set<number>();
  for (const [field, re] of HEADER_RULES) {
    for (let i = 0; i < cells.length; i++) {
      if (used.has(i)) continue;
      const c = clean(cells[i]);
      if (!c || c.length > 40) continue;
      if (re.test(c)) {
        mapping[field] = i;
        used.add(i);
        break;
      }
    }
  }
  return mapping;
}

/** How header-like a row is: the number of fields recognised (0 if unusable). */
export function headerScore(cells: string[]): number {
  const m = mapHeader(cells);
  const hasMoney = m.amount !== null || m.debit !== null || m.credit !== null;
  if (m.date === null || !hasMoney) return 0;
  return FIELDS.filter((f) => m[f] !== null).length;
}

/** Find the header row in the first rows of a table. */
export function findHeader(table: Table, scan = 60): { row: number; mapping: Mapping } | null {
  let best: { row: number; mapping: Mapping; score: number } | null = null;
  for (let r = 0; r < Math.min(scan, table.length); r++) {
    const score = headerScore(table[r]);
    if (score > (best?.score ?? 0)) best = { row: r, mapping: mapHeader(table[r]), score };
  }
  return best ? { row: best.row, mapping: best.mapping } : null;
}

// --------------------------------------------------------------- amounts ---

/**
 * Parse a money cell: "1,250.00", "(45.50)", "45.50-", "-45.50", "45.50 DR",
 * "١٬٢٥٠٫٠٠", "SAR 12". Returns a signed number, or null when empty.
 */
export function parseAmount(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  let s = toAsciiDigits(String(value ?? ""))
    .replace(/[‎‏‪-‮⁦-⁩]/g, "")
    .replace(/٫/g, ".")
    .replace(/[٬\s ]/g, "")
    .trim();
  if (!s || /^[-–—.]+$/.test(s)) return null;
  let sign = 1;
  if (/^\(.*\)$/.test(s)) {
    sign = -1;
    s = s.slice(1, -1);
  }
  if (/(DR|D|مدين)$/i.test(s)) {
    sign = -1;
    s = s.replace(/(DR|D|مدين)$/i, "");
  } else if (/(CR|C|دائن)$/i.test(s)) {
    s = s.replace(/(CR|C|دائن)$/i, "");
  }
  s = s.replace(/SAR|ر\.?س\.?|ريال|SR/gi, "");
  if (/-$/.test(s)) {
    sign = -sign;
    s = s.slice(0, -1);
  }
  if (/^[-−–]/.test(s)) {
    sign = -sign;
    s = s.slice(1);
  }
  if (s.startsWith("+")) s = s.slice(1);
  // Thousands separators: "1,250.00" / "1.250,00" (rare in KSA, but handled).
  if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s) * sign;
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

// ----------------------------------------------------------------- dates ---

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
  january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  يناير: 1, فبراير: 2, مارس: 3, أبريل: 4, ابريل: 4, إبريل: 4, مايو: 5, يونيو: 6, يوليو: 7, أغسطس: 8, اغسطس: 8,
  سبتمبر: 9, أكتوبر: 10, اكتوبر: 10, نوفمبر: 11, ديسمبر: 12,
};

const pad = (n: number) => String(n).padStart(2, "0");
const fullYear = (y: number) => (y < 100 ? 2000 + y : y);
const valid = (y: number, m: number, d: number) => {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
};

/** Guess the numeric date order from sample values ("13/02/2025" ⇒ DMY). */
export function detectDateOrder(samples: unknown[]): DateOrder {
  let dmy = 0;
  let mdy = 0;
  for (const v of samples) {
    const s = clean(v);
    if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/.test(s)) return "YMD";
    const m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/);
    if (!m) continue;
    if (Number(m[1]) > 12) dmy++;
    if (Number(m[2]) > 12) mdy++;
  }
  return mdy > dmy ? "MDY" : "DMY"; // Saudi banks write day first
}

/**
 * Parse a statement date cell into a Riyadh-time instant. Accepts JS Dates
 * (from Excel), Excel serial numbers, numeric dates in the given order,
 * ISO dates and "12 Mar 2025" / "12 مارس 2025", optionally with a time.
 */
export function parseStatementDate(value: unknown, order: DateOrder): { date: Date; dateOnly: boolean } | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y = value.getFullYear();
    const m = value.getMonth() + 1;
    const d = value.getDate();
    const hasTime = value.getHours() !== 0 || value.getMinutes() !== 0;
    return toInstant(y, m, d, hasTime ? value.getHours() : null, hasTime ? value.getMinutes() : 0);
  }
  if (typeof value === "number" && value > 30000 && value < 80000) {
    // Excel serial date (days since 1899-12-30).
    const ms = Math.round((value - 25569) * 86400_000);
    const d = new Date(ms);
    const frac = value % 1;
    return toInstant(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), frac ? d.getUTCHours() : null, frac ? d.getUTCMinutes() : 0);
  }
  const s = clean(value).toLowerCase();
  if (!s) return null;

  let y = 0;
  let m = 0;
  let d = 0;
  let rest = "";
  let match: RegExpMatchArray | null;
  if ((match = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(.*)$/))) {
    [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
    rest = match[4];
  } else if ((match = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(.*)$/))) {
    const a = Number(match[1]);
    const b = Number(match[2]);
    y = fullYear(Number(match[3]));
    [d, m] = order === "MDY" ? [b, a] : [a, b];
    rest = match[4];
  } else if ((match = s.match(/^(\d{1,2})[-\s/.]*([a-z؀-ۿ]+)[-\s/.,]*(\d{2,4})(.*)$/))) {
    d = Number(match[1]);
    m = MONTHS[match[2]] ?? 0;
    y = fullYear(Number(match[3]));
    rest = match[4];
  } else if ((match = s.match(/^([a-z]+)[\s.]+(\d{1,2}),?\s+(\d{4})(.*)$/))) {
    m = MONTHS[match[1]] ?? 0;
    d = Number(match[2]);
    y = Number(match[3]);
    rest = match[4];
  } else {
    return null;
  }
  if (!valid(y, m, d)) return null;

  const t = rest.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm|ص|م)?/i);
  if (!t) return toInstant(y, m, d, null, 0);
  let h = Number(t[1]);
  const mer = t[3]?.toLowerCase();
  if ((mer === "pm" || mer === "م") && h < 12) h += 12;
  if ((mer === "am" || mer === "ص") && h === 12) h = 0;
  return toInstant(y, m, d, h, Number(t[2]));
}

function toInstant(y: number, m: number, d: number, h: number | null, min: number) {
  if (!valid(y, m, d)) return null;
  const date = fromLocalInputValue(`${y}-${pad(m)}-${pad(d)}T${pad(h ?? 12)}:${pad(min)}`);
  return date ? { date, dateOnly: h === null } : null;
}

// ----------------------------------------------------------- description ---

const NOISE = [
  /\b(?:POS|PURCHASE|PURCHASES|E-?COMMERCE|ONLINE|MADA|ATHEER|VISA|MASTERCARD|APPLE ?PAY|DEBIT CARD|CARD|TRX|TXN|REF|REFERENCE|NO\.?|SAR|KSA|SA)\b/gi,
  /عملية شراء|شراء عبر الإنترنت|شراء|نقاط البيع|مدى|بطاقة|رقم|مرجع|المرجع/g,
  /\d{1,2}[/:.-]\d{1,2}(?:[/:.-]\d{2,4})?/g, // dates / times
  /\*+\d{2,4}|\d{4,}\*+\d*|(?<![A-Za-z])\d{3,}(?![A-Za-z])/g, // card masks, references, terminal ids
];

/** Turn a statement description into a short merchant-like label. */
export function merchantFromDescription(description: string): string | null {
  let s = description;
  for (const re of NOISE) s = s.replace(re, " ");
  s = s.replace(/[|:#,;_]+/g, " ").replace(/\s+/g, " ").trim();
  s = s.replace(/^[-–—.\s]+|[-–—.\s]+$/g, "");
  if (s.length < 2) return null;
  return s.slice(0, 80);
}

function kindFor(description: string, type: "expense" | "income"): TxnKind {
  const k = detectKind(description);
  if (type === "income") return k === "refund" || k === "transfer" ? k : "deposit";
  if (k === "withdrawal" || k === "transfer") return k;
  return "purchase";
}

// ------------------------------------------------------------------ rows ---

export interface RowOptions {
  order: DateOrder;
  amountSign: AmountSign;
  /** PDFs: a row without a date continues the previous row's description. */
  mergeContinuation?: boolean;
}

/**
 * Build transactions from the data rows under the header. Rows without a
 * valid date and amount (opening balance, totals, page footers) are skipped.
 */
export function rowsFromTable(
  table: Table,
  headerRow: number,
  mapping: Mapping,
  options: RowOptions,
): { rows: StatementRow[]; skipped: number } {
  const rows: StatementRow[] = [];
  let skipped = 0;
  const cell = (r: string[], f: Field) => (mapping[f] === null ? "" : (r[mapping[f]!] ?? ""));

  for (let i = headerRow + 1; i < table.length; i++) {
    const r = table[i];
    if (!r || r.every((c) => !clean(c))) continue;
    // A repeated header (multi-page PDFs/exports).
    if (headerScore(r) >= 2 && !parseStatementDate(cell(r, "date"), options.order)) continue;

    const when = parseStatementDate(cell(r, "date"), options.order);
    const description = clean(cell(r, "description"));
    if (!when) {
      const prev = rows[rows.length - 1];
      if (options.mergeContinuation && prev && description && !parseAmount(cell(r, "amount") || cell(r, "debit") || cell(r, "credit"))) {
        prev.description = `${prev.description} ${description}`.trim().slice(0, 300);
        prev.merchant = merchantFromDescription(prev.description);
        prev.kind = kindFor(prev.description, prev.type);
      } else {
        skipped++;
      }
      continue;
    }

    let signed: number | null = null;
    if (mapping.debit !== null || mapping.credit !== null) {
      const debit = parseAmount(cell(r, "debit"));
      const credit = parseAmount(cell(r, "credit"));
      if (debit) signed = -Math.abs(debit);
      else if (credit) signed = Math.abs(credit);
    }
    if (signed === null && mapping.amount !== null) {
      const a = parseAmount(cell(r, "amount"));
      if (a) signed = options.amountSign === "positive-out" ? -a : a;
    }
    if (!signed) {
      skipped++;
      continue;
    }
    const type = signed < 0 ? "expense" : "income";
    rows.push({
      line: i,
      occurredAt: when.date.toISOString(),
      dateOnly: when.dateOnly,
      description: description.slice(0, 300),
      merchant: merchantFromDescription(description),
      amount: Math.abs(signed),
      type,
      kind: kindFor(description, type),
      balance: parseAmount(cell(r, "balance")),
    });
  }
  return { rows, skipped };
}

/**
 * The statement's closing balance: the running balance on the latest row,
 * respecting the file's order (statements may be newest-first).
 */
export function closingBalance(rows: StatementRow[]): { amount: number; at: string } | null {
  const withBal = rows.filter((r) => r.balance !== null);
  if (!withBal.length) return null;
  const ascending = withBal[0].occurredAt <= withBal[withBal.length - 1].occurredAt;
  const latest = ascending ? withBal[withBal.length - 1] : withBal[0];
  return { amount: latest.balance!, at: latest.occurredAt };
}

/** Column names for the mapping UI: the header cells, or "Column N". */
export function columnLabels(table: Table, headerRow: number | null): string[] {
  const width = Math.max(0, ...table.slice(0, 80).map((r) => r.length));
  return Array.from({ length: width }, (_, i) => {
    const h = headerRow === null ? "" : clean(table[headerRow]?.[i]);
    return h || `#${i + 1}`;
  });
}
