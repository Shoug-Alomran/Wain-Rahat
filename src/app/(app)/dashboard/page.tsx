import Link from "next/link";
import {
  ArrowDown, ArrowUp, CalendarClock, FileDown, HandCoins, Landmark, MessageSquareText, Minus, TriangleAlert, Wallet,
} from "lucide-react";
import { CategoryIcon } from "@/components/category-icon";
import { EmptyState } from "@/components/ui";
import {
  biggestExpenses, budgetProgress, detectRecurring, percentChange, spendingByCategory, spendingByHour,
  spendingByWeekday, summarize, timeSeries, topMerchants,
} from "@/lib/analytics";
import { categoryLabel, getAccountsWithBalances, getBudgets, getCategories, getIncomes, getProfile, getTransactionsInRange, hasAnyTransaction } from "@/lib/data";
import {
  addDays, defaultGranularity, previousRange, resolveRange, toDateKey, type Granularity, type RangePreset,
} from "@/lib/dates";
import { formatDate, formatMoney, formatNumber, formatPercent, formatTime } from "@/lib/format";
import { fmt } from "@/lib/i18n/dictionaries";
import { getDict } from "@/lib/i18n/server";
import { makePlan, monthlyTotal, spendingBasis } from "@/lib/plan";
import { CategoryDonut, HourChart, SpendingOverTime, WeekdayChart, type DonutSlice } from "./charts";

export async function generateMetadata() {
  const { t } = await getDict();
  return { title: t.dashboard.title };
}

const PRESETS: RangePreset[] = ["today", "week", "month", "year", "custom"];
const GRANULARITIES: Granularity[] = ["day", "week", "month", "year"];
const MAX_SLICES = 7;

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const { t, locale } = await getDict();
  const sp = await searchParams;
  const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

  const preset = (PRESETS.includes(str(sp.range) as RangePreset) ? str(sp.range) : "month") as RangePreset;
  const now = new Date();
  const range = resolveRange(preset, now, { from: str(sp.from), to: str(sp.to) });
  const prev = previousRange(preset, range);
  const group = GRANULARITIES.includes(str(sp.group) as Granularity) ? (str(sp.group) as Granularity) : defaultGranularity(range);
  const month = resolveRange("month", now);

  // One query covers: selected range, previous range, this month (budgets)
  // and ~7 months of history (recurring detection).
  const historyFrom = addDays(now, -210);
  const from = new Date(Math.min(prev.from.getTime(), historyFrom.getTime(), month.from.getTime()));
  const to = new Date(Math.max(range.to.getTime(), month.to.getTime()));

  const [rows, categories, profile, budgets, accounts, incomes] = await Promise.all([
    getTransactionsInRange({ from, to }),
    getCategories(),
    getProfile(),
    getBudgets(),
    getAccountsWithBalances(),
    getIncomes(),
  ]);
  const activeAccounts = accounts.filter((a) => !a.archived);
  const totalBalance = activeAccounts.reduce((s, a) => s + a.balance, 0);

  const plan = incomes.length
    ? makePlan(monthlyTotal(incomes), monthlyTotal(profile.savings_goal ? [profile.savings_goal] : []), spendingBasis(rows, now))
    : null;
  const planCard = (
    <Link href="/plan" className="card flex items-center gap-3 p-4 hover:bg-subtle/60">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
        <HandCoins className="size-5" aria-hidden />
      </span>
      {plan ? (
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted">{plan.left < 0 ? t.plan.overThisMonth : t.plan.leftThisMonth}</p>
          <p className={`text-xl font-bold tabular ${plan.left < 0 ? "text-danger" : ""}`}>{formatMoney(Math.abs(plan.left), locale)}</p>
        </div>
      ) : (
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{t.plan.emptyTitle}</p>
          <p className="text-xs text-muted">{t.plan.emptyBody}</p>
        </div>
      )}
    </Link>
  );

  // First-run: nothing at all yet → onboarding instead of empty charts.
  if (rows.length === 0) {
    const any = await hasAnyTransaction();
    if (!any) {
      return (
        <div className="space-y-5">
          <h1 className="text-2xl font-bold">{t.dashboard.title}</h1>
          <EmptyState icon={<MessageSquareText className="size-7" />} title={t.dashboard.emptyTitle} body={t.dashboard.emptyBody}>
            <Link href="/add" className="btn-primary">
              {t.dashboard.emptyCta}
            </Link>
            <Link href="/add?tab=manual" className="btn-ghost">
              {t.dashboard.emptyManual}
            </Link>
          </EmptyState>
          {planCard}
        </div>
      );
    }
  }

  const catById = new Map(categories.map((c) => [c.id, c]));
  const summary = summarize(rows, range, now);
  const prevSummary = summarize(rows, prev, now);
  const change = percentChange(summary.spent, prevSummary.spent);
  const series = timeSeries(rows, range, group);
  const byCategory = spendingByCategory(rows, range);
  const merchants = topMerchants(rows, range);
  const weekday = spendingByWeekday(rows, range);
  // Statement rows without a time of day would all land at 12:00.
  const hours = spendingByHour(rows.filter((r) => !r.date_only), range);
  const biggest = biggestExpenses(rows, range);
  const recurring = detectRecurring(rows.filter((r) => new Date(r.occurred_at) >= historyFrom)).slice(0, 6);
  const budgetsNow = budgetProgress(rows, budgets, month, profile.budget_alert_pct);
  const alerts = budgetsNow.filter((b) => b.status !== "ok");

  // Donut: top categories, the rest folded into "Other".
  const slices: DonutSlice[] = byCategory.slice(0, MAX_SLICES).map((c) => {
    const cat = c.categoryId ? catById.get(c.categoryId) : undefined;
    return { id: c.categoryId ?? "none", label: categoryLabel(cat, t), color: cat?.color ?? "#94a3b8", value: c.spent };
  });
  const rest = byCategory.slice(MAX_SLICES).reduce((s, c) => s + c.spent, 0);
  if (rest > 0) slices.push({ id: "rest", label: t.categoryNames.other, color: "#94a3b8", value: Math.round(rest * 100) / 100 });

  const periodName = {
    today: t.dashboard.prevToday,
    week: t.dashboard.prevWeek,
    month: t.dashboard.prevMonth,
    year: t.dashboard.prevYear,
    custom: t.dashboard.prevCustom,
  }[preset];

  const href = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { range: preset, from: str(sp.from), to: str(sp.to), group: str(sp.group), ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    return `/dashboard?${p}`;
  };
  const presetLabel = { today: t.dashboard.today, week: t.dashboard.week, month: t.dashboard.month, year: t.dashboard.year, custom: t.dashboard.custom };
  const groupLabel = { day: t.dashboard.byDay, week: t.dashboard.byWeek, month: t.dashboard.byMonth, year: t.dashboard.byYear };
  const maxMerchant = merchants[0]?.spent ?? 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t.dashboard.title}</h1>
        <Link href={`/reports/monthly?month=${toDateKey(range.from).slice(0, 7)}`} className="btn-secondary no-print">
          <FileDown className="size-4" aria-hidden />
          {t.dashboard.monthlyReport}
        </Link>
      </div>

      {activeAccounts.length > 0 && (
        <Link href="/accounts" className="card flex items-center gap-3 p-4 hover:bg-subtle/60">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
            <Landmark className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted">
              {t.accounts.total} · {fmt(t.accounts.acrossCount, { count: formatNumber(activeAccounts.length, locale) })}
            </p>
            <p className={`text-xl font-bold tabular ${totalBalance < 0 ? "text-danger" : ""}`}>{formatMoney(totalBalance, locale)}</p>
          </div>
          <div className="hidden gap-1.5 sm:flex">
            {activeAccounts.slice(0, 4).map((a) => (
              <span key={a.id} className="chip bg-subtle text-xs" dir="auto">
                <span className="size-2 rounded-full" style={{ backgroundColor: a.color }} aria-hidden />
                {a.name}: <span className="tabular">{formatMoney(a.balance, locale)}</span>
              </span>
            ))}
          </div>
        </Link>
      )}

      {planCard}

      {/* Filters: one row of time presets, then the bucket toggle. */}
      <div className="space-y-2">
        <nav className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1" aria-label={t.common.filter}>
          {PRESETS.map((p) => (
            <Link
              key={p}
              href={href({ range: p, group: undefined, ...(p !== "custom" ? { from: undefined, to: undefined } : {}) })}
              aria-current={preset === p ? "page" : undefined}
              className={`shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-medium ${
                preset === p ? "border-primary bg-primary text-primary-fg" : "border-border bg-card text-fg hover:bg-subtle"
              }`}
            >
              {presetLabel[p]}
            </Link>
          ))}
        </nav>
        {preset === "custom" && (
          <form action="/dashboard" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="range" value="custom" />
            <label className="text-xs text-muted">
              {t.common.from}
              <input type="date" name="from" defaultValue={toDateKey(range.from)} className="input mt-1 w-auto" dir="ltr" />
            </label>
            <label className="text-xs text-muted">
              {t.common.to}
              <input type="date" name="to" defaultValue={toDateKey(addDays(range.to, -1))} className="input mt-1 w-auto" dir="ltr" />
            </label>
            <button type="submit" className="btn-primary">
              {t.common.apply}
            </button>
          </form>
        )}
        <p className="text-xs text-muted">
          {formatDate(range.from, locale)} – {formatDate(addDays(range.to, -1), locale)}
        </p>
      </div>

      {alerts.length > 0 && (
        <ul className="space-y-2">
          {alerts.map((b) => {
            const label = categoryLabel(catById.get(b.categoryId), t);
            return (
              <li key={b.categoryId} role="status" className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm ${b.status === "over" ? "bg-danger-soft text-danger" : "bg-warning-soft text-warning"}`}>
                <TriangleAlert className="size-4 shrink-0" aria-hidden />
                {b.status === "over"
                  ? fmt(t.dashboard.budgetOver, { category: label, amount: formatMoney(b.spent - b.limit, locale) })
                  : fmt(t.dashboard.budgetWarning, { category: label, pct: formatPercent(b.ratio, locale) })}
              </li>
            );
          })}
        </ul>
      )}

      {/* Summary tiles */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-5" aria-label={t.dashboard.title}>
        <div className="card col-span-2 p-4 lg:col-span-1">
          <p className="text-xs text-muted">{t.dashboard.totalSpent}</p>
          <p className="mt-1 text-2xl font-bold tabular">{formatMoney(summary.spent, locale)}</p>
          <ChangeLine change={change} period={periodName} />
        </div>
        <Stat label={t.dashboard.totalIncome} value={formatMoney(summary.income, locale)} />
        <Stat label={t.dashboard.net} value={formatMoney(summary.net, locale)} tone={summary.net < 0 ? "danger" : "primary"} />
        <Stat label={t.dashboard.count} value={formatNumber(summary.count, locale)} />
        <Stat label={t.dashboard.avgDaily} value={formatMoney(summary.avgDaily, locale)} />
      </section>

      {summary.count === 0 ? (
        <p className="card p-8 text-center text-sm text-muted">{t.dashboard.noDataRange}</p>
      ) : (
        <>
          <section className="card p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">{t.dashboard.overTime}</h2>
              <div className="flex gap-1 rounded-lg bg-subtle p-0.5" role="group">
                {GRANULARITIES.map((g) => (
                  <Link
                    key={g}
                    href={href({ group: g })}
                    aria-current={group === g ? "true" : undefined}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${group === g ? "bg-card text-fg shadow-sm" : "text-muted"}`}
                  >
                    {groupLabel[g]}
                  </Link>
                ))}
              </div>
            </div>
            <SpendingOverTime series={series} granularity={group} />
          </section>

          <div className="grid gap-5 lg:grid-cols-2">
            <section className="card p-4">
              <h2 className="mb-3 font-semibold">{t.dashboard.byCategory}</h2>
              <CategoryDonut slices={slices} total={summary.spent} />
            </section>

            <section className="card p-4">
              <h2 className="mb-3 font-semibold">{t.dashboard.topMerchants}</h2>
              <ol className="space-y-3">
                {merchants.map((m, i) => (
                  <li key={m.merchant}>
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate" dir="auto">
                        <span className="me-2 text-muted tabular">{formatNumber(i + 1, locale)}</span>
                        {m.merchant}
                      </span>
                      <span className="shrink-0 font-medium tabular">
                        {formatMoney(m.spent, locale)}
                        <span className="ms-1.5 text-xs text-muted">{fmt(t.dashboard.times, { count: formatNumber(m.count, locale) })}</span>
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 rounded-full bg-subtle">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${maxMerchant ? (m.spent / maxMerchant) * 100 : 0}%` }} />
                    </div>
                  </li>
                ))}
              </ol>
            </section>

            <section className="card p-4">
              <h2 className="mb-3 font-semibold">{t.dashboard.dayOfWeek}</h2>
              <WeekdayChart values={weekday} />
            </section>

            <section className="card p-4">
              <h2 className="mb-3 font-semibold">{t.dashboard.timeOfDay}</h2>
              <HourChart values={hours} />
            </section>

            <section className="card p-4">
              <h2 className="mb-3 font-semibold">{t.dashboard.biggest}</h2>
              <ul className="divide-y divide-border">
                {biggest.map((b) => {
                  const cat = b.category_id ? catById.get(b.category_id) : undefined;
                  return (
                    <li key={b.id} className="flex items-center gap-3 py-2.5">
                      <CategoryIcon icon={cat?.icon} color={cat?.color} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium" dir="auto">
                          {b.merchant ?? t.kinds[b.kind as keyof typeof t.kinds]}
                        </p>
                        <p className="text-xs text-muted">
                          {formatDate(b.occurred_at, locale)} · {formatTime(b.occurred_at, locale)}
                        </p>
                      </div>
                      <span className="text-sm font-semibold tabular">{formatMoney(Number(b.amount), locale)}</span>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className="card p-4">
              <h2 className="mb-3 font-semibold">{t.dashboard.recurring}</h2>
              {recurring.length === 0 ? (
                <p className="text-sm text-muted">{t.dashboard.recurringEmpty}</p>
              ) : (
                <ul className="divide-y divide-border">
                  {recurring.map((r) => {
                    const cat = r.categoryId ? catById.get(r.categoryId) : undefined;
                    return (
                      <li key={r.merchant} className="flex items-center gap-3 py-2.5">
                        <CategoryIcon icon={cat?.icon} color={cat?.color} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium" dir="auto">
                            {r.merchant}
                          </p>
                          <p className="flex items-center gap-1 text-xs text-muted">
                            <CalendarClock className="size-3" aria-hidden />
                            {t.dashboard[r.frequency]} · {fmt(t.dashboard.nextOn, { date: formatDate(r.nextDate, locale) })}
                          </p>
                        </div>
                        <div className="text-end">
                          <p className="text-sm font-semibold tabular">{formatMoney(r.averageAmount, locale)}</p>
                          {r.frequency !== "monthly" && (
                            <p className="text-xs text-muted tabular">{fmt(t.dashboard.perMonth, { amount: formatMoney(r.monthlyCost, locale) })}</p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        </>
      )}

      <section className="card p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="font-semibold">{t.dashboard.budgets}</h2>
          <Link href="/categories" className="text-sm text-primary hover:underline">
            {t.dashboard.setBudgets}
          </Link>
        </div>
        {budgetsNow.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-muted">
            <Wallet className="size-4" aria-hidden />
            {t.dashboard.budgetsEmpty}
          </p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {budgetsNow.map((b) => {
              const cat = catById.get(b.categoryId);
              const bar = b.status === "over" ? "bg-danger" : b.status === "warning" ? "bg-warning" : "bg-primary";
              return (
                <li key={b.categoryId}>
                  <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                    <span className="flex items-center gap-2">
                      <CategoryIcon icon={cat?.icon} color={cat?.color} size="sm" />
                      {categoryLabel(cat, t)}
                    </span>
                    <span className="text-xs text-muted tabular">
                      {fmt(t.categories.spentOf, { spent: formatMoney(b.spent, locale), limit: formatMoney(b.limit, locale) })}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-subtle" role="progressbar" aria-valuenow={Math.round(b.ratio * 100)} aria-valuemin={0} aria-valuemax={100}>
                    <div className={`h-full rounded-full ${bar}`} style={{ width: `${Math.min(100, b.ratio * 100)}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "danger" | "primary" }) {
  return (
    <div className="card p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className={`mt-1 text-lg font-bold tabular ${tone === "danger" ? "text-danger" : tone === "primary" ? "text-primary" : ""}`}>{value}</p>
    </div>
  );
}

/** "You spent 18% more than last month" with an up/down indicator. More spending = bad (red). */
async function ChangeLine({ change, period }: { change: number | null; period: string }) {
  const { t, locale } = await getDict();
  if (change === null) return <p className="mt-2 text-xs text-muted">{fmt(t.dashboard.noPrevious, { period })}</p>;
  const pct = formatPercent(Math.abs(change), locale);
  if (Math.abs(change) < 0.005) {
    return (
      <p className="mt-2 flex items-center gap-1 text-xs text-muted">
        <Minus className="size-3.5" aria-hidden />
        {fmt(t.dashboard.same, { period })}
      </p>
    );
  }
  const up = change > 0;
  return (
    <p className={`mt-2 flex items-center gap-1 text-xs font-medium ${up ? "text-danger" : "text-success"}`}>
      {up ? <ArrowUp className="size-3.5" aria-hidden /> : <ArrowDown className="size-3.5" aria-hidden />}
      {fmt(up ? t.dashboard.moreThan : t.dashboard.lessThan, { pct, period })}
    </p>
  );
}
