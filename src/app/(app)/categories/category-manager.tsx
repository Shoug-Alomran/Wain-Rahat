"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { createCategory, deleteCategory, deleteMerchantRule, updateCategory } from "@/app/actions/categories";
import type { ActionResult } from "@/app/actions/transactions";
import { CATEGORY_ICON_MAP, CategoryIcon } from "@/components/category-icon";
import { Alert, Modal, SubmitButton } from "@/components/ui";
import type { BudgetProgress } from "@/lib/analytics";
import type { CategoryOption } from "@/lib/data";
import { formatMoney } from "@/lib/format";
import { fmt } from "@/lib/i18n/dictionaries";
import { useI18n } from "@/lib/i18n/client";

export interface CategoryItem extends CategoryOption {
  /** Custom name (null = translated default). */
  name: string | null;
  isDefault: boolean;
  budget: BudgetProgress | null;
}

const SWATCHES = ["#f97316", "#22c55e", "#3b82f6", "#ec4899", "#eab308", "#8b5cf6", "#06b6d4", "#ef4444", "#14b8a6", "#64748b", "#10b981", "#a16207"];

export function BudgetBar({ budget }: { budget: BudgetProgress }) {
  const { t, locale } = useI18n();
  const color = budget.status === "over" ? "bg-danger" : budget.status === "warning" ? "bg-warning" : "bg-primary";
  return (
    <div className="mt-2">
      <div className="h-2 overflow-hidden rounded-full bg-subtle" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(budget.ratio * 100)}>
        <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.min(100, budget.ratio * 100)}%` }} />
      </div>
      <p className={`mt-1 text-xs tabular ${budget.status === "ok" ? "text-muted" : budget.status === "over" ? "text-danger" : "text-warning"}`}>
        {fmt(t.categories.spentOf, { spent: formatMoney(budget.spent, locale), limit: formatMoney(budget.limit, locale) })}
      </p>
    </div>
  );
}

function CategoryForm({ item, onDone }: { item?: CategoryItem; onDone: () => void }) {
  const { t } = useI18n();
  const [state, action] = useActionState<ActionResult, FormData>(item ? updateCategory : createCategory, {});
  const [color, setColor] = useState(item?.color ?? SWATCHES[0]);
  const [icon, setIcon] = useState(item?.icon ?? "tag");
  useEffect(() => {
    if (state.ok) onDone();
  }, [state, onDone]);

  return (
    <form action={action} className="space-y-4">
      {item && <input type="hidden" name="id" value={item.id} />}
      {state.error && <Alert>{state.error}</Alert>}
      <div>
        <label htmlFor="cat-name" className="label">
          {t.categories.name}
        </label>
        <input id="cat-name" name="name" required maxLength={40} defaultValue={item?.label} className="input" />
      </div>

      <fieldset>
        <legend className="label">{t.categories.color}</legend>
        <input type="hidden" name="color" value={color} />
        <div className="flex flex-wrap items-center gap-2">
          {SWATCHES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setColor(s)}
              className={`size-8 rounded-full ring-offset-2 ring-offset-card ${color === s ? "ring-2 ring-fg" : ""}`}
              style={{ backgroundColor: s }}
              aria-label={s}
              aria-pressed={color === s}
            />
          ))}
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="size-8 cursor-pointer rounded-full border border-border bg-transparent" aria-label={t.categories.color} />
        </div>
      </fieldset>

      <fieldset>
        <legend className="label">{t.categories.icon}</legend>
        <input type="hidden" name="icon" value={icon} />
        <div className="grid grid-cols-8 gap-1.5">
          {Object.entries(CATEGORY_ICON_MAP).map(([name, Icon]) => (
            <button
              key={name}
              type="button"
              onClick={() => setIcon(name)}
              aria-label={name}
              aria-pressed={icon === name}
              className={`grid aspect-square place-items-center rounded-lg border ${icon === name ? "border-transparent" : "border-border text-muted"}`}
              style={icon === name ? { backgroundColor: `${color}22`, color } : undefined}
            >
              <Icon className="size-4" />
            </button>
          ))}
        </div>
      </fieldset>

      {item && (
        <div>
          <label htmlFor="cat-budget" className="label">
            {t.categories.limit} (SAR) <span className="font-normal text-muted">({t.common.optional})</span>
          </label>
          <input
            id="cat-budget"
            name="monthlyLimit"
            type="number"
            min="0"
            step="1"
            inputMode="decimal"
            defaultValue={item.budget?.limit ?? ""}
            placeholder={t.categories.noBudget}
            className="input"
            dir="ltr"
          />
        </div>
      )}

      <SubmitButton className="btn-primary w-full" pendingText={t.common.saving}>
        {t.common.save}
      </SubmitButton>
    </form>
  );
}

export function CategoryManager({
  items,
  rules,
}: {
  items: CategoryItem[];
  rules: Array<{ id: string; merchant_pattern: string; category_id: string }>;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [editing, setEditing] = useState<CategoryItem | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const byId = new Map(items.map((i) => [i.id, i]));

  const close = () => {
    setEditing(null);
    router.refresh();
  };

  function remove(item: CategoryItem) {
    if (!window.confirm(fmt(t.categories.deleteConfirm, { name: item.label }))) return;
    start(async () => {
      const res = await deleteCategory(item.id);
      if (res.error) setError(res.error);
      router.refresh();
    });
  }

  return (
    <>
      {error && <Alert>{error}</Alert>}
      <div className="flex justify-end">
        <button type="button" className="btn-primary" onClick={() => setEditing("new")}>
          <Plus className="size-4" aria-hidden />
          {t.categories.newCategory}
        </button>
      </div>

      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <li key={item.id} className="card p-4">
            <div className="flex items-center gap-3">
              <CategoryIcon icon={item.icon} color={item.color} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{item.label}</p>
                {item.isDefault && <p className="text-xs text-muted">{t.categories.default}</p>}
              </div>
              <button type="button" className="btn-ghost p-2" onClick={() => setEditing(item)} aria-label={`${t.common.edit} ${item.label}`}>
                <Pencil className="size-4" />
              </button>
              <button type="button" className="btn-ghost p-2 text-danger" disabled={pending} onClick={() => remove(item)} aria-label={`${t.common.delete} ${item.label}`}>
                <Trash2 className="size-4" />
              </button>
            </div>
            {item.budget ? (
              <BudgetBar budget={item.budget} />
            ) : (
              <button type="button" onClick={() => setEditing(item)} className="mt-2 text-xs text-primary hover:underline">
                + {t.categories.setBudget}
              </button>
            )}
          </li>
        ))}
      </ul>

      <section className="card p-4">
        <h2 className="font-semibold">{t.categories.rulesTitle}</h2>
        <p className="mb-3 text-sm text-muted">{t.categories.rulesBody}</p>
        {rules.length === 0 ? (
          <p className="text-sm text-muted">{t.categories.noRules}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {rules.map((r) => {
              const cat = byId.get(r.category_id);
              return (
                <li key={r.id} className="chip bg-subtle py-1 text-fg">
                  <span dir="auto">{r.merchant_pattern}</span>
                  <span className="text-muted">→ {cat?.label}</span>
                  <button
                    type="button"
                    aria-label={t.common.delete}
                    className="ms-1 text-muted hover:text-danger"
                    onClick={() =>
                      start(async () => {
                        await deleteMerchantRule(r.id);
                        router.refresh();
                      })
                    }
                  >
                    <X className="size-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === "new" ? t.categories.newCategory : editing ? editing.label : ""}
      >
        {editing && <CategoryForm key={editing === "new" ? "new" : editing.id} item={editing === "new" ? undefined : editing} onDone={close} />}
      </Modal>
    </>
  );
}
