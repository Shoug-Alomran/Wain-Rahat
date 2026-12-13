import { budgetProgress } from "@/lib/analytics";
import { getBudgets, getCategories, getProfile, getRules, getTransactionsInRange, toCategoryOptions } from "@/lib/data";
import { resolveRange } from "@/lib/dates";
import { fmt } from "@/lib/i18n/dictionaries";
import { getDict } from "@/lib/i18n/server";
import { CategoryManager, type CategoryItem } from "./category-manager";

export async function generateMetadata() {
  const { t } = await getDict();
  return { title: t.categories.title };
}

export default async function CategoriesPage() {
  const { t } = await getDict();
  const month = resolveRange("month", new Date());

  const [cats, profile, budgets, monthTx, rules] = await Promise.all([
    getCategories(),
    getProfile(),
    getBudgets(),
    getTransactionsInRange(month).then((rows) => rows.filter((r) => r.type === "expense")),
    getRules(),
  ]);

  const alertPct = profile.budget_alert_pct;
  const progress = new Map(
    budgetProgress(monthTx, budgets, month, alertPct).map((b) => [b.categoryId, b]),
  );
  const options = toCategoryOptions(cats, t);
  const items: CategoryItem[] = cats.map((c, i) => ({
    ...options[i],
    name: c.name,
    isDefault: c.is_default,
    budget: progress.get(c.id) ?? null,
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t.categories.title}</h1>
        <p className="mt-1 text-sm text-muted">{fmt(t.categories.budgetsBody, { pct: alertPct })}</p>
      </div>
      <CategoryManager items={items} rules={rules} />
    </div>
  );
}
