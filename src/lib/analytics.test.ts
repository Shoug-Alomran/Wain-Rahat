import { describe, expect, it } from "vitest";
import {
  budgetProgress,
  detectRecurring,
  percentChange,
  spendingByHour,
  spendingByWeekday,
  summarize,
  timeSeries,
  topMerchants,
  type TxnRow,
} from "./analytics";
import { guessCategorySlug, normalizeMerchant, resolveCategoryId } from "./categorize";
import { previousRange, resolveRange, toDateKey } from "./dates";
import { formatMoney, formatTime } from "./format";

let n = 0;
const tx = (p: Partial<TxnRow> & { occurred_at: string; amount: number }): TxnRow => ({
  id: String(++n),
  type: "expense",
  kind: "purchase",
  category_id: null,
  merchant: "X",
  ...p,
});

// 2024-12-13 12:00 Riyadh (a Friday)
const NOW = new Date("2024-12-13T09:00:00Z");

describe("dates (Asia/Riyadh)", () => {
  it("resolves 'today' to the Riyadh calendar day", () => {
    const late = new Date("2024-12-13T22:30:00Z"); // 01:30 on Dec 14 in Riyadh
    const r = resolveRange("today", late);
    expect(r.from.toISOString()).toBe("2024-12-13T21:00:00.000Z");
    expect(toDateKey(r.from)).toBe("2024-12-14");
  });

  it("weeks start on Sunday", () => {
    const r = resolveRange("week", NOW);
    expect(toDateKey(r.from)).toBe("2024-12-08");
    expect(toDateKey(new Date(r.to.getTime() - 1))).toBe("2024-12-14");
  });

  it("previous month is the previous calendar month", () => {
    const r = resolveRange("month", NOW);
    const p = previousRange("month", r);
    expect(toDateKey(p.from)).toBe("2024-11-01");
    expect(p.to.getTime()).toBe(r.from.getTime());
  });

  it("custom range includes the end day", () => {
    const r = resolveRange("custom", NOW, { from: "2024-12-01", to: "2024-12-03" });
    expect((r.to.getTime() - r.from.getTime()) / 86_400_000).toBe(3);
  });
});

describe("analytics", () => {
  const month = resolveRange("month", NOW);
  const rows: TxnRow[] = [
    tx({ amount: 100, occurred_at: "2024-12-01T10:00:00Z", merchant: "JAHEZ" }), // Sunday 13:00
    tx({ amount: 50, occurred_at: "2024-12-02T18:00:00Z", merchant: "Jahez" }), // Monday 21:00
    tx({ amount: 5000, type: "income", kind: "deposit", occurred_at: "2024-12-01T06:00:00Z", merchant: "Employer" }),
    tx({ amount: 999, occurred_at: "2024-11-30T10:00:00Z" }), // previous month
  ];

  it("summarizes the range and averages over elapsed days", () => {
    const s = summarize(rows, month, NOW);
    expect(s).toMatchObject({ spent: 150, income: 5000, net: 4850, count: 3 });
    expect(s.avgDaily).toBeCloseTo(150 / 13, 2);
  });

  it("computes percent change", () => {
    expect(percentChange(118, 100)).toBeCloseTo(0.18);
    expect(percentChange(5, 0)).toBeNull();
    expect(percentChange(0, 0)).toBe(0);
  });

  it("fills daily buckets for the whole month", () => {
    const s = timeSeries(rows, month, "day");
    expect(s).toHaveLength(31);
    expect(s[0]).toMatchObject({ spent: 100, income: 5000 });
    expect(s[1].spent).toBe(50);
  });

  it("groups merchants case-insensitively", () => {
    expect(topMerchants(rows, month)).toEqual([{ merchant: "JAHEZ", spent: 150, count: 2 }]);
  });

  it("buckets by Riyadh weekday and hour", () => {
    const w = spendingByWeekday(rows, month);
    expect(w[0]).toBe(100);
    expect(w[1]).toBe(50);
    const h = spendingByHour(rows, month);
    expect(h[13]).toBe(100);
    expect(h[21]).toBe(50);
  });

  it("flags budgets near and over the limit", () => {
    const p = budgetProgress(
      [tx({ amount: 85, occurred_at: "2024-12-05T10:00:00Z", category_id: "food" }),
       tx({ amount: 120, occurred_at: "2024-12-05T10:00:00Z", category_id: "fun" })],
      [{ category_id: "food", monthly_limit: 100 }, { category_id: "fun", monthly_limit: 100 }, { category_id: "x", monthly_limit: 50 }],
      month,
      80,
    );
    expect(p.map((b) => [b.categoryId, b.status])).toEqual([["fun", "over"], ["food", "warning"], ["x", "ok"]]);
  });
});

describe("detectRecurring", () => {
  it("finds a monthly subscription and ignores irregular spending", () => {
    const rows = [
      tx({ amount: 55.99, merchant: "NETFLIX.COM", occurred_at: "2024-09-05T03:00:00Z" }),
      tx({ amount: 55.99, merchant: "NETFLIX.COM", occurred_at: "2024-10-05T03:00:00Z" }),
      tx({ amount: 55.99, merchant: "Netflix.com", occurred_at: "2024-11-05T03:00:00Z" }),
      tx({ amount: 12, merchant: "Barns", occurred_at: "2024-11-01T03:00:00Z" }),
      tx({ amount: 40, merchant: "Barns", occurred_at: "2024-11-03T03:00:00Z" }),
      tx({ amount: 25, merchant: "Barns", occurred_at: "2024-11-20T03:00:00Z" }),
    ];
    const r = detectRecurring(rows);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ frequency: "monthly", averageAmount: 55.99, count: 3 });
    expect(r[0].nextDate.slice(0, 10)).toBe("2024-12-05");
  });

  it("finds a weekly payment with a stable amount", () => {
    const rows = [0, 7, 14, 21].map((d) =>
      tx({ amount: 30, merchant: "GYM CLUB", occurred_at: new Date(Date.UTC(2024, 10, 1 + d, 15)).toISOString() }),
    );
    expect(detectRecurring(rows)[0]).toMatchObject({ frequency: "weekly", monthlyCost: 130 });
  });
});

describe("categorize", () => {
  it("normalizes merchant names", () => {
    expect(normalizeMerchant("ALDREES 4512")).toBe("aldrees");
    expect(normalizeMerchant("SQ *BARNS COFFEE")).toBe("barns coffee");
  });

  it("guesses categories from built-in keywords", () => {
    expect(guessCategorySlug("HUNGERSTATION", "purchase")).toBe("food");
    expect(guessCategorySlug("ALDREES 4512", "purchase")).toBe("transport");
    expect(guessCategorySlug("PANDA RETAIL CO", "purchase")).toBe("groceries");
    expect(guessCategorySlug("NETFLIX.COM", "purchase")).toBe("subscriptions");
    expect(guessCategorySlug("STC", "purchase")).toBe("bills");
    expect(guessCategorySlug("صيدلية النهدي", "purchase")).toBe("health");
    expect(guessCategorySlug("محمد عبدالله", "transfer")).toBe("transfers");
    expect(guessCategorySlug("Employer", "deposit")).toBe("income");
    expect(guessCategorySlug("MAXIMUM CORP", "purchase")).toBe("other");
  });

  it("prefers the user's remembered rule", () => {
    const slugs = new Map([["food", "cat-food"], ["other", "cat-other"]]);
    const rules = [{ merchant_pattern: "jahez", category_id: "cat-mine" }];
    expect(resolveCategoryId("JAHEZ", "purchase", rules, slugs)).toBe("cat-mine");
    expect(resolveCategoryId("HUNGERSTATION", "purchase", rules, slugs)).toBe("cat-food");
    expect(resolveCategoryId("Unknown shop", "purchase", rules, slugs)).toBe("cat-other");
  });
});

describe("format", () => {
  it("formats SAR amounts in both languages", () => {
    expect(formatMoney(1250, "en")).toBe("1,250.00 SAR");
    expect(formatMoney(1250, "ar")).toBe("١٬٢٥٠٫٠٠ ر.س");
  });

  it("formats Riyadh time in 12-hour format", () => {
    expect(formatTime("2024-12-08T18:41:00Z", "en")).toBe("9:41 PM");
    expect(formatTime("2024-12-08T18:41:00Z", "ar")).toBe("٩:٤١ م");
  });
});
