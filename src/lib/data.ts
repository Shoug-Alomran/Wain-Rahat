import "server-only";
import { cache } from "react";
import { requireUser } from "@/lib/auth";
import { budgetsCol, categoriesCol, rulesCol, toBudget, toCategory, toProfile, toRule, toTransaction, transactionsCol, userDoc } from "@/lib/firebase/schema";
import type { Dict } from "@/lib/i18n/dictionaries";
import type { BudgetRow, CategoryRow, MerchantRuleRow, ProfileRow, TransactionRow } from "@/lib/types";
import type { DateRange } from "@/lib/dates";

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

export const getRules = cache(async (): Promise<MerchantRuleRow[]> => {
  const { uid } = await requireUser();
  return (await rulesCol(uid).get()).docs.map(toRule).sort((a, b) => a.merchant_pattern.localeCompare(b.merchant_pattern));
});

/** Transactions in [from, to), oldest first. Personal volumes are small, so a cap is enough. */
export async function getTransactionsInRange(range: DateRange, limit = 50_000): Promise<TransactionRow[]> {
  const { uid } = await requireUser();
  const snap = await transactionsCol(uid)
    .where("occurredAt", ">=", range.from)
    .where("occurredAt", "<", range.to)
    .orderBy("occurredAt", "asc")
    .limit(limit)
    .get();
  return snap.docs.map(toTransaction);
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
