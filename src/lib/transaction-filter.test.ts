import { describe, expect, it } from "vitest";
import { filterTransactions, paginate } from "./transaction-filter";
import { transactionQuery } from "./validation";
import type { TransactionRow } from "./types";

const row = (p: Partial<TransactionRow>): TransactionRow => ({
  id: Math.random().toString(36).slice(2),
  amount: 10,
  currency: "SAR",
  type: "expense",
  kind: "purchase",
  category_id: null,
  merchant: null,
  occurred_at: "2024-12-10T10:00:00.000Z",
  bank: null,
  card_last4: null,
  payment_method: null,
  source: "manual",
  raw_sms: null,
  note: null,
  account_id: null,
  transfer_id: null,
  date_only: false,
  ...p,
});

const rows = [
  row({ id: "a", merchant: "JAHEZ", amount: 45, category_id: "food", occurred_at: "2024-12-10T18:00:00.000Z", bank: "alrajhi", account_id: "acc1" }),
  row({ id: "b", merchant: "ALDREES 4512", amount: 120, category_id: "transport", occurred_at: "2024-12-09T05:00:00.000Z" }),
  row({ id: "c", merchant: null, note: "rent for December", amount: 3500, kind: "transfer", occurred_at: "2024-12-01T07:00:00.000Z" }),
  row({ id: "d", merchant: "Employer", amount: 9000, type: "income", kind: "deposit", category_id: "income", occurred_at: "2024-11-27T06:00:00.000Z" }),
];
const q = (params: Record<string, string>) => transactionQuery.parse(params);

describe("filterTransactions", () => {
  it("sorts newest first by default", () => {
    expect(filterTransactions(rows, q({})).map((r) => r.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("searches merchant and note case-insensitively", () => {
    expect(filterTransactions(rows, q({ q: "jahez" })).map((r) => r.id)).toEqual(["a"]);
    expect(filterTransactions(rows, q({ q: "RENT" })).map((r) => r.id)).toEqual(["c"]);
  });

  it("filters by category, uncategorized, type, kind and bank", () => {
    expect(filterTransactions(rows, q({ category: "food" })).map((r) => r.id)).toEqual(["a"]);
    expect(filterTransactions(rows, q({ category: "none" })).map((r) => r.id)).toEqual(["c"]);
    expect(filterTransactions(rows, q({ type: "income" })).map((r) => r.id)).toEqual(["d"]);
    expect(filterTransactions(rows, q({ kind: "transfer" })).map((r) => r.id)).toEqual(["c"]);
    expect(filterTransactions(rows, q({ bank: "alrajhi" })).map((r) => r.id)).toEqual(["a"]);
  });

  it("filters by Riyadh date range (inclusive end day) and amount", () => {
    // 2024-11-27T06:00Z is Nov 27 in Riyadh; Dec 1 07:00Z is Dec 1.
    expect(filterTransactions(rows, q({ from: "2024-12-01", to: "2024-12-09" })).map((r) => r.id)).toEqual(["b", "c"]);
    expect(filterTransactions(rows, q({ min: "100", max: "4000" })).map((r) => r.id)).toEqual(["b", "c"]);
  });

  it("sorts by amount and merchant (missing merchants last)", () => {
    expect(filterTransactions(rows, q({ sort: "amount_asc" })).map((r) => r.id)).toEqual(["a", "b", "c", "d"]);
    expect(filterTransactions(rows, q({ sort: "merchant" })).map((r) => r.id)).toEqual(["b", "d", "a", "c"]);
  });

  it("ignores invalid query values", () => {
    expect(q({ sort: "drop table", page: "-3", category: "../x" })).toMatchObject({ sort: "newest", page: 1, category: undefined });
  });
});

describe("paginate", () => {
  it("clamps the page and reports totals", () => {
    const items = Array.from({ length: 60 }, (_, i) => i);
    expect(paginate(items, 3, 25)).toMatchObject({ page: 3, pages: 3, total: 60, rows: items.slice(50) });
    expect(paginate(items, 99, 25).page).toBe(3);
  });

  it("filters by account, or unlinked", () => {
    expect(filterTransactions(rows, q({ account: "acc1" })).map((r) => r.id)).toEqual(["a"]);
    expect(filterTransactions(rows, q({ account: "none" })).map((r) => r.id)).toEqual(["b", "c", "d"]);
  });
});
