"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, FileSpreadsheet, Link2, MessageSquareText, Trash2, Unlink } from "lucide-react";
import { linkAsInternalTransfer, unlinkTransfer } from "@/app/actions/accounts";
import { deleteTransaction } from "@/app/actions/transactions";
import { CategoryIcon } from "@/components/category-icon";
import { TransactionForm } from "@/components/transaction-form";
import { Alert, Modal } from "@/components/ui";
import type { AccountOption, CategoryOption } from "@/lib/data";
import { toDateKey } from "@/lib/dates";
import { formatDate, formatMoney, formatTime } from "@/lib/format";
import type { Dict } from "@/lib/i18n/dictionaries";
import { useI18n } from "@/lib/i18n/client";
import { BANKS } from "@/lib/sms/banks";
import type { ListRow } from "./page";

/** Transactions grouped by Riyadh day; tapping a row opens the editor. */
export function TransactionList({
  rows,
  categories,
  accounts,
}: {
  rows: ListRow[];
  categories: CategoryOption[];
  accounts: AccountOption[];
}) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [editing, setEditing] = useState<ListRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, startDelete] = useTransition();
  const catById = new Map(categories.map((c) => [c.id, c]));
  const accById = new Map(accounts.map((a) => [a.id, a]));

  const groups: Array<{ day: string; rows: ListRow[] }> = [];
  for (const r of rows) {
    const day = toDateKey(new Date(r.occurred_at));
    const last = groups[groups.length - 1];
    if (last?.day === day) last.rows.push(r);
    else groups.push({ day, rows: [r] });
  }

  function remove(id: string, isTransfer: boolean) {
    if (!window.confirm(isTransfer ? t.accounts.deleteBoth : t.txn.deleteConfirm)) return;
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
                          {r.transfer_id ? (
                            <span className="inline-flex items-center gap-1 text-primary">
                              <ArrowLeftRight className="size-3" aria-hidden />
                              {t.accounts.internal}
                            </span>
                          ) : (
                            (cat?.label ?? t.common.uncategorized)
                          )}{" "}
                          {!r.date_only && ` · ${formatTime(r.occurred_at, locale)}`}
                          {r.account_id && accById.has(r.account_id)
                            ? ` · ${accById.get(r.account_id)!.name}`
                            : r.bank && ` · ${BANKS.find((b) => b.id === r.bank)?.name[locale] ?? r.bank}`}
                          {r.source === "sms" && <MessageSquareText className="size-3" aria-label={t.txn.sourceSms} />}
                          {r.source === "statement" && <FileSpreadsheet className="size-3" aria-hidden />}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 font-semibold tabular ${r.transfer_id ? "text-muted" : r.type === "income" ? "text-primary" : ""}`}
                      >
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
              accounts={accounts}
              initial={{ ...editing, amount: Number(editing.amount) }}
              onDone={() => {
                setEditing(null);
                router.refresh();
              }}
            />
            <TransferLink
              row={editing}
              accounts={accounts}
              onChanged={() => {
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
            <button type="button" className="btn-ghost w-full text-danger" disabled={deleting} onClick={() => remove(editing.id, Boolean(editing.transfer_id))}>
              <Trash2 className="size-4" aria-hidden />
              {t.common.delete}
            </button>
          </div>
        )}
      </Modal>
    </>
  );
}

/**
 * Own-account transfer controls in the edit dialog: shows the pairing and
 * lets the user unlink it, or link this transaction with another account.
 */
function TransferLink({ row, accounts, onChanged }: { row: ListRow; accounts: AccountOption[]; onChanged: () => void }) {
  const { t } = useI18n();
  const [counter, setCounter] = useState("");
  const [result, setResult] = useState<{ error?: string } | null>(null);
  const [pending, start] = useTransition();
  const others = accounts.filter((a) => !a.archived && a.id !== row.account_id);

  if (row.transfer_id) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-primary-soft p-3 text-sm">
        <span className="flex items-center gap-2 text-primary">
          <ArrowLeftRight className="size-4" aria-hidden />
          {t.accounts.internal} · {t.accounts.notCounted}
        </span>
        <button
          type="button"
          className="btn-ghost px-3 py-1.5 text-xs"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await unlinkTransfer(row.id);
              if (res.error) setResult(res);
              else onChanged();
            })
          }
        >
          <Unlink className="size-3.5" aria-hidden />
          {t.accounts.unlink}
        </button>
        {result?.error && <Alert>{result.error}</Alert>}
      </div>
    );
  }

  if (!row.account_id || others.length === 0) return null;

  return (
    <div className="space-y-2 rounded-xl border border-border p-3">
      <p className="text-sm font-medium">{t.accounts.linkTitle}</p>
      <p className="text-xs text-muted">{t.accounts.linkHelp}</p>
      {result?.error && <Alert>{result.error}</Alert>}
      <div className="flex gap-2">
        <select value={counter} onChange={(e) => setCounter(e.target.value)} className="input flex-1" aria-label={t.accounts.account}>
          <option value="">—</option>
          {others.map((a) => (
            <option key={a.id} value={a.id}>
              {row.type === "expense" ? `${t.accounts.to}: ` : `${t.accounts.from}: `}
              {a.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn-secondary"
          disabled={!counter || pending}
          onClick={() =>
            start(async () => {
              const res = await linkAsInternalTransfer({ id: row.id, counterAccountId: counter });
              if (res.error) setResult(res);
              else onChanged();
            })
          }
        >
          <Link2 className="size-4" aria-hidden />
          {t.accounts.link}
        </button>
      </div>
    </div>
  );
}
