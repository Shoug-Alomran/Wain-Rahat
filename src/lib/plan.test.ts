import { describe, expect, it } from "vitest";
import type { TxnRow } from "./analytics";
import { convert, makePlan, monthlyTotal, spendingBasis } from "./plan";

// 2024-12-13 12:00 Riyadh: 19 days left in the month, today included.
const NOW = new Date("2024-12-13T09:00:00Z");
let n = 0;
const txn = (day: string, amount: number, type: TxnRow["type"] = "expense"): TxnRow => ({
  id: String(++n),
  amount,
  type,
  kind: "purchase",
  category_id: null,
  merchant: "X",
  occurred_at: `${day}T09:00:00.000Z`,
});

describe("regular amounts", () => {
  it("converts between periods", () => {
    expect(convert(1200, "year", "month")).toBe(100);
    expect(convert(120, "week", "month")).toBe(520);
    expect(convert(12, "day", "month")).toBe(365);
  });

  it("adds incomes with different frequencies", () => {
    expect(monthlyTotal([{ amount: 8000, frequency: "month" }, { amount: 12000, frequency: "year" }])).toBe(9000);
    expect(monthlyTotal([])).toBe(0);
    // 8,000 a month + 200 a week is exactly 106,400 a year
    const monthly = monthlyTotal([{ amount: 8000, frequency: "month" }, { amount: 200, frequency: "week" }]);
    expect(convert(monthly, "month", "year")).toBeCloseTo(106400, 2);
  });
});

describe("spendingBasis", () => {
  it("averages from the first transaction up to yesterday", () => {
    // Nov 23 – Dec 12 = 20 days; income and today are left out of the average.
    const rows = [txn("2024-11-23", 1500), txn("2024-12-12", 500), txn("2024-12-12", 9000, "income"), txn("2024-12-13", 70)];
    expect(spendingBasis(rows, NOW)).toEqual({ spentThisMonth: 570, avgDaily: 100, historyDays: 20, daysLeft: 19 });
  });

  it("gives no average with too little history", () => {
    expect(spendingBasis([txn("2024-12-10", 50)], NOW).avgDaily).toBeNull();
    expect(spendingBasis([], NOW)).toEqual({ spentThisMonth: 0, avgDaily: null, historyDays: 0, daysLeft: 19 });
  });

  it("ignores spending older than 90 days", () => {
    expect(spendingBasis([txn("2024-08-01", 99999), txn("2024-11-23", 2000)], NOW).avgDaily).toBe(100);
  });

  it("counts today on the last day of the month", () => {
    expect(spendingBasis([], new Date("2024-12-31T09:00:00Z")).daysLeft).toBe(1);
  });
});

describe("makePlan", () => {
  const basis = { spentThisMonth: 1200, avgDaily: 120, historyDays: 90, daysLeft: 19 };

  it("works out what is left to spend and the forecast", () => {
    const p = makePlan(6000, 1000, basis);
    expect(p.spendable).toBe(5000);
    expect(p.left).toBe(3800);
    expect(p.leftPerDay).toBe(200);
    // 1200 spent + 18 more days at 120
    expect(p.forecast).toEqual({ spend: 3360, saved: 2640, usualSpend: 3650, usualSaved: 2350, cut: 0 });
  });

  it("says how much to cut when usual spending misses the goal", () => {
    expect(makePlan(4000, 1000, basis).forecast?.cut).toBe(650);
  });

  it("never suggests a negative daily amount", () => {
    const p = makePlan(1000, 0, basis);
    expect(p.left).toBe(-200);
    expect(p.leftPerDay).toBe(0);
  });

  it("has no forecast without history", () => {
    expect(makePlan(1000, 0, { ...basis, avgDaily: null }).forecast).toBeNull();
  });
});
