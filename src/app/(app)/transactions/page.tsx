import Link from "next/link";
import { Download, MessageSquareText, Search, SlidersHorizontal } from "lucide-react";
import { EmptyState } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getAccounts, getCategories, getRecentTransactions, toAccountOptions, toCategoryOptions } from "@/lib/data";
import { formatNumber } from "@/lib/format";
import { fmt } from "@/lib/i18n/dictionaries";
import { getDict } from "@/lib/i18n/server";
import { BANKS, findBank } from "@/lib/sms/banks";
import { filterTransactions, paginate, PAGE_SIZE } from "@/lib/transaction-filter";
import type { TransactionRow } from "@/lib/types";
import { TXN_KINDS, transactionQuery } from "@/lib/validation";
import { TransactionList } from "./transaction-list";

export async function generateMetadata() {
  const { t } = await getDict();
  return { title: t.txn.title };
}

export type ListRow = TransactionRow;

export default async function TransactionsPage({ searchParams }: PageProps<"/transactions">) {
  const { t, locale } = await getDict();
  const { uid } = await requireUser();
  const raw = await searchParams;
  const flat = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const query = transactionQuery.parse(flat);

  const [cats, all, accs] = await Promise.all([getCategories(), getRecentTransactions(uid), getAccounts()]);
  const categories = toCategoryOptions(cats, t);
  const accounts = toAccountOptions(accs);
  // Bank names the user typed themselves, so they can be filtered too.
  const customBanks = [...new Set(all.map((r) => r.bank))].filter((b): b is string => Boolean(b) && !findBank(b)).sort();
  const filtered = filterTransactions(all, query);
  const { rows, total, pages } = paginate<ListRow>(filtered, query.page, PAGE_SIZE);

  const hasFilters = Boolean(
    query.q || query.category || query.type || query.kind || query.bank || query.account || query.from || query.to || query.min || query.max,
  );

  // Preserve the current filters in pagination / export links.
  const params = new URLSearchParams(
    Object.entries(flat).filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== "" && e[0] !== "page"),
  );
  const pageHref = (p: number) => `/transactions?${new URLSearchParams([...params, ["page", String(p)]])}`;

  if (!hasFilters && total === 0) {
    return (
      <div className="space-y-5">
        <h1 className="text-2xl font-bold">{t.txn.title}</h1>
        <EmptyState icon={<MessageSquareText className="size-7" />} title={t.dashboard.emptyTitle} body={t.txn.emptyFirst}>
          <Link href="/add" className="btn-primary">
            {t.dashboard.emptyCta}
          </Link>
          <Link href="/add?tab=manual" className="btn-ghost">
            {t.dashboard.emptyManual}
          </Link>
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t.txn.title}</h1>
          <p className="text-sm text-muted">{fmt(t.txn.results, { count: formatNumber(total, locale) })}</p>
        </div>
        <a href={`/api/export/csv?${params}`} className="btn-secondary" download>
          <Download className="size-4" aria-hidden />
          {t.txn.exportCsv}
        </a>
      </div>

      {/* Plain GET form: filters live in the URL, so they're shareable and work without JS. */}
      <form className="card space-y-3 p-3 sm:p-4" action="/transactions">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-muted" aria-hidden />
            <input
              name="q"
              type="search"
              defaultValue={query.q}
              placeholder={t.txn.searchPlaceholder}
              aria-label={t.common.search}
              maxLength={100}
              className="input ps-9"
            />
          </div>
          <select name="sort" defaultValue={query.sort} aria-label={t.txn.sort} className="input w-auto">
            <option value="newest">{t.txn.sortNewest}</option>
            <option value="oldest">{t.txn.sortOldest}</option>
            <option value="amount_desc">{t.txn.sortAmountDesc}</option>
            <option value="amount_asc">{t.txn.sortAmountAsc}</option>
            <option value="merchant">{t.txn.sortMerchant}</option>
          </select>
        </div>

        <details open={hasFilters} className="group">
          <summary className="flex cursor-pointer select-none items-center gap-2 text-sm font-medium text-muted">
            <SlidersHorizontal className="size-4" aria-hidden />
            {t.common.filter}
          </summary>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <select name="category" defaultValue={query.category ?? ""} aria-label={t.add.category} className="input">
              <option value="">{t.add.category}: {t.common.all}</option>
              <option value="none">{t.common.uncategorized}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <select name="type" defaultValue={query.type ?? ""} aria-label={t.add.type} className="input">
              <option value="">{t.add.type}: {t.common.all}</option>
              <option value="expense">{t.types.expense}</option>
              <option value="income">{t.types.income}</option>
            </select>
            <select name="kind" defaultValue={query.kind ?? ""} aria-label={t.add.kind} className="input">
              <option value="">{t.add.kind}: {t.common.all}</option>
              {TXN_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t.kinds[k]}
                </option>
              ))}
            </select>
            <select name="bank" defaultValue={query.bank ?? ""} aria-label={t.add.bank} className="input">
              <option value="">{t.add.bank}: {t.common.all}</option>
              {BANKS.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name[locale]}
                </option>
              ))}
              {customBanks.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
            {accounts.length > 0 && (
              <select name="account" defaultValue={query.account ?? ""} aria-label={t.accounts.account} className="input">
                <option value="">{t.accounts.account}: {t.common.all}</option>
                <option value="none">{t.accounts.noAccount}</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            )}
            <label className="text-xs text-muted">
              {t.common.from}
              <input name="from" type="date" defaultValue={query.from} className="input mt-1" dir="ltr" />
            </label>
            <label className="text-xs text-muted">
              {t.common.to}
              <input name="to" type="date" defaultValue={query.to} className="input mt-1" dir="ltr" />
            </label>
            <label className="text-xs text-muted">
              {t.txn.minAmount}
              <input name="min" type="number" min="0" step="0.01" defaultValue={query.min} className="input mt-1" dir="ltr" />
            </label>
            <label className="text-xs text-muted">
              {t.txn.maxAmount}
              <input name="max" type="number" min="0" step="0.01" defaultValue={query.max} className="input mt-1" dir="ltr" />
            </label>
          </div>
        </details>

        <div className="flex gap-2">
          <button type="submit" className="btn-primary">
            {t.common.apply}
          </button>
          {hasFilters && (
            <Link href="/transactions" className="btn-ghost">
              {t.common.clear}
            </Link>
          )}
        </div>
      </form>

      {rows.length === 0 ? (
        <p className="card p-8 text-center text-sm text-muted">{t.txn.empty}</p>
      ) : (
        <TransactionList rows={rows} categories={categories} accounts={accounts} />
      )}

      {pages > 1 && (
        <nav className="flex items-center justify-between gap-3" aria-label="Pagination">
          {query.page > 1 ? (
            <Link href={pageHref(query.page - 1)} className="btn-secondary">
              {t.common.previous}
            </Link>
          ) : (
            <span />
          )}
          <span className="text-sm text-muted">
            {fmt(t.common.page, { page: formatNumber(query.page, locale), pages: formatNumber(pages, locale) })}
          </span>
          {query.page < pages ? (
            <Link href={pageHref(query.page + 1)} className="btn-secondary">
              {t.common.next}
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}
