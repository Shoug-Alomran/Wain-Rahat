"use client";

import Link from "next/link";
import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, ArrowRight, Landmark, Pencil, Plus, Trash2 } from "lucide-react";
import {
  createAccount,
  createInternalTransfer,
  deleteAccount,
  setAccountArchived,
  setAccountBalance,
  updateAccount,
} from "@/app/actions/accounts";
import type { ActionResult } from "@/app/actions/transactions";
import { Alert, EmptyState, Modal, SubmitButton } from "@/components/ui";
import type { AccountWithBalance } from "@/lib/data";
import { toLocalInputValue } from "@/lib/dates";
import { formatDate, formatMoney } from "@/lib/format";
import { fmt } from "@/lib/i18n/dictionaries";
import { useI18n } from "@/lib/i18n/client";
import { BANKS } from "@/lib/sms/banks";
import { ACCOUNT_TYPES } from "@/lib/validation";

export interface TransferItem {
  id: string;
  amount: number;
  occurredAt: string;
  fromId: string | null;
  toId: string | null;
  note: string | null;
}

const SWATCHES = ["#10b981", "#3b82f6", "#8b5cf6", "#f97316", "#ec4899", "#eab308", "#06b6d4", "#ef4444", "#14b8a6", "#64748b"];

export function AccountManager({
  accounts,
  transfers,
  unassigned,
}: {
  accounts: AccountWithBalance[];
  transfers: TransferItem[];
  unassigned: number;
}) {
  const { t, locale } = useI18n();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<AccountWithBalance | null>(null);
  const active = accounts.filter((a) => !a.archived);
  const archived = accounts.filter((a) => a.archived);
  const total = active.reduce((s, a) => s + a.balance, 0);
  const byId = new Map(accounts.map((a) => [a.id, a]));

  if (!accounts.length) {
    return (
      <>
        <EmptyState icon={<Landmark className="size-7" />} title={t.accounts.emptyTitle} body={t.accounts.emptyBody}>
          <button type="button" className="btn-primary" onClick={() => setAdding(true)}>
            <Plus className="size-4" aria-hidden />
            {t.accounts.add}
          </button>
        </EmptyState>
        <Modal open={adding} onClose={() => setAdding(false)} title={t.accounts.add}>
          <AccountForm onDone={() => setAdding(false)} />
        </Modal>
      </>
    );
  }

  return (
    <div className="space-y-6">
      {/* Total across accounts */}
      <section className="card flex flex-wrap items-end justify-between gap-4 p-5">
        <div>
          <p className="text-sm text-muted">{t.accounts.total}</p>
          <p className={`text-3xl font-bold tabular ${total < 0 ? "text-danger" : ""}`}>{formatMoney(total, locale)}</p>
          <p className="mt-1 text-xs text-muted">{t.accounts.totalHelp}</p>
        </div>
        <button type="button" className="btn-primary" onClick={() => setAdding(true)}>
          <Plus className="size-4" aria-hidden />
          {t.accounts.add}
        </button>
      </section>

      {unassigned > 0 && (
        <Alert kind="info">
          <span className="flex flex-wrap items-center gap-x-2">
            {fmt(t.accounts.unassigned, { count: unassigned })}
            <Link href="/transactions?account=none" className="font-semibold underline">
              {t.nav.transactions}
            </Link>
          </span>
        </Alert>
      )}

      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {active.map((a) => (
          <AccountCard key={a.id} account={a} onEdit={() => setEditing(a)} />
        ))}
      </ul>

      <TransferSection accounts={active} />

      <section className="card p-4 sm:p-5">
        <h2 className="mb-3 font-semibold">{t.accounts.recentTransfers}</h2>
        {transfers.length === 0 ? (
          <p className="text-sm text-muted">{t.accounts.noTransfers}</p>
        ) : (
          <ul className="divide-y divide-border">
            {transfers.map((tr) => {
              const from = tr.fromId ? byId.get(tr.fromId) : undefined;
              const to = tr.toId ? byId.get(tr.toId) : undefined;
              return (
                <li key={tr.id} className="flex items-center gap-3 py-2.5">
                  <ArrowLeftRight className="size-4 shrink-0 text-muted" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 truncate text-sm font-medium">
                      <span className="truncate" dir="auto">{from?.name ?? "—"}</span>
                      <ArrowRight className="size-3.5 shrink-0 text-muted rtl:-scale-x-100" aria-hidden />
                      <span className="truncate" dir="auto">{to?.name ?? "—"}</span>
                    </p>
                    <p className="text-xs text-muted">
                      {formatDate(tr.occurredAt, locale)}
                      {tr.note && ` · ${tr.note}`}
                    </p>
                  </div>
                  <span className="shrink-0 text-sm font-semibold tabular">{formatMoney(tr.amount, locale)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {archived.length > 0 && (
        <section>
          <h2 className="mb-3 text-sm font-semibold text-muted">{t.accounts.archivedTitle}</h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {archived.map((a) => (
              <AccountCard key={a.id} account={a} onEdit={() => setEditing(a)} />
            ))}
          </ul>
        </section>
      )}

      <Modal open={adding} onClose={() => setAdding(false)} title={t.accounts.add}>
        <AccountForm onDone={() => setAdding(false)} />
      </Modal>
      <Modal open={editing !== null} onClose={() => setEditing(null)} title={t.accounts.edit}>
        {editing && <EditAccount key={editing.id} account={editing} onDone={() => setEditing(null)} />}
      </Modal>
    </div>
  );
}

function AccountCard({ account: a, onEdit }: { account: AccountWithBalance; onEdit: () => void }) {
  const { t, locale } = useI18n();
  const bank = a.bank ? BANKS.find((b) => b.id === a.bank)?.name[locale] : null;
  return (
    <li className={`card flex flex-col gap-3 p-4 ${a.archived ? "opacity-60" : ""}`}>
      <div className="flex items-start gap-3">
        <span className="mt-1 size-3 shrink-0 rounded-full" style={{ backgroundColor: a.color }} aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold" dir="auto">
            {a.name}
          </p>
          <p className="truncate text-xs text-muted">
            {t.accounts.types[a.type]}
            {bank && ` · ${bank}`}
            {a.last4.length > 0 && ` · ${a.last4.map((d) => `••${d}`).join(" ")}`}
          </p>
        </div>
        <button type="button" className="btn-ghost -m-2 p-2" onClick={onEdit} aria-label={t.accounts.edit}>
          <Pencil className="size-4" aria-hidden />
        </button>
      </div>
      <p className={`text-2xl font-bold tabular ${a.balance < 0 ? "text-danger" : ""}`}>{formatMoney(a.balance, locale)}</p>
      <div className="flex items-center justify-between gap-2 text-xs text-muted">
        <span className="tabular">
          {t.accounts.thisMonth}: <span className="text-primary">+{formatMoney(a.periodIn, locale)}</span> ·{" "}
          <span>−{formatMoney(a.periodOut, locale)}</span>
        </span>
        <Link href={`/transactions?account=${a.id}`} className="shrink-0 font-medium text-primary hover:underline">
          {t.accounts.viewTransactions}
        </Link>
      </div>
    </li>
  );
}

function AccountForm({ account, onDone }: { account?: AccountWithBalance; onDone: () => void }) {
  const { t, locale } = useI18n();
  const [state, action] = useActionState<ActionResult, FormData>(account ? updateAccount : createAccount, {});
  const [color, setColor] = useState(account?.color ?? SWATCHES[0]);
  useEffect(() => {
    if (state.ok) onDone();
  }, [state, onDone]);

  return (
    <form action={action} className="space-y-4">
      {account && <input type="hidden" name="id" value={account.id} />}
      {state.error && <Alert>{state.error}</Alert>}
      <div>
        <label htmlFor="acc-name" className="label">
          {t.accounts.name}
        </label>
        <input
          id="acc-name"
          name="name"
          required
          maxLength={60}
          defaultValue={account?.name}
          placeholder={t.accounts.namePlaceholder}
          className="input"
          dir="auto"
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="acc-bank" className="label">
            {t.accounts.bank}
          </label>
          <select id="acc-bank" name="bank" defaultValue={account?.bank ?? ""} className="input">
            <option value="">—</option>
            {BANKS.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name[locale]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="acc-type" className="label">
            {t.accounts.type}
          </label>
          <select id="acc-type" name="type" defaultValue={account?.type ?? "current"} className="input">
            {ACCOUNT_TYPES.map((ty) => (
              <option key={ty} value={ty}>
                {t.accounts.types[ty]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="acc-last4" className="label">
          {t.accounts.last4} <span className="font-normal text-muted">({t.common.optional})</span>
        </label>
        <input
          id="acc-last4"
          name="last4"
          inputMode="numeric"
          maxLength={40}
          defaultValue={account?.last4.join(", ")}
          placeholder="4567, 1234"
          className="input"
          dir="ltr"
        />
        <p className="mt-1 text-xs text-muted">{t.accounts.last4Help}</p>
      </div>
      {!account && (
        <div>
          <label htmlFor="acc-balance" className="label">
            {t.accounts.balance}
          </label>
          <input
            id="acc-balance"
            name="balance"
            type="number"
            inputMode="decimal"
            step="0.01"
            required
            defaultValue="0"
            className="input text-lg font-semibold tabular"
            dir="ltr"
          />
          <p className="mt-1 text-xs text-muted">{t.accounts.balanceHelp}</p>
        </div>
      )}
      <fieldset>
        <legend className="label">{t.accounts.color}</legend>
        <input type="hidden" name="color" value={color} />
        <div className="flex flex-wrap gap-2">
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
        </div>
      </fieldset>
      <SubmitButton className="btn-primary w-full" pendingText={t.common.saving}>
        {account ? t.common.save : t.accounts.add}
      </SubmitButton>
    </form>
  );
}

function EditAccount({ account, onDone }: { account: AccountWithBalance; onDone: () => void }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [state, action] = useActionState<ActionResult, FormData>(setAccountBalance, {});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (state.ok) onDone();
  }, [state, onDone]);

  return (
    <div className="space-y-6">
      <form action={action} className="space-y-2 rounded-xl bg-subtle p-4">
        <input type="hidden" name="id" value={account.id} />
        <label htmlFor="acc-set-balance" className="label">
          {t.accounts.setBalance}
        </label>
        {state.error && <Alert>{state.error}</Alert>}
        <div className="flex gap-2">
          <input
            id="acc-set-balance"
            name="balance"
            type="number"
            inputMode="decimal"
            step="0.01"
            required
            defaultValue={account.balance}
            className="input flex-1 font-semibold tabular"
            dir="ltr"
          />
          <SubmitButton className="btn-secondary">{t.common.save}</SubmitButton>
        </div>
        <p className="text-xs text-muted">
          {t.accounts.setBalanceHelp} {fmt(t.accounts.asOf, { date: formatDate(account.balance_date, locale) })}
        </p>
      </form>

      <AccountForm account={account} onDone={onDone} />

      {error && <Alert>{error}</Alert>}
      <div className="flex gap-2 border-t border-border pt-4">
        <button
          type="button"
          className="btn-secondary flex-1"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await setAccountArchived(account.id, !account.archived);
              if (res.error) setError(res.error);
              else {
                onDone();
                router.refresh();
              }
            })
          }
        >
          {account.archived ? t.accounts.unarchive : t.accounts.archive}
        </button>
        <button
          type="button"
          className="btn-ghost flex-1 text-danger"
          disabled={pending}
          onClick={() => {
            if (!window.confirm(t.accounts.deleteConfirm)) return;
            start(async () => {
              const res = await deleteAccount(account.id);
              if (res.error) setError(res.error);
              else {
                onDone();
                router.refresh();
              }
            });
          }}
        >
          <Trash2 className="size-4" aria-hidden />
          {t.common.delete}
        </button>
      </div>
    </div>
  );
}

function TransferSection({ accounts }: { accounts: AccountWithBalance[] }) {
  const { t } = useI18n();
  // Remount after a successful save to reset the form.
  const [instance, setInstance] = useState(0);
  return (
    <section className="card p-4 sm:p-5">
      <h2 className="font-semibold">{t.accounts.transfer}</h2>
      <p className="mb-4 text-xs text-muted">{t.accounts.transferHelp}</p>
      {accounts.length < 2 ? (
        <p className="text-sm text-muted">{t.accounts.needTwo}</p>
      ) : (
        <TransferForm key={instance} accounts={accounts} onSaved={() => setInstance((i) => i + 1)} />
      )}
    </section>
  );
}

function TransferForm({ accounts, onSaved }: { accounts: AccountWithBalance[]; onSaved: () => void }) {
  const { t } = useI18n();
  const [state, action] = useActionState<ActionResult, FormData>(createInternalTransfer, {});
  const [now] = useState(() => toLocalInputValue(new Date()));
  useEffect(() => {
    if (!state.ok) return;
    const id = setTimeout(onSaved, 1500); // show the success message, then reset
    return () => clearTimeout(id);
  }, [state, onSaved]);

  return (
    <form action={action} className="space-y-3">
      {state.error && <Alert>{state.error}</Alert>}
      {state.ok && state.message && <Alert kind="success">{state.message}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="tr-from" className="label">
            {t.accounts.from}
          </label>
          <select id="tr-from" name="fromId" defaultValue={accounts[0].id} className="input">
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="tr-to" className="label">
            {t.accounts.to}
          </label>
          <select id="tr-to" name="toId" defaultValue={accounts[1].id} className="input">
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor="tr-amount" className="label">
            {t.add.amount} (SAR)
          </label>
          <input
            id="tr-amount"
            name="amount"
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0.01"
            required
            className="input font-semibold tabular"
            dir="ltr"
          />
        </div>
        <div>
          <label htmlFor="tr-date" className="label">
            {t.add.dateTime}
          </label>
          <input
            id="tr-date"
            name="occurredAt"
            type="datetime-local"
            required
            defaultValue={now}
            suppressHydrationWarning
            className="input"
            dir="ltr"
          />
        </div>
        <div>
          <label htmlFor="tr-note" className="label">
            {t.add.note} <span className="font-normal text-muted">({t.common.optional})</span>
          </label>
          <input id="tr-note" name="note" maxLength={200} className="input" />
        </div>
      </div>
      <SubmitButton className="btn-primary w-full" pendingText={t.common.saving}>
        <ArrowLeftRight className="size-4" aria-hidden />
        {t.accounts.transfer}
      </SubmitButton>
    </form>
  );
}
