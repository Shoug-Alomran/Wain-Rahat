/**
 * Filtering, sorting and pagination for the transactions list and CSV export.
 *
 * Firestore has no substring search (ILIKE) and needs a composite index for
 * every filter combination, so the server loads the user's transactions
 * (newest first, capped) and applies the filters here. Personal volumes are
 * small, and this keeps every combination available with no index setup.
 */
import { addDays, parseDateKey } from "@/lib/dates";
import type { TransactionRow } from "@/lib/types";
import type { TransactionQuery } from "@/lib/validation";
import { normalizeMerchant } from "@/lib/categorize";

export const PAGE_SIZE = 25;

export function filterTransactions(rows: TransactionRow[], q: TransactionQuery): TransactionRow[] {
  const term = q.q ? normalizeMerchant(q.q) : "";
  const from = parseDateKey(q.from)?.getTime();
  const toDay = parseDateKey(q.to);
  const to = toDay ? addDays(toDay, 1).getTime() : undefined;

  const out = rows.filter((r) => {
    if (term && !normalizeMerchant(r.merchant).includes(term) && !normalizeMerchant(r.note).includes(term)) return false;
    if (q.category === "none" ? r.category_id !== null : q.category && r.category_id !== q.category) return false;
    if (q.type && r.type !== q.type) return false;
    if (q.kind && r.kind !== q.kind) return false;
    if (q.bank && r.bank !== q.bank) return false;
    if (q.account === "none" ? r.account_id !== null : q.account && r.account_id !== q.account) return false;
    const ts = new Date(r.occurred_at).getTime();
    if (from !== undefined && ts < from) return false;
    if (to !== undefined && ts >= to) return false;
    if (q.min !== undefined && r.amount < q.min) return false;
    if (q.max !== undefined && r.amount > q.max) return false;
    return true;
  });

  const byDate = (a: TransactionRow, b: TransactionRow) => b.occurred_at.localeCompare(a.occurred_at);
  switch (q.sort) {
    case "oldest":
      return out.sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
    case "amount_desc":
      return out.sort((a, b) => b.amount - a.amount || byDate(a, b));
    case "amount_asc":
      return out.sort((a, b) => a.amount - b.amount || byDate(a, b));
    case "merchant":
      return out.sort((a, b) => {
        if (!a.merchant) return b.merchant ? 1 : byDate(a, b);
        if (!b.merchant) return -1;
        return a.merchant.localeCompare(b.merchant) || byDate(a, b);
      });
    default:
      return out.sort(byDate);
  }
}

export function paginate<T>(rows: T[], page: number, size = PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(Math.max(1, page), pages);
  return { rows: rows.slice((current - 1) * size, current * size), page: current, pages, total: rows.length };
}
