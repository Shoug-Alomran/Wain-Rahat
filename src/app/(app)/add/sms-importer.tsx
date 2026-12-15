"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, CopyCheck, FileWarning, LoaderCircle, Sparkles, Trash2 } from "lucide-react";
import { saveSmsTransactions } from "@/app/actions/transactions";
import type { ParseResponse, PreviewRow } from "@/app/api/sms/parse/route";
import { CategoryIcon } from "@/components/category-icon";
import { TransactionForm } from "@/components/transaction-form";
import { Alert, Modal } from "@/components/ui";
import type { AccountOption, CategoryOption } from "@/lib/data";
import { fromLocalInputValue, toLocalInputValue } from "@/lib/dates";
import { formatMoney } from "@/lib/format";
import { fmt, type Dict } from "@/lib/i18n/dictionaries";
import { useI18n } from "@/lib/i18n/client";
import { BANKS } from "@/lib/sms/banks";
import { SAMPLE_PASTE } from "@/lib/sms/samples";
import { TXN_KINDS } from "@/lib/validation";

interface EditableRow extends PreviewRow {
  include: boolean;
  /** Category suggested by the server, to detect user corrections. */
  suggestedCategoryId: string | null;
}

export function SmsImporter({ categories, accounts }: { categories: CategoryOption[]; accounts: AccountOption[] }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [text, setText] = useState("");
  const [defaultBank, setDefaultBank] = useState("");
  const [rows, setRows] = useState<EditableRow[] | null>(null);
  const [failed, setFailed] = useState<ParseResponse["failed"]>([]);
  const [storeRaw, setStoreRaw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [saving, startSaving] = useTransition();
  const [manualOpen, setManualOpen] = useState(false);

  async function parse() {
    setError(null);
    setSuccess(null);
    setParsing(true);
    try {
      const res = await fetch("/api/sms/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, defaultBank: defaultBank || null }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        if (res.status === 429) setError(t.common.tooMany);
        else if (res.status === 401) router.push("/login?next=/add");
        else setError(t.errors[(body.error as keyof Dict["errors"]) ?? "invalidInput"] ?? t.common.somethingWrong);
        return;
      }
      const data = (await res.json()) as ParseResponse;
      setRows(data.rows.map((r) => ({ ...r, include: !r.duplicate, suggestedCategoryId: r.categoryId })));
      setFailed(data.failed);
      setStoreRaw(data.storeRaw);
    } catch {
      setError(t.common.somethingWrong);
    } finally {
      setParsing(false);
    }
  }

  const update = (key: string, patch: Partial<EditableRow>) =>
    setRows((rs) => rs?.map((r) => (r.key === key ? { ...r, ...patch } : r)) ?? null);

  const selected = rows?.filter((r) => r.include) ?? [];

  function save() {
    if (!selected.length) {
      setError(t.add.nothingToSave);
      return;
    }
    setError(null);
    startSaving(async () => {
      const result = await saveSmsTransactions({
        rows: selected.map((r) => ({
          amount: r.amount,
          currency: r.currency,
          type: r.type,
          kind: r.kind,
          categoryId: r.categoryId,
          merchant: r.merchant,
          occurredAt: r.occurredAt,
          bank: r.bank,
          cardLast4: r.cardLast4,
          paymentMethod: r.paymentMethod,
          raw: r.raw,
          accountId: r.accountId,
          rememberCategory: Boolean(r.merchant && r.categoryId && r.categoryId !== r.suggestedCategoryId),
        })),
      });
      if (result.error) {
        setError(result.error);
        return;
      }
      setSuccess(result.message ?? t.common.saved);
      setRows(null);
      setFailed([]);
      setText("");
    });
  }

  const dupCount = rows?.filter((r) => r.duplicate).length ?? 0;

  return (
    <div className="space-y-5">
      {success && (
        <Alert kind="success">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <CircleCheck className="size-4" aria-hidden />
            {success}
            <Link href="/dashboard" className="font-semibold underline">
              {t.nav.dashboard}
            </Link>
            <Link href="/transactions" className="font-semibold underline">
              {t.nav.transactions}
            </Link>
          </span>
        </Alert>
      )}

      {!rows && (
        <div className="card space-y-4 p-4 sm:p-5">
          <div>
            <label htmlFor="sms" className="label">
              {t.add.pasteLabel}
            </label>
            <p className="mb-2 text-xs text-muted">{t.add.pasteHint}</p>
            <textarea
              id="sms"
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={10}
              maxLength={50_000}
              placeholder={t.add.pastePlaceholder}
              className="input min-h-56 font-mono text-sm leading-relaxed"
              dir="auto"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <div>
              <label htmlFor="defaultBank" className="label">
                {t.add.defaultBank}
              </label>
              <select id="defaultBank" value={defaultBank} onChange={(e) => setDefaultBank(e.target.value)} className="input">
                <option value="">{t.add.autoDetect}</option>
                {BANKS.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name[locale]}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex gap-2">
              <button type="button" className="btn-secondary" onClick={() => setText(SAMPLE_PASTE)}>
                <Sparkles className="size-4" aria-hidden />
                {t.add.trySample}
              </button>
              <button type="button" className="btn-primary flex-1" disabled={!text.trim() || parsing} onClick={parse}>
                {parsing && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
                {parsing ? t.add.parsing : t.add.parse}
              </button>
            </div>
          </div>
          {error && <Alert>{error}</Alert>}
        </div>
      )}

      {rows && (
        <section className="space-y-4" aria-labelledby="preview-title">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="preview-title" className="text-lg font-semibold">
                {t.add.previewTitle}
              </h2>
              <p className="text-sm text-muted">
                {fmt(t.add.previewBody, { ok: rows.length - dupCount, dup: dupCount, failed: failed.length })}
              </p>
            </div>
            <button type="button" className="btn-ghost" onClick={() => setRows(null)}>
              {t.common.back}
            </button>
          </div>

          <p className="text-xs text-muted">{storeRaw ? t.add.storeRawOn : t.add.storeRawNote}</p>

          <ul className="space-y-3">
            {rows.map((r) => (
              <PreviewCard key={r.key} row={r} categories={categories} accounts={accounts} onChange={(p) => update(r.key, p)} />
            ))}
          </ul>

          {failed.length > 0 && (
            <div className="card space-y-3 border-warning/40 p-4">
              <div className="flex items-start gap-3">
                <FileWarning className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden />
                <div>
                  <h3 className="font-semibold">{t.add.failedTitle}</h3>
                  <p className="text-sm text-muted">{t.add.failedBody}</p>
                </div>
              </div>
              <ul className="space-y-2">
                {failed.map((f) => (
                  <li key={f.key} className="rounded-xl bg-subtle p-3">
                    <p className="mb-1 text-xs font-medium text-warning">
                      {t.failReasons[f.reason as keyof Dict["failReasons"]] ?? f.reason}
                    </p>
                    <pre className="whitespace-pre-wrap break-words font-sans text-sm" dir="auto">
                      {f.raw}
                    </pre>
                    <div className="mt-2 flex gap-2">
                      <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => setManualOpen(true)}>
                        {t.add.addManually}
                      </button>
                      <button
                        type="button"
                        className="btn-ghost px-3 py-1.5 text-xs"
                        onClick={() => setFailed((fs) => fs.filter((x) => x.key !== f.key))}
                      >
                        <Trash2 className="size-3.5" aria-hidden />
                        {t.add.discard}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {error && <Alert>{error}</Alert>}

          <div className="sticky bottom-20 z-10 md:bottom-4">
            <button type="button" className="btn-primary w-full py-3 shadow-lg" disabled={saving || !selected.length} onClick={save}>
              {saving && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
              {saving ? t.common.saving : fmt(t.add.saveSelected, { count: selected.length })}
            </button>
          </div>
        </section>
      )}

      <Modal open={manualOpen} onClose={() => setManualOpen(false)} title={t.add.manualTitle}>
        <TransactionForm categories={categories} accounts={accounts} />
      </Modal>
    </div>
  );
}

function PreviewCard({
  row,
  categories,
  accounts,
  onChange,
}: {
  row: EditableRow;
  categories: CategoryOption[];
  accounts: AccountOption[];
  onChange: (patch: Partial<EditableRow>) => void;
}) {
  const { t, locale } = useI18n();
  const cat = categories.find((c) => c.id === row.categoryId);
  const id = `row-${row.key}`;
  return (
    <li className={`card p-4 transition-opacity ${row.include ? "" : "opacity-60"}`}>
      <div className="mb-3 flex items-start gap-3">
        <input
          type="checkbox"
          id={`${id}-include`}
          checked={row.include}
          onChange={(e) => onChange({ include: e.target.checked })}
          className="mt-2 size-5 shrink-0 accent-[var(--primary)]"
          aria-label={t.add.include}
        />
        <CategoryIcon icon={cat?.icon} color={cat?.color} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold" dir="auto">
            {row.merchant ?? t.common.unknown}
          </p>
          <p className="text-xs text-muted">
            {t.kinds[row.kind as keyof Dict["kinds"]]}
            {row.bank && ` · ${BANKS.find((b) => b.id === row.bank)?.name[locale]}`}
            {row.cardLast4 && ` · ••${row.cardLast4}`}
          </p>
        </div>
        <p className={`shrink-0 font-semibold tabular ${row.type === "income" ? "text-primary" : ""}`}>
          {row.type === "income" ? "+" : "−"}
          {formatMoney(row.amount, locale, row.currency)}
        </p>
      </div>

      {(row.duplicate || row.warnings.length > 0) && (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {row.duplicate && (
            <span className="chip bg-subtle text-muted" title={t.add.duplicateHint}>
              <CopyCheck className="size-3" aria-hidden />
              {t.add.duplicate}
            </span>
          )}
          {row.warnings.map((w) => (
            <span key={w} className="chip bg-warning-soft text-warning">
              {t.warnings[w as keyof Dict["warnings"]] ?? w}
            </span>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <div>
          <label htmlFor={`${id}-amount`} className="mb-1 block text-xs text-muted">
            {t.add.amount}
          </label>
          <input
            id={`${id}-amount`}
            type="number"
            step="0.01"
            min="0.01"
            inputMode="decimal"
            value={row.amount}
            onChange={(e) => onChange({ amount: Number(e.target.value) })}
            className="input py-2 tabular"
            dir="ltr"
          />
        </div>
        <div>
          <label htmlFor={`${id}-kind`} className="mb-1 block text-xs text-muted">
            {t.add.kind}
          </label>
          <select
            id={`${id}-kind`}
            value={row.kind}
            onChange={(e) => {
              const kind = e.target.value;
              onChange({ kind, type: kind === "deposit" || kind === "refund" ? "income" : "expense" });
            }}
            className="input py-2"
          >
            {TXN_KINDS.map((k) => (
              <option key={k} value={k}>
                {t.kinds[k]}
              </option>
            ))}
          </select>
        </div>
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor={`${id}-merchant`} className="mb-1 block text-xs text-muted">
            {t.add.merchant}
          </label>
          <input
            id={`${id}-merchant`}
            value={row.merchant ?? ""}
            maxLength={120}
            onChange={(e) => onChange({ merchant: e.target.value || null })}
            className="input py-2"
            dir="auto"
          />
        </div>
        <div>
          <label htmlFor={`${id}-category`} className="mb-1 block text-xs text-muted">
            {t.add.category}
          </label>
          <select
            id={`${id}-category`}
            value={row.categoryId ?? ""}
            onChange={(e) => onChange({ categoryId: e.target.value || null })}
            className="input py-2"
          >
            <option value="">{t.common.uncategorized}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-date`} className="mb-1 block text-xs text-muted">
            {t.add.dateTime}
          </label>
          <input
            id={`${id}-date`}
            type="datetime-local"
            value={toLocalInputValue(new Date(row.occurredAt))}
            onChange={(e) => {
              const d = fromLocalInputValue(e.target.value);
              if (d) onChange({ occurredAt: d.toISOString() });
            }}
            className="input py-2"
            dir="ltr"
          />
        </div>
      </div>

      {accounts.length > 0 && (
        <div className="mt-2">
          <label htmlFor={`${id}-account`} className="mb-1 block text-xs text-muted">
            {t.accounts.account}
          </label>
          <select
            id={`${id}-account`}
            value={row.accountId ?? ""}
            onChange={(e) => onChange({ accountId: e.target.value || null })}
            className="input py-2 sm:w-1/2"
          >
            <option value="">{t.accounts.noAccount}</option>
            {accounts
              .filter((a) => !a.archived)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
        </div>
      )}

      {row.categoryId !== row.suggestedCategoryId && row.merchant && row.categoryId && (
        <p className="mt-2 text-xs text-primary">{fmt(t.txn.rememberRule, { merchant: row.merchant })}</p>
      )}

      <details className="mt-3 text-xs text-muted">
        <summary className="cursor-pointer select-none">{t.txn.rawSms}</summary>
        <pre className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-subtle p-2 font-sans" dir="auto">
          {row.raw}
        </pre>
      </details>
    </li>
  );
}
