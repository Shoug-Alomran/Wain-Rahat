"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MessageSquareText, Trash2 } from "lucide-react";
import { deleteTransaction } from "@/app/actions/transactions";
import { CategoryIcon } from "@/components/category-icon";
import { TransactionForm } from "@/components/transaction-form";
import { Alert, Modal } from "@/components/ui";
import type { CategoryOption } from "@/lib/data";
import { toDateKey } from "@/lib/dates";
import { formatDate, formatMoney, formatTime } from "@/lib/format";
import type { Dict } from "@/lib/i18n/dictionaries";
import { useI18n } from "@/lib/i18n/client";
import { BANKS } from "@/lib/sms/banks";
import type { ListRow } from "./page";

/** Transactions grouped by Riyadh day; tapping a row opens the editor. */
export function TransactionList({ rows, categories }: { rows: ListRow[]; categories: CategoryOption[] }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [editing, setEditing] = useState<ListRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, startDelete] = useTransition();
  const catById = new Map(categories.map((c) => [c.id, c]));

  const groups: Array<{ day: string; rows: ListRow[] }> = [];
  for (const r of rows) {
    const day = toDateKey(new Date(r.occurred_at));
    const last = groups[groups.length - 1];
    if (last?.day === day) last.rows.push(r);
    else groups.push({ day, rows: [r] });
  }

  function remove(id: string) {
    if (!window.confirm(t.txn.deleteConfirm)) return;
    startDelete(async () => {
      const res = await deleteTransaction(id);
      if (res.error) setError(res.error);
      else {
        setEditing(null);
        router.refresh();
      }
    });
  }

  return (
    <>
      <div className="space-y-4">
        {groups.map((g) => (
          <section key={g.day} className="card overflow-hidden">
            <h2 className="border-b border-border bg-subtle/60 px-4 py-2 text-xs font-semibold text-muted">
              {formatDate(g.rows[0].occurred_at, locale)}
            </h2>
            <ul className="divide-y divide-border">
              {g.rows.map((r) => {
                const cat = r.category_id ? catById.get(r.category_id) : undefined;
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setEditing(r);
                      }}
                      className="flex w-full items-center gap-3 px-4 py-3 text-start hover:bg-subtle/60"
                    >
                      <CategoryIcon icon={cat?.icon} color={cat?.color} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium" dir="auto">
                          {r.merchant ?? t.kinds[r.kind as keyof Dict["kinds"]]}
                        </p>
                        <p className="flex items-center gap-1 truncate text-xs text-muted">
                          {cat?.label ?? t.common.uncategorized} · {formatTime(r.occurred_at, locale)}
                          {r.bank && ` · ${BANKS.find((b) => b.id === r.bank)?.name[locale] ?? r.bank}`}
                          {r.source === "sms" && <MessageSquareText className="size-3" aria-label={t.txn.sourceSms} />}
                        </p>
                      </div>
                      <span className={`shrink-0 font-semibold tabular ${r.type === "income" ? "text-primary" : ""}`}>
                        {r.type === "income" ? "+" : "−"}
                        {formatMoney(Number(r.amount), locale, r.currency)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={t.txn.editTitle}>
        {editing && (
          <div className="space-y-4">
            {error && <Alert>{error}</Alert>}
            <TransactionForm
              key={editing.id}
              categories={categories}
              initial={{ ...editing, amount: Number(editing.amount) }}
              onDone={() => {
                setEditing(null);
                router.refresh();
              }}
            />
            {editing.raw_sms && (
              <details className="text-xs text-muted">
                <summary className="cursor-pointer">{t.txn.rawSms}</summary>
                <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-subtle p-2 font-sans" dir="auto">
                  {editing.raw_sms}
                </pre>
              </details>
            )}
            <button type="button" className="btn-ghost w-full text-danger" disabled={deleting} onClick={() => remove(editing.id)}>
              <Trash2 className="size-4" aria-hidden />
              {t.common.delete}
            </button>
          </div>
        )}
      </Modal>
    </>
  );
}
