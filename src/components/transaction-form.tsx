"use client";

import { useActionState, useEffect, useState } from "react";
import { createTransaction, updateTransaction, type ActionResult } from "@/app/actions/transactions";
import { Alert, SubmitButton } from "@/components/ui";
import type { AccountOption, CategoryOption } from "@/lib/data";
import { toLocalInputValue } from "@/lib/dates";
import { fmt } from "@/lib/i18n/dictionaries";
import { useI18n } from "@/lib/i18n/client";
import { BANKS } from "@/lib/sms/banks";
import { PAYMENT_METHODS, TXN_KINDS } from "@/lib/validation";

export interface EditableTransaction {
  id: string;
  amount: number;
  type: "expense" | "income";
  kind: string;
  category_id: string | null;
  merchant: string | null;
  occurred_at: string;
  payment_method: string | null;
  bank: string | null;
  card_last4: string | null;
  note: string | null;
  account_id: string | null;
}

/**
 * Add or edit a transaction. Used on /add (manual entry) and in the edit
 * modal on /transactions.
 */
export function TransactionForm(props: {
  categories: CategoryOption[];
  accounts?: AccountOption[];
  initial?: EditableTransaction;
  onDone?: () => void;
}) {
  // Remounting with a new key resets the action state for "add another".
  const [instance, setInstance] = useState(0);
  return <TransactionFormInner key={instance} {...props} onAnother={() => setInstance((i) => i + 1)} />;
}

function TransactionFormInner({
  categories,
  accounts = [],
  initial,
  onDone,
  onAnother,
}: {
  onAnother: () => void;
  categories: CategoryOption[];
  accounts?: AccountOption[];
  initial?: EditableTransaction;
  onDone?: () => void;
}) {
  const { t, locale } = useI18n();
  const editing = Boolean(initial);
  const [state, action] = useActionState<ActionResult, FormData>(editing ? updateTransaction : createTransaction, {});
  const [type, setType] = useState<"expense" | "income">(initial?.type ?? "expense");
  const [merchant, setMerchant] = useState(initial?.merchant ?? "");
  const [categoryId, setCategoryId] = useState(initial?.category_id ?? "");
  // Default "now" (Riyadh time). Server and client may differ by a minute,
  // so the input below suppresses that hydration warning.
  const [now] = useState(() => toLocalInputValue(new Date()));

  useEffect(() => {
    if (state.ok && onDone) onDone();
  }, [state, onDone]);

  const categoryChanged = editing && categoryId !== (initial?.category_id ?? "");

  if (state.ok && !editing) {
    return (
      <div className="space-y-4">
        <Alert kind="success">{state.message}</Alert>
        <button type="button" className="btn-primary w-full" onClick={onAnother}>
          {t.add.another}
        </button>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-4">
      {initial && <input type="hidden" name="id" value={initial.id} />}
      {state.error && <Alert>{state.error}</Alert>}

      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t.add.type}>
        {(["expense", "income"] as const).map((v) => (
          <label
            key={v}
            className={`btn cursor-pointer border ${type === v ? (v === "expense" ? "border-danger bg-danger-soft text-danger" : "border-primary bg-primary-soft text-primary") : "border-border bg-card"}`}
          >
            <input type="radio" name="type" value={v} checked={type === v} onChange={() => setType(v)} className="sr-only" />
            {t.types[v]}
          </label>
        ))}
      </div>

      <div>
        <label htmlFor="amount" className="label">
          {t.add.amount} (SAR)
        </label>
        <input
          id="amount"
          name="amount"
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0.01"
          max="999999999"
          required
          defaultValue={initial?.amount}
          className="input text-lg font-semibold tabular"
          dir="ltr"
        />
      </div>

      {accounts.length > 0 && <AccountSelect accounts={accounts} initial={initial} />}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="merchant" className="label">
            {t.add.merchant}
          </label>
          <input
            id="merchant"
            name="merchant"
            maxLength={120}
            value={merchant}
            onChange={(e) => setMerchant(e.target.value)}
            className="input"
          />
        </div>
        <div>
          <label htmlFor="categoryId" className="label">
            {t.add.category}
          </label>
          <select
            id="categoryId"
            name="categoryId"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="input"
          >
            <option value="">{editing ? t.common.uncategorized : t.add.autoCategory}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="occurredAt" className="label">
            {t.add.dateTime}
          </label>
          <input
            id="occurredAt"
            name="occurredAt"
            type="datetime-local"
            required
            defaultValue={initial ? toLocalInputValue(new Date(initial.occurred_at)) : now}
            suppressHydrationWarning
            className="input"
            dir="ltr"
          />
        </div>
        <div>
          <label htmlFor="paymentMethod" className="label">
            {t.add.paymentMethod}
          </label>
          <select id="paymentMethod" name="paymentMethod" defaultValue={initial?.payment_method ?? ""} className="input">
            <option value="">—</option>
            {PAYMENT_METHODS.map((p) => (
              <option key={p} value={p}>
                {t.payment[p]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {editing && (
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="kind" className="label">
              {t.add.kind}
            </label>
            <select id="kind" name="kind" defaultValue={initial?.kind ?? "other"} className="input">
              {TXN_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t.kinds[k]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="bank" className="label">
              {t.add.bank}
            </label>
            <select id="bank" name="bank" defaultValue={initial?.bank ?? ""} className="input">
              <option value="">—</option>
              {BANKS.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name[locale]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="cardLast4" className="label">
              {t.add.card}
            </label>
            <input
              id="cardLast4"
              name="cardLast4"
              inputMode="numeric"
              pattern="\d{4}"
              maxLength={4}
              defaultValue={initial?.card_last4 ?? ""}
              className="input"
              dir="ltr"
            />
          </div>
        </div>
      )}

      <div>
        <label htmlFor="note" className="label">
          {t.add.note} <span className="font-normal text-muted">({t.common.optional})</span>
        </label>
        <textarea id="note" name="note" maxLength={500} rows={2} defaultValue={initial?.note ?? ""} className="input" />
      </div>

      {merchant.trim() && categoryId && (!editing || categoryChanged) && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="rememberRule" defaultChecked={categoryChanged} className="mt-0.5 size-4 accent-[var(--primary)]" />
          <span>{fmt(t.txn.rememberRule, { merchant: merchant.trim() })}</span>
        </label>
      )}

      <SubmitButton className="btn-primary w-full" pendingText={t.common.saving}>
        {editing ? t.common.save : t.add.addTransaction}
      </SubmitButton>
    </form>
  );
}

/** Which of the user's accounts the money left or entered. */
function AccountSelect({ accounts, initial }: { accounts: AccountOption[]; initial?: EditableTransaction }) {
  const { t } = useI18n();
  const active = accounts.filter((a) => !a.archived || a.id === initial?.account_id);
  // New entries default to the only account when there is just one.
  const fallback = !initial && active.length === 1 ? active[0].id : "";
  return (
    <div>
      <label htmlFor="accountId" className="label">
        {t.accounts.account}
      </label>
      <select id="accountId" name="accountId" defaultValue={initial?.account_id ?? fallback} className="input">
        <option value="">{t.accounts.noAccount}</option>
        {active.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
    </div>
  );
}
