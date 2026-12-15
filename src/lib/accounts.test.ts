import { describe, expect, it } from "vitest";
import { accountBalance, findTransferPairs, matchAccount, type AccountTxn } from "./accounts";

const tx = (p: Partial<AccountTxn> & Pick<AccountTxn, "id">): AccountTxn => ({
  amount: 100,
  type: "expense",
  kind: "purchase",
  occurred_at: "2025-03-10T10:00:00.000Z",
  account_id: "a",
  transfer_id: null,
  ...p,
});

describe("accountBalance", () => {
  const account = { id: "a", opening_balance: 1000, balance_date: "2025-03-01T00:00:00.000Z" };

  it("adds income and subtracts expenses after the balance date", () => {
    const r = accountBalance(account, [
      tx({ id: "1", amount: 250.5 }),
      tx({ id: "2", amount: 3000, type: "income", kind: "deposit" }),
      tx({ id: "3", amount: 40, account_id: "other" }),
    ]);
    expect(r.balance).toBe(3749.5);
    expect(r.count).toBe(2);
  });

  it("ignores transactions before the balance was entered", () => {
    const r = accountBalance(account, [tx({ id: "1", occurred_at: "2025-02-20T10:00:00.000Z" })]);
    expect(r.balance).toBe(1000);
  });

  it("reports money in/out within a period", () => {
    const r = accountBalance(
      account,
      [tx({ id: "1", amount: 10 }), tx({ id: "2", amount: 5, type: "income" }), tx({ id: "3", occurred_at: "2025-04-02T00:00:00.000Z" })],
      { from: new Date("2025-03-01T00:00:00Z"), to: new Date("2025-04-01T00:00:00Z") },
    );
    expect(r.periodOut).toBe(10);
    expect(r.periodIn).toBe(5);
  });

  it("supports negative balances (credit cards)", () => {
    expect(accountBalance({ ...account, opening_balance: -500 }, [tx({ id: "1", amount: 200 })]).balance).toBe(-700);
  });
});

describe("matchAccount", () => {
  const accounts = [
    { id: "rajhi", bank: "alrajhi", last4: ["4567"], archived: false },
    { id: "rajhi2", bank: "alrajhi", last4: ["1111"], archived: false },
    { id: "stc", bank: "stcpay", last4: [], archived: false },
    { id: "old", bank: "snb", last4: ["9999"], archived: true },
  ];

  it("matches by card last 4", () => {
    expect(matchAccount({ bank: "alrajhi", cardLast4: "1111" }, accounts)).toBe("rajhi2");
    expect(matchAccount({ bank: null, cardLast4: "4567" }, accounts)).toBe("rajhi");
  });

  it("falls back to the only account at that bank", () => {
    expect(matchAccount({ bank: "stcpay", cardLast4: null }, accounts)).toBe("stc");
  });

  it("returns null when ambiguous or archived", () => {
    expect(matchAccount({ bank: "alrajhi", cardLast4: null }, accounts)).toBeNull();
    expect(matchAccount({ bank: "snb", cardLast4: "9999" }, accounts)).toBeNull();
  });
});

describe("findTransferPairs", () => {
  it("pairs an outgoing and incoming leg of the same amount between two accounts", () => {
    const pairs = findTransferPairs([
      tx({ id: "out", kind: "transfer", amount: 500, account_id: "a", occurred_at: "2025-03-10T10:00:00Z" }),
      tx({ id: "in", kind: "deposit", type: "income", amount: 500, account_id: "b", occurred_at: "2025-03-10T10:03:00Z" }),
    ]);
    expect(pairs).toEqual([["out", "in"]]);
  });

  it("does not pair same account, different amounts, purchases, far-apart or already-paired legs", () => {
    expect(
      findTransferPairs([
        tx({ id: "o1", kind: "transfer", amount: 500, account_id: "a" }),
        tx({ id: "i1", kind: "deposit", type: "income", amount: 500, account_id: "a" }),
        tx({ id: "i2", kind: "deposit", type: "income", amount: 499, account_id: "b" }),
        tx({ id: "o2", kind: "purchase", amount: 70, account_id: "a" }),
        tx({ id: "i3", kind: "deposit", type: "income", amount: 70, account_id: "b" }),
        tx({ id: "o3", kind: "transfer", amount: 80, account_id: "a", occurred_at: "2025-03-10T10:00:00Z" }),
        tx({ id: "i4", kind: "deposit", type: "income", amount: 80, account_id: "b", occurred_at: "2025-03-10T13:00:00Z" }),
        tx({ id: "o4", kind: "transfer", amount: 90, account_id: "a", transfer_id: "x" }),
        tx({ id: "i5", kind: "deposit", type: "income", amount: 90, account_id: "b" }),
      ]),
    ).toEqual([]);
  });

  it("pairs each leg once, closest in time first", () => {
    const pairs = findTransferPairs([
      tx({ id: "o1", kind: "transfer", amount: 200, account_id: "a", occurred_at: "2025-03-10T10:00:00Z" }),
      tx({ id: "i1", kind: "deposit", type: "income", amount: 200, account_id: "b", occurred_at: "2025-03-10T10:40:00Z" }),
      tx({ id: "i2", kind: "deposit", type: "income", amount: 200, account_id: "c", occurred_at: "2025-03-10T10:01:00Z" }),
    ]);
    expect(pairs).toEqual([["o1", "i2"]]);
  });
});
