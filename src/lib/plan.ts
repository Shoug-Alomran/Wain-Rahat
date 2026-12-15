/**
 * Spending plan: turns regular income and a savings goal into "how much can I
 * spend", and forecasts from past spending. Pure functions (no Firestore),
 * shared by the server, the live form in the browser and unit tests.
 */
import { summarize, type TxnRow } from "@/lib/analytics";
import { addDays, daysInRange, resolveRange, startOfDay, type Granularity } from "@/lib/dates";

export const PLAN_FREQUENCIES = ["day", "week", "month", "year"] as const satisfies readonly Granularity[];

export interface Recurring {
  amount: number;
  frequency: Granularity;
}

const PER_YEAR: Record<Granularity, number> = { day: 365, week: 52, month: 12, year: 1 };
const round2 = (n: number) => Math.round(n * 100) / 100;
/** For monthly amounts that get multiplied again (x12), so cents don't drift. */
const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

/** Same money expressed over another period, e.g. 1,200 a year = 100 a month. */
export function convert(amount: number, from: Granularity, to: Granularity): number {
  return (amount * PER_YEAR[from]) / PER_YEAR[to];
}

export function monthlyTotal(items: Recurring[]): number {
  return round4(items.reduce((s, i) => s + convert(i.amount, i.frequency, "month"), 0));
}

/** How far back the usual spending looks, and the least history it needs. */
export const HISTORY_DAYS = 90;
export const MIN_HISTORY_DAYS = 14;

export interface SpendingBasis {
  spentThisMonth: number;
  /** Usual spend per day, or null when there isn't enough history yet. */
  avgDaily: number | null;
  /** Full days the average is based on. */
  historyDays: number;
  /** Days left in the month, today included. */
  daysLeft: number;
}

/**
 * What the forecast needs from past transactions. `rows` must cover this
 * month and the last HISTORY_DAYS, without transfers between own accounts.
 * The average starts at the first transaction, so new users aren't averaged
 * over days they hadn't recorded, and leaves out today (it isn't over).
 */
export function spendingBasis(rows: TxnRow[], now: Date): SpendingBasis {
  const month = resolveRange("month", now);
  const today = startOfDay(now);
  const windowStart = addDays(today, -HISTORY_DAYS).getTime();
  const past = rows.map((r) => new Date(r.occurred_at).getTime()).filter((ts) => ts >= windowStart && ts < today.getTime());
  let historyDays = 0;
  let avgDaily: number | null = null;
  if (past.length) {
    const history = { from: startOfDay(new Date(past.reduce((a, b) => Math.min(a, b)))), to: today };
    historyDays = daysInRange(history);
    if (historyDays >= MIN_HISTORY_DAYS) avgDaily = summarize(rows, history, now).spent / historyDays;
  }
  return {
    spentThisMonth: summarize(rows, month, now).spent,
    avgDaily,
    historyDays,
    daysLeft: daysInRange({ from: today, to: month.to }),
  };
}

export interface Plan {
  /** Monthly income minus the monthly goal. Negative when the goal exceeds income. */
  spendable: number;
  /** What's left of it this month. Negative when overspent. */
  left: number;
  leftPerDay: number;
  /** Null when there isn't enough history to forecast. */
  forecast: {
    spend: number;
    saved: number;
    /** Usual spending and saving over a whole month. */
    usualSpend: number;
    usualSaved: number;
    /** How much to cut from a usual month to reach the goal (0 = none). */
    cut: number;
  } | null;
}

export function makePlan(monthlyIncome: number, monthlyGoal: number, basis: SpendingBasis): Plan {
  const spendable = round4(monthlyIncome - monthlyGoal);
  const left = round2(spendable - basis.spentThisMonth);
  const plan: Plan = { spendable, left, leftPerDay: round2(Math.max(0, left) / basis.daysLeft), forecast: null };
  if (basis.avgDaily !== null) {
    const spend = round2(basis.spentThisMonth + basis.avgDaily * (basis.daysLeft - 1));
    const usualSpend = round4(convert(basis.avgDaily, "day", "month"));
    plan.forecast = {
      spend,
      saved: round2(monthlyIncome - spend),
      usualSpend,
      usualSaved: round4(monthlyIncome - usualSpend),
      cut: Math.max(0, round2(usualSpend - spendable)),
    };
  }
  return plan;
}
