/**
 * Accounts: balances, matching transactions to accounts, and pairing the two
 * legs of a transfer between the user's own accounts. Pure functions (no
 * Firestore), shared by the server and unit tests.
 */
import type { AccountRow } from "@/lib/types";

/** The fields of a transaction these helpers need. */
export interface AccountTxn {
  id: string;
  amount: number;
  type: "expense" | "income";
  kind: string;
  occurred_at: string;
  account_id: string | null;
  transfer_id: string | null;
}

export interface AccountBalance {
  balance: number;
  /** Money in / out of the account in the given period (all kinds, incl. own transfers). */
  periodIn: number;
  periodOut: number;
  /** Linked transactions counted in the balance. */
  count: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Current balance = the balance the user entered (as of `balance_date`)
 * + income − expenses linked to the account after that moment.
 */
export function accountBalance(
  account: Pick<AccountRow, "id" | "opening_balance" | "balance_date">,
  txns: AccountTxn[],
  period?: { from: Date; to: Date },
): AccountBalance {
  const since = new Date(account.balance_date).getTime();
  let balance = account.opening_balance;
  let periodIn = 0;
  let periodOut = 0;
  let count = 0;
  for (const t of txns) {
    if (t.account_id !== account.id) continue;
    const ts = new Date(t.occurred_at).getTime();
    const signed = t.type === "income" ? t.amount : -t.amount;
    if (ts > since) {
      balance += signed;
      count++;
    }
    if (period && ts >= period.from.getTime() && ts < period.to.getTime()) {
      if (t.type === "income") periodIn += t.amount;
      else periodOut += t.amount;
    }
  }
  return { balance: round2(balance), periodIn: round2(periodIn), periodOut: round2(periodOut), count };
}

/**
 * Pick the account an SMS belongs to:
 *  1. an account with the same card/account last 4 (same bank preferred),
 *  2. otherwise the only account at that bank.
 * Returns null when it's ambiguous: the user picks in the preview.
 */
export function matchAccount(
  row: { bank: string | null; cardLast4: string | null },
  accounts: Array<Pick<AccountRow, "id" | "bank" | "last4" | "archived">>,
): string | null {
  const active = accounts.filter((a) => !a.archived);
  if (row.cardLast4) {
    const byCard = active.filter((a) => a.last4.includes(row.cardLast4!));
    const sameBank = byCard.filter((a) => a.bank && a.bank === row.bank);
    if (sameBank.length === 1) return sameBank[0].id;
    if (byCard.length === 1) return byCard[0].id;
  }
  if (row.bank) {
    const atBank = active.filter((a) => a.bank === row.bank);
    if (atBank.length === 1) return atBank[0].id;
  }
  return null;
}

/** How far apart the two SMS of one transfer may be. */
export const TRANSFER_WINDOW_MS = 60 * 60 * 1000;

const TRANSFERISH = new Set(["transfer", "deposit", "withdrawal", "other"]);

/**
 * Find transfers between the user's own accounts: an expense leaving account
 * A and an income of the same amount arriving in account B within an hour.
 * Only unpaired, account-linked legs are considered; each leg pairs at most
 * once, closest in time first. Returns [outId, inId] pairs.
 */
export function findTransferPairs(txns: AccountTxn[], windowMs = TRANSFER_WINDOW_MS): Array<[string, string]> {
  const open = txns.filter((t) => t.account_id && !t.transfer_id && TRANSFERISH.has(t.kind));
  const outs = open.filter((t) => t.type === "expense");
  const ins = open.filter((t) => t.type === "income");

  const candidates: Array<{ out: AccountTxn; in: AccountTxn; gap: number }> = [];
  for (const o of outs) {
    for (const i of ins) {
      if (o.account_id === i.account_id) continue;
      if (Math.abs(o.amount - i.amount) > 0.005) continue;
      const gap = Math.abs(new Date(o.occurred_at).getTime() - new Date(i.occurred_at).getTime());
      if (gap <= windowMs) candidates.push({ out: o, in: i, gap });
    }
  }
  candidates.sort((a, b) => a.gap - b.gap);

  const used = new Set<string>();
  const pairs: Array<[string, string]> = [];
  for (const c of candidates) {
    if (used.has(c.out.id) || used.has(c.in.id)) continue;
    used.add(c.out.id);
    used.add(c.in.id);
    pairs.push([c.out.id, c.in.id]);
  }
  return pairs;
}

/** Spending/income analytics ignore money moved between the user's own accounts. */
export const isInternalTransfer = (t: { transfer_id: string | null }) => Boolean(t.transfer_id);
