"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { CircleCheck, CopyCheck, FileUp, LoaderCircle, Lock } from "lucide-react";
import { previewStatement, saveStatement, type StatementPreviewRow } from "@/app/actions/statements";
import { CategoryIcon } from "@/components/category-icon";
import { Alert } from "@/components/ui";
import { normalizeMerchant } from "@/lib/categorize";
import type { AccountOption, CategoryOption } from "@/lib/data";
import { formatDate, formatMoney } from "@/lib/format";
import { fmt } from "@/lib/i18n/dictionaries";
import { useI18n } from "@/lib/i18n/client";
import {
  closingBalance,
  columnLabels,
  detectDateOrder,
  FIELDS,
  findHeader,
  rowsFromTable,
  type AmountSign,
  type DateOrder,
  type Field,
  type Mapping,
  type StatementRow,
  type Table,
} from "@/lib/statements/parse";
import { MAX_FILE_BYTES, PdfPasswordError, readStatementFile, type ReadResult } from "@/lib/statements/read";

const CHUNK = 500;

interface Loaded {
  file: File;
  result: ReadResult;
}

interface PreviewItem extends StatementRow, StatementPreviewRow {
  key: string;
  occurrence: number;
  include: boolean;
  suggestedCategoryId: string | null;
}

/** Occurrence number of each row among identical rows (stable dedup ids). */
function withOccurrence(rows: StatementRow[]) {
  const counts = new Map<string, number>();
  return rows.map((r) => {
    const k = [new Date(r.occurredAt).toISOString(), r.amount.toFixed(2), r.type, normalizeMerchant(r.description)].join("|");
    const n = counts.get(k) ?? 0;
    counts.set(k, n + 1);
    return { ...r, occurrence: n };
  });
}

export function StatementImporter({ categories, accounts }: { categories: CategoryOption[]; accounts: AccountOption[] }) {
  const { t } = useI18n();
  const active = accounts.filter((a) => !a.archived);
  const [accountId, setAccountId] = useState(active.length === 1 ? active[0].id : "");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [items, setItems] = useState<PreviewItem[] | null>(null);
  const [closing, setClosing] = useState<{ amount: number; at: string } | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const reset = () => {
    setLoaded(null);
    setItems(null);
    setClosing(null);
    setDone(null);
  };

  if (done) {
    return (
      <div className="card space-y-4 p-5">
        <Alert kind="success">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <CircleCheck className="size-4" aria-hidden />
            {done}
            <Link href="/transactions" className="font-semibold underline">
              {t.nav.transactions}
            </Link>
            <Link href="/accounts" className="font-semibold underline">
              {t.nav.accounts}
            </Link>
          </span>
        </Alert>
        <button type="button" className="btn-secondary w-full" onClick={reset}>
          {t.statement.another}
        </button>
      </div>
    );
  }

  if (items) {
    return (
      <PreviewStep
        items={items}
        setItems={setItems}
        categories={categories}
        account={active.find((a) => a.id === accountId) ?? null}
        closing={closing}
        onBack={() => setItems(null)}
        onDone={setDone}
      />
    );
  }

  if (loaded) {
    return (
      <MappingStep
        loaded={loaded}
        accountId={accountId || null}
        onBack={reset}
        onPreview={(rows, close) => {
          setItems(rows);
          setClosing(close);
        }}
      />
    );
  }

  return <PickStep accounts={active} accountId={accountId} setAccountId={setAccountId} onLoaded={setLoaded} />;
}

// ------------------------------------------------------------------ pick ---

function PickStep({
  accounts,
  accountId,
  setAccountId,
  onLoaded,
}: {
  accounts: AccountOption[];
  accountId: string;
  setAccountId: (id: string) => void;
  onLoaded: (l: Loaded) => void;
}) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needPassword, setNeedPassword] = useState<null | { incorrect: boolean }>(null);
  const [password, setPassword] = useState("");

  async function read(f: File, pw?: string) {
    setError(null);
    if (f.size > MAX_FILE_BYTES) {
      setError(t.statement.tooLarge);
      return;
    }
    setReading(true);
    try {
      const result = await readStatementFile(f, pw);
      if (result.sheets.every((s) => s.table.length === 0)) {
        setError(result.kind === "pdf" ? t.statement.scanned : t.statement.unreadable);
        return;
      }
      setNeedPassword(null);
      onLoaded({ file: f, result });
    } catch (e) {
      if (e instanceof PdfPasswordError) setNeedPassword({ incorrect: e.incorrect });
      else setError(t.statement.unreadable);
    } finally {
      setReading(false);
    }
  }

  return (
    <div className="card space-y-4 p-4 sm:p-5">
      <p className="text-sm text-muted">{t.statement.intro}</p>

      {accounts.length > 0 ? (
        <div>
          <label htmlFor="st-account" className="label">
            {t.statement.account}
          </label>
          <select id="st-account" value={accountId} onChange={(e) => setAccountId(e.target.value)} className="input">
            <option value="">{t.accounts.noAccount}</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <Alert kind="info">
          {t.statement.noAccountsHint}{" "}
          <Link href="/accounts" className="font-semibold underline">
            {t.nav.accounts}
          </Link>
        </Alert>
      )}

      <input
        ref={input}
        type="file"
        accept=".pdf,.csv,.txt,.xlsx,.xls,.xlsm,application/pdf,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          setFile(f);
          setPassword("");
          void read(f);
        }}
      />
      <button
        type="button"
        className="flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-border p-8 text-center hover:bg-subtle"
        onClick={() => input.current?.click()}
        disabled={reading}
      >
        {reading ? <LoaderCircle className="size-7 animate-spin text-primary" aria-hidden /> : <FileUp className="size-7 text-primary" aria-hidden />}
        <span className="font-semibold">{reading ? t.statement.reading : t.statement.chooseFile}</span>
        <span className="text-xs text-muted">{file && !reading ? file.name : t.statement.fileTypes}</span>
      </button>

      {needPassword && file && (
        <form
          className="space-y-2 rounded-xl bg-subtle p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void read(file, password);
          }}
        >
          <p className="flex items-center gap-2 font-medium">
            <Lock className="size-4" aria-hidden />
            {t.statement.passwordTitle}
          </p>
          <p className="text-xs text-muted">{t.statement.passwordBody}</p>
          {needPassword.incorrect && <Alert>{t.statement.wrongPassword}</Alert>}
          <div className="flex gap-2">
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-label={t.statement.password}
              placeholder={t.statement.password}
              autoComplete="off"
              className="input flex-1"
              dir="ltr"
            />
            <button type="submit" className="btn-primary" disabled={!password || reading}>
              {t.statement.open}
            </button>
          </div>
        </form>
      )}

      {error && <Alert>{error}</Alert>}
    </div>
  );
}

// --------------------------------------------------------------- mapping ---

function MappingStep({
  loaded,
  accountId,
  onBack,
  onPreview,
}: {
  loaded: Loaded;
  accountId: string | null;
  onBack: () => void;
  onPreview: (rows: PreviewItem[], closing: { amount: number; at: string } | null) => void;
}) {
  const { t, locale } = useI18n();
  const sheets = loaded.result.sheets;
  // Start on the sheet whose header we recognise.
  const initialSheet = Math.max(
    0,
    sheets.findIndex((s) => findHeader(s.table)),
  );
  const [sheetIdx, setSheetIdx] = useState(initialSheet);
  const table: Table = useMemo(() => sheets[sheetIdx]?.table ?? [], [sheets, sheetIdx]);
  const detected = useMemo(() => findHeader(table), [table]);
  const [overrides, setOverrides] = useState<Partial<Mapping>>({});
  const mapping: Mapping = useMemo(
    () => ({ ...(detected?.mapping ?? { date: null, description: null, debit: null, credit: null, amount: null, balance: null }), ...overrides }),
    [detected, overrides],
  );
  const headerRow = detected?.row ?? -1;
  const labels = useMemo(() => columnLabels(table, detected ? detected.row : null), [table, detected]);
  const autoOrder = useMemo(
    () => detectDateOrder(mapping.date === null ? [] : table.slice(headerRow + 1, headerRow + 200).map((r) => r[mapping.date!])),
    [table, headerRow, mapping.date],
  );
  const [order, setOrder] = useState<DateOrder | null>(null);
  const [sign, setSign] = useState<AmountSign>("negative-out");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { rows, skipped } = useMemo(
    () =>
      rowsFromTable(table, headerRow, mapping, {
        order: order ?? autoOrder,
        amountSign: sign,
        mergeContinuation: loaded.result.kind === "pdf",
      }),
    [table, headerRow, mapping, order, autoOrder, sign, loaded.result.kind],
  );
  const singleAmount = mapping.amount !== null && mapping.debit === null && mapping.credit === null;

  async function next() {
    setBusy(true);
    setError(null);
    try {
      const all = withOccurrence(rows);
      const flags: StatementPreviewRow[] = [];
      for (let i = 0; i < all.length; i += CHUNK) {
        const chunk = all.slice(i, i + CHUNK);
        const res = await previewStatement({
          accountId,
          rows: chunk.map((r) => ({
            occurredAt: r.occurredAt,
            dateOnly: r.dateOnly,
            description: r.description || r.merchant || "—",
            merchant: r.merchant,
            amount: r.amount,
            type: r.type,
            kind: r.kind,
            occurrence: r.occurrence,
          })),
        });
        if (res.error || !res.rows) {
          setError(res.error ?? t.common.somethingWrong);
          return;
        }
        flags.push(...res.rows);
      }
      onPreview(
        all.map((r, i) => ({
          ...r,
          ...flags[i],
          key: `${r.line}`,
          include: !flags[i].duplicate && !flags[i].possibleDuplicate,
          suggestedCategoryId: flags[i].categoryId,
        })),
        closingBalance(rows),
      );
    } catch {
      setError(t.common.somethingWrong);
    } finally {
      setBusy(false);
    }
  }

  const setField = (f: Field, v: string) => setOverrides((o) => ({ ...o, [f]: v === "" ? null : Number(v) }));

  return (
    <div className="space-y-4">
      <div className="card space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-semibold">{t.statement.mapTitle}</h2>
            <p className="text-sm text-muted">{detected ? t.statement.mapBody : t.statement.noHeader}</p>
            <p className="mt-1 truncate text-xs text-muted" dir="auto">
              {loaded.file.name}
            </p>
          </div>
          <button type="button" className="btn-ghost" onClick={onBack}>
            {t.common.back}
          </button>
        </div>

        {sheets.length > 1 && (
          <div>
            <label htmlFor="st-sheet" className="label">
              {t.statement.sheet}
            </label>
            <select
              id="st-sheet"
              value={sheetIdx}
              onChange={(e) => {
                setSheetIdx(Number(e.target.value));
                setOverrides({});
              }}
              className="input"
            >
              {sheets.map((s, i) => (
                <option key={i} value={i}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {FIELDS.map((f) => (
            <div key={f}>
              <label htmlFor={`st-${f}`} className="mb-1 block text-xs text-muted">
                {t.statement.fields[f]}
              </label>
              <select id={`st-${f}`} value={mapping[f] ?? ""} onChange={(e) => setField(f, e.target.value)} className="input py-2" dir="auto">
                <option value="">{t.statement.none}</option>
                {labels.map((l, i) => (
                  <option key={i} value={i}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
          ))}
          <div>
            <label htmlFor="st-order" className="mb-1 block text-xs text-muted">
              {t.statement.dateOrder}
            </label>
            <select id="st-order" value={order ?? autoOrder} onChange={(e) => setOrder(e.target.value as DateOrder)} className="input py-2">
              {(["DMY", "MDY", "YMD"] as const).map((o) => (
                <option key={o} value={o}>
                  {t.statement.dateOrders[o]}
                </option>
              ))}
            </select>
          </div>
          {singleAmount && (
            <div>
              <label htmlFor="st-sign" className="mb-1 block text-xs text-muted">
                {t.statement.amountSign}
              </label>
              <select id="st-sign" value={sign} onChange={(e) => setSign(e.target.value as AmountSign)} className="input py-2">
                <option value="negative-out">{t.statement.signs["negative-out"]}</option>
                <option value="positive-out">{t.statement.signs["positive-out"]}</option>
              </select>
            </div>
          )}
        </div>
      </div>

      <div className="card overflow-hidden">
        <p className="border-b border-border bg-subtle/60 px-4 py-2 text-xs font-medium text-muted">
          {rows.length ? fmt(t.statement.found, { count: rows.length, skipped }) : t.statement.noRows}
        </p>
        <ul className="divide-y divide-border">
          {rows.slice(0, 6).map((r) => (
            <li key={r.line} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <span className="w-24 shrink-0 text-xs text-muted">{formatDate(r.occurredAt, locale)}</span>
              <span className="min-w-0 flex-1 truncate" dir="auto">
                {r.description}
              </span>
              <span className={`shrink-0 font-semibold tabular ${r.type === "income" ? "text-primary" : ""}`}>
                {r.type === "income" ? "+" : "−"}
                {formatMoney(r.amount, locale)}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {error && <Alert>{error}</Alert>}
      <button type="button" className="btn-primary w-full py-3" disabled={!rows.length || busy} onClick={next}>
        {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
        {t.statement.continue}
      </button>
    </div>
  );
}

// --------------------------------------------------------------- preview ---

function PreviewStep({
  items,
  setItems,
  categories,
  account,
  closing,
  onBack,
  onDone,
}: {
  items: PreviewItem[];
  setItems: (fn: (rows: PreviewItem[] | null) => PreviewItem[] | null) => void;
  categories: CategoryOption[];
  account: AccountOption | null;
  closing: { amount: number; at: string } | null;
  onBack: () => void;
  onDone: (message: string) => void;
}) {
  const { t, locale } = useI18n();
  const [updateBalance, setUpdateBalance] = useState(Boolean(account && closing));
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const catById = new Map(categories.map((c) => [c.id, c]));

  const selected = items.filter((r) => r.include);
  const dup = items.filter((r) => r.duplicate).length;
  const maybe = items.filter((r) => !r.duplicate && r.possibleDuplicate).length;

  const update = (key: string, patch: Partial<PreviewItem>) =>
    setItems((rs) => rs?.map((r) => (r.key === key ? { ...r, ...patch } : r)) ?? null);
  const setAll = (include: boolean) => setItems((rs) => rs?.map((r) => ({ ...r, include: include && !r.duplicate })) ?? null);

  async function save() {
    setError(null);
    let saved = 0;
    let skipped = 0;
    setProgress({ done: 0, total: selected.length });
    try {
      for (let i = 0; i < selected.length; i += CHUNK) {
        const chunk = selected.slice(i, i + CHUNK);
        const last = i + CHUNK >= selected.length;
        const res = await saveStatement({
          accountId: account?.id ?? null,
          rows: chunk.map((r) => ({
            occurredAt: r.occurredAt,
            dateOnly: r.dateOnly,
            description: r.description || r.merchant || "—",
            merchant: r.merchant,
            amount: r.amount,
            type: r.type,
            kind: r.kind,
            categoryId: r.categoryId,
            occurrence: r.occurrence,
            rememberCategory: Boolean(r.merchant && r.categoryId && r.categoryId !== r.suggestedCategoryId),
          })),
          closingBalance: last && updateBalance && closing ? closing : null,
        });
        if (res.error) {
          setError(res.error);
          setProgress(null);
          return;
        }
        saved += res.saved ?? 0;
        skipped += res.skipped ?? 0;
        setProgress({ done: Math.min(i + CHUNK, selected.length), total: selected.length });
      }
      onDone(fmt(t.add.savedCount, { count: saved }) + (skipped ? ` ${fmt(t.add.skippedDup, { count: skipped })}` : ""));
    } catch {
      setError(t.common.somethingWrong);
      setProgress(null);
    }
  }

  return (
    <section className="space-y-4" aria-labelledby="st-preview">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="st-preview" className="text-lg font-semibold">
            {t.statement.previewTitle}
          </h2>
          <p className="text-sm text-muted">{fmt(t.statement.previewBody, { ok: items.length - dup - maybe, dup, maybe })}</p>
        </div>
        <div className="flex gap-1">
          <button type="button" className="btn-ghost px-3 py-1.5 text-xs" onClick={() => setAll(true)}>
            {t.statement.selectAll}
          </button>
          <button type="button" className="btn-ghost px-3 py-1.5 text-xs" onClick={() => setAll(false)}>
            {t.statement.selectNone}
          </button>
          <button type="button" className="btn-ghost" onClick={onBack}>
            {t.common.back}
          </button>
        </div>
      </div>

      <ul className="card divide-y divide-border overflow-hidden">
        {items.map((r) => {
          const cat = r.categoryId ? catById.get(r.categoryId) : undefined;
          return (
            <li key={r.key} className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:flex-nowrap ${r.include ? "" : "opacity-55"}`}>
              <input
                type="checkbox"
                checked={r.include}
                disabled={r.duplicate}
                onChange={(e) => update(r.key, { include: e.target.checked })}
                className="size-5 shrink-0 accent-[var(--primary)]"
                aria-label={t.add.include}
              />
              <CategoryIcon icon={cat?.icon} color={cat?.color} />
              <div className="min-w-0 flex-1 basis-40">
                <input
                  value={r.merchant ?? ""}
                  onChange={(e) => update(r.key, { merchant: e.target.value || null })}
                  maxLength={120}
                  className="w-full truncate rounded-md bg-transparent px-1 font-medium outline-none focus:bg-subtle"
                  aria-label={t.add.merchant}
                  dir="auto"
                />
                <p className="truncate px-1 text-xs text-muted" dir="auto" title={r.description}>
                  {formatDate(r.occurredAt, locale)} · {r.description}
                </p>
                {(r.duplicate || r.possibleDuplicate) && (
                  <span className="chip mt-1 bg-subtle text-muted">
                    <CopyCheck className="size-3" aria-hidden />
                    {r.duplicate ? t.statement.alreadyImported : t.statement.possibleDuplicate}
                  </span>
                )}
              </div>
              <select
                value={r.categoryId ?? ""}
                onChange={(e) => update(r.key, { categoryId: e.target.value || null })}
                className="input w-auto max-w-40 py-1.5 text-sm"
                aria-label={t.add.category}
              >
                <option value="">{t.common.uncategorized}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
              <span className={`w-28 shrink-0 text-end font-semibold tabular ${r.type === "income" ? "text-primary" : ""}`}>
                {r.type === "income" ? "+" : "−"}
                {formatMoney(r.amount, locale)}
              </span>
            </li>
          );
        })}
      </ul>

      {account && closing && (
        <label className="card flex items-start gap-3 p-4 text-sm">
          <input
            type="checkbox"
            checked={updateBalance}
            onChange={(e) => setUpdateBalance(e.target.checked)}
            className="mt-0.5 size-4 accent-[var(--primary)]"
          />
          <span>{fmt(t.statement.updateBalance, { account: account.name, amount: formatMoney(closing.amount, locale) })}</span>
        </label>
      )}

      {error && <Alert>{error}</Alert>}
      <div className="sticky bottom-20 z-10 md:bottom-4">
        <button type="button" className="btn-primary w-full py-3 shadow-lg" disabled={!selected.length || progress !== null} onClick={save}>
          {progress && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
          {progress ? fmt(t.statement.saving, { done: progress.done, total: progress.total }) : fmt(t.statement.save, { count: selected.length })}
        </button>
      </div>
    </section>
  );
}
