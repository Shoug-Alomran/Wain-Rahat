/**
 * Pure analytics over a user's transactions. Everything here is computed
 * in memory from rows already filtered by RLS — personal transaction volumes
 * are small (thousands of rows), so this stays fast and easy to test.
 */
import { normalizeMerchant } from "@/lib/categorize";
import {
  type DateRange,
  type Granularity,
  addDays,
  addMonths,
  bucketStart,
  daysInRange,
  localParts,
  nextBucket,
  startOfDay,
} from "@/lib/dates";

export interface TxnRow {
  id: string;
  amount: number | string;
  type: "expense" | "income";
  kind: string;
  category_id: string | null;
  merchant: string | null;
  occurred_at: string;
}

const amt = (t: TxnRow) => Number(t.amount);
const inRange = (t: TxnRow, r: DateRange) => {
  const ts = new Date(t.occurred_at).getTime();
  return ts >= r.from.getTime() && ts < r.to.getTime();
};
const round2 = (n: number) => Math.round(n * 100) / 100;

export interface Summary {
  spent: number;
  income: number;
  net: number;
  count: number;
  avgDaily: number;
}

/**
 * Totals for the range. Average daily spend divides by the days elapsed so
 * far (a month that is half over is averaged over its first half).
 */
export function summarize(rows: TxnRow[], range: DateRange, now: Date): Summary {
  let spent = 0;
  let income = 0;
  let count = 0;
  for (const t of rows) {
    if (!inRange(t, range)) continue;
    count++;
    if (t.type === "expense") spent += amt(t);
    else income += amt(t);
  }
  const effectiveTo = now < range.to && now > range.from ? new Date(startOfDay(now).getTime() + 86_400_000) : range.to;
  const days = daysInRange({ from: range.from, to: effectiveTo });
  return {
    spent: round2(spent),
    income: round2(income),
    net: round2(income - spent),
    count,
    avgDaily: round2(spent / days),
  };
}

/** Relative change, or null when there is nothing to compare against. */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return (current - previous) / previous;
}

export interface SeriesPoint {
  /** ISO start of the bucket. */
  bucket: string;
  spent: number;
  income: number;
}

/** Spending & income per bucket, with empty buckets filled with zeros. */
export function timeSeries(rows: TxnRow[], range: DateRange, g: Granularity): SeriesPoint[] {
  const points = new Map<number, SeriesPoint>();
  for (let b = bucketStart(range.from, g); b < range.to; b = nextBucket(b, g)) {
    points.set(b.getTime(), { bucket: b.toISOString(), spent: 0, income: 0 });
  }
  for (const t of rows) {
    if (!inRange(t, range)) continue;
    const p = points.get(bucketStart(new Date(t.occurred_at), g).getTime());
    if (!p) continue;
    if (t.type === "expense") p.spent = round2(p.spent + amt(t));
    else p.income = round2(p.income + amt(t));
  }
  return [...points.values()];
}

export interface CategoryTotal {
  categoryId: string | null;
  spent: number;
  count: number;
}

export function spendingByCategory(rows: TxnRow[], range: DateRange): CategoryTotal[] {
  const map = new Map<string | null, CategoryTotal>();
  for (const t of rows) {
    if (t.type !== "expense" || !inRange(t, range)) continue;
    const c = map.get(t.category_id) ?? { categoryId: t.category_id, spent: 0, count: 0 };
    c.spent = round2(c.spent + amt(t));
    c.count++;
    map.set(t.category_id, c);
  }
  return [...map.values()].sort((a, b) => b.spent - a.spent);
}

export interface MerchantTotal {
  merchant: string;
  spent: number;
  count: number;
}

/** Top merchants by spend; merchants are grouped by their normalized name. */
export function topMerchants(rows: TxnRow[], range: DateRange, limit = 8): MerchantTotal[] {
  const map = new Map<string, MerchantTotal>();
  for (const t of rows) {
    if (t.type !== "expense" || !inRange(t, range) || !t.merchant) continue;
    const key = normalizeMerchant(t.merchant);
    if (!key) continue;
    const m = map.get(key) ?? { merchant: t.merchant, spent: 0, count: 0 };
    m.spent = round2(m.spent + amt(t));
    m.count++;
    map.set(key, m);
  }
  return [...map.values()].sort((a, b) => b.spent - a.spent).slice(0, limit);
}

/** Total spend per weekday, index 0 = Sunday. */
export function spendingByWeekday(rows: TxnRow[], range: DateRange): number[] {
  const out = Array<number>(7).fill(0);
  for (const t of rows) {
    if (t.type !== "expense" || !inRange(t, range)) continue;
    const w = localParts(new Date(t.occurred_at)).weekday;
    out[w] = round2(out[w] + amt(t));
  }
  return out;
}

/** Total spend per hour of day (Riyadh), index 0 = midnight. */
export function spendingByHour(rows: TxnRow[], range: DateRange): number[] {
  const out = Array<number>(24).fill(0);
  for (const t of rows) {
    if (t.type !== "expense" || !inRange(t, range)) continue;
    const h = localParts(new Date(t.occurred_at)).hour;
    out[h] = round2(out[h] + amt(t));
  }
  return out;
}

export function biggestExpenses(rows: TxnRow[], range: DateRange, limit = 5): TxnRow[] {
  return rows
    .filter((t) => t.type === "expense" && inRange(t, range))
    .sort((a, b) => amt(b) - amt(a))
    .slice(0, limit);
}

// ---------------------------------------------------------------------------
// Recurring payments
// ---------------------------------------------------------------------------

export type Frequency = "weekly" | "monthly" | "yearly";

export interface RecurringPayment {
  merchant: string;
  frequency: Frequency;
  averageAmount: number;
  count: number;
  lastDate: string;
  nextDate: string;
  categoryId: string | null;
  /** Estimated cost per month, for ranking and totals. */
  monthlyCost: number;
}

const FREQUENCIES: Array<{ f: Frequency; min: number; max: number; perMonth: number }> = [
  { f: "weekly", min: 6, max: 8, perMonth: 52 / 12 },
  { f: "monthly", min: 26, max: 35, perMonth: 1 },
  { f: "yearly", min: 350, max: 380, perMonth: 1 / 12 },
];

/** Next expected payment: +7 days, +1 calendar month or +1 year. */
function nextOccurrence(last: Date, f: Frequency): Date {
  if (f === "weekly") return addDays(last, 7);
  return addMonths(last, f === "monthly" ? 1 : 12);
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Detect subscriptions & other recurring payments: same merchant, regular
 * interval (weekly / monthly / yearly) and a stable amount.
 *   * 3+ payments: intervals within the frequency band, amounts within ±20%.
 *   * 2 payments:  only monthly/yearly, amounts within ±5% (e.g. a new subscription).
 */
export function detectRecurring(rows: TxnRow[]): RecurringPayment[] {
  const groups = new Map<string, TxnRow[]>();
  for (const t of rows) {
    if (t.type !== "expense" || !t.merchant) continue;
    const key = normalizeMerchant(t.merchant);
    if (!key) continue;
    const g = groups.get(key) ?? [];
    g.push(t);
    groups.set(key, g);
  }

  const out: RecurringPayment[] = [];
  for (const txns of groups.values()) {
    if (txns.length < 2) continue;
    txns.sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));

    // Same-day duplicates (e.g. split payments) count once for interval purposes.
    const times = txns.map((t) => startOfDay(new Date(t.occurred_at)).getTime());
    const intervals: number[] = [];
    for (let i = 1; i < times.length; i++) {
      const days = (times[i] - times[i - 1]) / 86_400_000;
      if (days > 0) intervals.push(days);
    }
    if (intervals.length === 0) continue;

    const med = median(intervals);
    const band = FREQUENCIES.find((b) => med >= b.min && med <= b.max);
    if (!band) continue;
    const regular = intervals.filter((d) => d >= band.min * 0.85 && d <= band.max * 1.15).length;
    if (regular / intervals.length < 0.75) continue;

    const amounts = txns.map(amt);
    const avg = amounts.reduce((s, a) => s + a, 0) / amounts.length;
    const maxDev = Math.max(...amounts.map((a) => Math.abs(a - avg) / avg));
    if (txns.length === 2 ? band.f === "weekly" || maxDev > 0.05 : maxDev > 0.2) continue;

    const last = txns[txns.length - 1];
    const catCounts = new Map<string | null, number>();
    for (const t of txns) catCounts.set(t.category_id, (catCounts.get(t.category_id) ?? 0) + 1);
    const categoryId = [...catCounts.entries()].sort((a, b) => b[1] - a[1])[0][0];

    out.push({
      merchant: last.merchant!,
      frequency: band.f,
      averageAmount: round2(avg),
      count: txns.length,
      lastDate: last.occurred_at,
      nextDate: nextOccurrence(new Date(last.occurred_at), band.f).toISOString(),
      categoryId,
      monthlyCost: round2(avg * band.perMonth),
    });
  }
  return out.sort((a, b) => b.monthlyCost - a.monthlyCost);
}

// ---------------------------------------------------------------------------
// Budgets
// ---------------------------------------------------------------------------

export interface BudgetRow {
  category_id: string;
  monthly_limit: number | string;
}

export type BudgetStatus = "ok" | "warning" | "over";

export interface BudgetProgress {
  categoryId: string;
  limit: number;
  spent: number;
  ratio: number;
  status: BudgetStatus;
}

/** Progress of each budget against expenses in `monthRange`. */
export function budgetProgress(
  rows: TxnRow[],
  budgets: BudgetRow[],
  monthRange: DateRange,
  alertPct: number,
): BudgetProgress[] {
  const byCat = new Map(spendingByCategory(rows, monthRange).map((c) => [c.categoryId, c.spent]));
  return budgets
    .map((b) => {
      const limit = Number(b.monthly_limit);
      const spent = byCat.get(b.category_id) ?? 0;
      const ratio = limit > 0 ? spent / limit : 0;
      const status: BudgetStatus = ratio >= 1 ? "over" : ratio >= alertPct / 100 ? "warning" : "ok";
      return { categoryId: b.category_id, limit, spent, ratio, status };
    })
    .sort((a, b) => b.ratio - a.ratio);
}
