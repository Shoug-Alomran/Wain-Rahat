import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CategoryIcon } from "@/components/category-icon";
import { biggestExpenses, percentChange, spendingByCategory, summarize, topMerchants } from "@/lib/analytics";
import { categoryLabel, getCategories, getTransactionsInRange } from "@/lib/data";
import { addMonths, parseDateKey, previousRange, startOfMonth, toDateKey, type DateRange } from "@/lib/dates";
import { formatDate, formatDateTime, formatMoney, formatMonth, formatNumber, formatPercent } from "@/lib/format";
import { fmt } from "@/lib/i18n/dictionaries";
import { getDict } from "@/lib/i18n/server";
import { PrintButton } from "./print-button";

export async function generateMetadata() {
  const { t } = await getDict();
  return { title: t.report.title };
}

/**
 * Print-optimized monthly summary. "Download PDF" opens the browser's print
 * dialog (Save as PDF): unlike JS PDF libraries this renders Arabic text and
 * RTL layout correctly with the app's own font.
 */
export default async function MonthlyReportPage({ searchParams }: PageProps<"/reports/monthly">) {
  const { t, locale } = await getDict();
  const m = (await searchParams).month;
  const start = (typeof m === "string" && parseDateKey(`${m}-01`)) || startOfMonth(new Date());
  const range: DateRange = { from: start, to: addMonths(start, 1) };
  const prev = previousRange("month", range);

  const [rows, categories] = await Promise.all([
    getTransactionsInRange({ from: prev.from, to: range.to }),
    getCategories(),
  ]);
  const catById = new Map(categories.map((c) => [c.id, c]));
  const s = summarize(rows, range, range.to);
  const p = summarize(rows, prev, prev.to);
  const change = percentChange(s.spent, p.spent);
  const byCat = spendingByCategory(rows, range);
  const merchants = topMerchants(rows, range, 10);
  const biggest = biggestExpenses(rows, range, 10);
  const monthKey = (d: Date) => toDateKey(d).slice(0, 7);

  return (
    <div className="mx-auto max-w-3xl space-y-5 print:max-w-none">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <Link href="/dashboard" className="btn-ghost">
          <ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden />
          {t.nav.dashboard}
        </Link>
        <form className="flex items-center gap-2" action="/reports/monthly">
          <input type="month" name="month" defaultValue={monthKey(range.from)} className="input w-auto" dir="ltr" aria-label={t.report.month} />
          <button type="submit" className="btn-secondary">
            {t.common.apply}
          </button>
        </form>
        <div className="text-end">
          <PrintButton label={t.report.print} />
          <p className="mt-1 text-xs text-muted">{t.report.printHint}</p>
        </div>
      </div>

      <header className="border-b border-border pb-4">
        <p className="text-sm text-muted">{t.appName}</p>
        <h1 className="text-3xl font-bold">
          {t.report.title} — {formatMonth(range.from, locale)}
        </h1>
        <p className="mt-1 text-xs text-muted">{fmt(t.report.generated, { date: formatDateTime(new Date(), locale) })}</p>
      </header>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          [t.dashboard.totalSpent, formatMoney(s.spent, locale)],
          [t.dashboard.totalIncome, formatMoney(s.income, locale)],
          [t.dashboard.net, formatMoney(s.net, locale)],
          [t.dashboard.count, formatNumber(s.count, locale)],
        ].map(([label, value]) => (
          <div key={label} className="card p-3">
            <p className="text-xs text-muted">{label}</p>
            <p className="mt-1 font-bold tabular">{value}</p>
          </div>
        ))}
      </section>
      <p className="text-sm">
        {change === null
          ? fmt(t.dashboard.noPrevious, { period: t.dashboard.prevMonth })
          : fmt(change >= 0 ? t.dashboard.moreThan : t.dashboard.lessThan, {
              pct: formatPercent(Math.abs(change), locale),
              period: t.dashboard.prevMonth,
            })}{" "}
        · {t.dashboard.avgDaily}: <span className="tabular">{formatMoney(s.avgDaily, locale)}</span>
      </p>

      <section className="card p-4">
        <h2 className="mb-3 font-semibold">{t.report.categoryBreakdown}</h2>
        <table className="w-full text-sm">
          <thead className="text-xs text-muted">
            <tr className="border-b border-border">
              <th className="py-2 text-start font-medium">{t.add.category}</th>
              <th className="py-2 text-end font-medium">{t.report.share}</th>
              <th className="py-2 text-end font-medium">{t.dashboard.spent}</th>
            </tr>
          </thead>
          <tbody>
            {byCat.map((c) => {
              const cat = c.categoryId ? catById.get(c.categoryId) : undefined;
              return (
                <tr key={c.categoryId ?? "none"} className="border-b border-border last:border-0">
                  <td className="py-2">
                    <span className="flex items-center gap-2">
                      <CategoryIcon icon={cat?.icon} color={cat?.color} size="sm" />
                      {categoryLabel(cat, t)}
                    </span>
                  </td>
                  <td className="py-2 text-end tabular text-muted">{formatPercent(s.spent ? c.spent / s.spent : 0, locale)}</td>
                  <td className="py-2 text-end font-medium tabular">{formatMoney(c.spent, locale)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <div className="grid gap-5 sm:grid-cols-2 print:grid-cols-2">
        <section className="card p-4">
          <h2 className="mb-3 font-semibold">{t.dashboard.topMerchants}</h2>
          <ol className="space-y-1.5 text-sm">
            {merchants.map((mm) => (
              <li key={mm.merchant} className="flex justify-between gap-3">
                <span className="truncate" dir="auto">
                  {mm.merchant}
                </span>
                <span className="shrink-0 tabular">{formatMoney(mm.spent, locale)}</span>
              </li>
            ))}
          </ol>
        </section>
        <section className="card p-4">
          <h2 className="mb-3 font-semibold">{t.dashboard.biggest}</h2>
          <ol className="space-y-1.5 text-sm">
            {biggest.map((b) => (
              <li key={b.id} className="flex justify-between gap-3">
                <span className="truncate" dir="auto">
                  {formatDate(b.occurred_at, locale)} · {b.merchant ?? "—"}
                </span>
                <span className="shrink-0 tabular">{formatMoney(Number(b.amount), locale)}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
