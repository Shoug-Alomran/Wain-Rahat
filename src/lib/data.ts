import "server-only";
import { cache } from "react";
import { requireUser } from "@/lib/auth";
import { accountsCol, budgetsCol, categoriesCol, incomesCol, rulesCol, toAccount, toBudget, toCategory, toIncome, toProfile, toRule, toTransaction, transactionsCol, userDoc } from "@/lib/firebase/schema";
import type { Dict } from "@/lib/i18n/dictionaries";
import type { AccountRow, BudgetRow, CategoryRow, IncomeRow, MerchantRuleRow, ProfileRow, TransactionRow } from "@/lib/types";
import type { DateRange } from "@/lib/dates";
import { accountBalance, isInternalTransfer, type AccountBalance } from "@/lib/accounts";

/** Queries shared by several pages, always scoped to the session user's uid. */

export const getProfile = cache(async (): Promise<ProfileRow> => {
  const { uid } = await requireUser();
  return toProfile(await userDoc(uid).get());
});

export const getCategories = cache(async (): Promise<CategoryRow[]> => {
  const { uid } = await requireUser();
  const snap = await categoriesCol(uid).orderBy("createdAt").get();
  // Defaults first, then custom ones in creation order.
  return snap.docs.map(toCategory).sort((a, b) => Number(b.is_default) - Number(a.is_default));
});

export const getBudgets = cache(async (): Promise<BudgetRow[]> => {
  const { uid } = await requireUser();
  return (await budgetsCol(uid).get()).docs.map(toBudget);
});

export const getIncomes = cache(async (): Promise<IncomeRow[]> => {
  const { uid } = await requireUser();
  return (await incomesCol(uid).orderBy("createdAt").get()).docs.map(toIncome);
});

export const getRules = cache(async (): Promise<MerchantRuleRow[]> => {
  const { uid } = await requireUser();
  return (await rulesCol(uid).get()).docs.map(toRule).sort((a, b) => a.merchant_pattern.localeCompare(b.merchant_pattern));
});

/**
 * Transactions in [from, to), oldest first. Personal volumes are small, so a
 * cap is enough. Transfers between the user's own accounts are left out by
 * default: moving money isn't spending or income.
 */
export async function getTransactionsInRange(
  range: DateRange,
  { includeInternal = false, limit = 50_000 }: { includeInternal?: boolean; limit?: number } = {},
): Promise<TransactionRow[]> {
  const { uid } = await requireUser();
  const snap = await transactionsCol(uid)
    .where("occurredAt", ">=", range.from)
    .where("occurredAt", "<", range.to)
    .orderBy("occurredAt", "asc")
    .limit(limit)
    .get();
  const rows = snap.docs.map(toTransaction);
  return includeInternal ? rows : rows.filter((r) => !isInternalTransfer(r));
}

/** Most recent transactions first (for the list page and CSV export). */
export async function getRecentTransactions(uid: string, limit = 20_000): Promise<TransactionRow[]> {
  const snap = await transactionsCol(uid).orderBy("occurredAt", "desc").limit(limit).get();
  return snap.docs.map(toTransaction);
}

export async function hasAnyTransaction(): Promise<boolean> {
  const { uid } = await requireUser();
  return !(await transactionsCol(uid).limit(1).get()).empty;
}

/** Display name of a category: user's custom name, or the translated default. */
export function categoryLabel(c: Pick<CategoryRow, "name" | "slug"> | undefined | null, t: Dict): string {
  if (!c) return t.common.uncategorized;
  if (c.name) return c.name;
  if (c.slug && c.slug in t.categoryNames) return t.categoryNames[c.slug as keyof Dict["categoryNames"]];
  return c.slug ?? t.common.unknown;
}

/** Lightweight category info sent to client components. */
export interface CategoryOption {
  id: string;
  label: string;
  color: string;
  icon: string;
  slug: string | null;
}

export function toCategoryOptions(cats: CategoryRow[], t: Dict): CategoryOption[] {
  return cats.map((c) => ({ id: c.id, label: categoryLabel(c, t), color: c.color, icon: c.icon, slug: c.slug }));
}

export const getAccounts = cache(async (): Promise<AccountRow[]> => {
  const { uid } = await requireUser();
  const snap = await accountsCol(uid).orderBy("createdAt").get();
  return snap.docs.map(toAccount);
});

export interface AccountWithBalance extends AccountRow, AccountBalance {}

/**
 * Every account with its current balance and this period's money in/out.
 * One equality query per account (single-field index, no setup needed).
 */
export async function getAccountsWithBalances(period?: DateRange): Promise<AccountWithBalance[]> {
  const { uid } = await requireUser();
  const accounts = await getAccounts();
  const lists = await Promise.all(
    accounts.map((a) =>
      transactionsCol(uid)
        .where("accountId", "==", a.id)
        .select("amount", "type", "kind", "occurredAt", "accountId", "transferId")
        .get(),
    ),
  );
  return accounts.map((a, i) => ({ ...a, ...accountBalance(a, lists[i].docs.map(toTransaction), period) }));
}

/** Short account info sent to client components. */
export interface AccountOption {
  id: string;
  name: string;
  color: string;
  bank: string | null;
  archived: boolean;
}

export const toAccountOptions = (accounts: AccountRow[]): AccountOption[] =>
  accounts.map(({ id, name, color, bank, archived }) => ({ id, name, color, bank, archived }));
