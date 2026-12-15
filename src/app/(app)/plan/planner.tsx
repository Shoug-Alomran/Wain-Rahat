"use client";

import { useState, useTransition, type FormEvent } from "react";
import { HandCoins, Pencil, Plus, Trash2 } from "lucide-react";
import { deleteIncome, saveIncome, saveSavingsGoal } from "@/app/actions/plan";
import { Alert, EmptyState, Modal } from "@/components/ui";
import type { Granularity } from "@/lib/dates";
import { formatMoney, formatNumber } from "@/lib/format";
import { fmt } from "@/lib/i18n/dictionaries";
import { useI18n } from "@/lib/i18n/client";
import {
  convert, makePlan, MIN_HISTORY_DAYS, monthlyTotal, PLAN_FREQUENCIES, type Plan, type Recurring, type SpendingBasis,
} from "@/lib/plan";
import type { IncomeRow } from "@/lib/types";

export function Planner({ incomes, goal, basis }: { incomes: IncomeRow[]; goal: Recurring | null; basis: SpendingBasis }) {
  const { t, locale } = useI18n();
  const money = (n: number) => formatMoney(n, locale);
  const [editing, setEditing] = useState<IncomeRow | "new" | null>(null);
  // The goal is kept here so the numbers below update while typing.
  const [goalAmount, setGoalAmount] = useState(goal ? String(goal.amount) : "");
  const [goalFrequency, setGoalFrequency] = useState<Granularity>(goal?.frequency ?? "month");

  const income = monthlyTotal(incomes);
  const goalMonthly = monthlyTotal([{ amount: Math.max(0, Number(goalAmount) || 0), frequency: goalFrequency }]);
  const plan = makePlan(income, goalMonthly, basis);

  const modal = (
    <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? t.plan.addIncome : t.plan.editIncome}>
      <IncomeForm income={editing === "new" || !editing ? undefined : editing} onDone={() => setEditing(null)} />
    </Modal>
  );
  const addButton = (
    <button type="button" className="btn-primary" onClick={() => setEditing("new")}>
      <Plus className="size-4" aria-hidden />
      {t.plan.addIncome}
    </button>
  );

  if (!incomes.length) {
    return (
      <>
        <EmptyState icon={<HandCoins className="size-7" />} title={t.plan.emptyTitle} body={t.plan.emptyBody}>
          {addButton}
        </EmptyState>
        {modal}
      </>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <section className="card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold">{t.plan.incomeTitle}</h2>
              <p className="text-sm text-muted">{fmt(t.plan.incomeTotal, { amount: money(income) })}</p>
            </div>
            {addButton}
          </div>
          <ul className="mt-3 divide-y divide-border">
            {incomes.map((i) => (
              <li key={i.id} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    <bdi>{i.name}</bdi>
                  </p>
                  <p className="text-xs text-muted">{t.plan.every[i.frequency]}</p>
                </div>
                <span className="text-sm font-semibold tabular">{money(i.amount)}</span>
                <button
                  type="button"
                  className="btn-ghost -me-2 p-2"
                  onClick={() => setEditing(i)}
                  aria-label={`${t.plan.editIncome}: ${i.name}`}
                >
                  <Pencil className="size-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </section>

        <GoalForm
          amount={goalAmount}
          frequency={goalFrequency}
          onAmount={setGoalAmount}
          onFrequency={setGoalFrequency}
          saved={goal}
        />
      </div>

      {plan.spendable < 0 ? (
        <Alert kind="warning">{fmt(t.plan.goalTooHigh, { income: money(income), goal: money(goalMonthly) })}</Alert>
      ) : (
        <>
          <section className="card p-4 sm:p-5">
            <h2 className="text-sm text-muted">{plan.left < 0 ? t.plan.overThisMonth : t.plan.leftThisMonth}</h2>
            <p className={`mt-1 text-3xl font-bold tabular ${plan.left < 0 ? "text-danger" : "text-primary"}`}>
              {money(Math.abs(plan.left))}
            </p>
            {plan.left > 0 && (
              <p className="mt-1 text-sm">
                {fmt(t.plan.leftPerDay, { amount: money(plan.leftPerDay), days: formatNumber(basis.daysLeft, locale) })}
              </p>
            )}
            <div className="mt-4 h-2 rounded-full bg-subtle" aria-hidden>
              <div
                className={`h-full rounded-full ${plan.left < 0 ? "bg-danger" : "bg-primary"}`}
                style={{ width: `${plan.spendable > 0 ? Math.min(100, (basis.spentThisMonth / plan.spendable) * 100) : 100}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-muted tabular">
              {fmt(t.plan.spentOf, { spent: money(basis.spentThisMonth), limit: money(plan.spendable) })}
            </p>
          </section>

          <section className="card p-4 sm:p-5">
            <h2 className="font-semibold">{t.plan.canSpendTitle}</h2>
            <p className="text-xs text-muted">{goalMonthly > 0 ? t.plan.canSpendHelpGoal : t.plan.canSpendHelp}</p>
            <dl className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {PLAN_FREQUENCIES.map((f) => (
                <div key={f} className="rounded-xl bg-subtle p-3">
                  <dt className="text-xs text-muted">{t.plan.per[f]}</dt>
                  <dd className="mt-1 font-bold tabular">{money(convert(plan.spendable, "month", f))}</dd>
                </div>
              ))}
            </dl>
          </section>
        </>
      )}

      <Forecast plan={plan} goalMonthly={goalMonthly} basis={basis} />
      {modal}
    </div>
  );
}

function Forecast({ plan, goalMonthly, basis }: { plan: Plan; goalMonthly: number; basis: SpendingBasis }) {
  const { t, locale } = useI18n();
  const money = (n: number) => formatMoney(n, locale);
  const f = plan.forecast;
  const hasGoal = goalMonthly > 0;
  const short = f ? Math.round((goalMonthly - f.saved) * 100) / 100 : 0;
  const periods = [
    { months: 1, label: t.plan.month1 },
    { months: 3, label: t.plan.month3 },
    { months: 6, label: t.plan.month6 },
    { months: 12, label: t.plan.month12 },
  ];

  return (
    <section className="card space-y-4 p-4 sm:p-5">
      <div>
        <h2 className="font-semibold">{t.plan.forecastTitle}</h2>
        <p className="text-xs text-muted">
          {f
            ? fmt(t.plan.forecastBasis, { days: formatNumber(basis.historyDays, locale) })
            : fmt(t.plan.needHistory, { days: formatNumber(MIN_HISTORY_DAYS, locale) })}
        </p>
      </div>

      {f && (
        <>
          <Alert kind={f.saved < 0 || (hasGoal && short > 0) ? "warning" : "success"}>
            {fmt(f.saved < 0 ? t.plan.willOverspend : t.plan.willSave, { spend: money(f.spend), amount: money(Math.abs(f.saved)) })}{" "}
            {hasGoal && (short > 0 ? fmt(t.plan.goalShort, { amount: money(short) }) : t.plan.goalReached)}
          </Alert>
          {hasGoal && f.cut > 0 && plan.spendable >= 0 && (
            <p className="text-sm">{fmt(t.plan.cut, { usual: money(f.usualSpend), amount: money(f.cut) })}</p>
          )}
        </>
      )}

      {(f || hasGoal) && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="mb-2 text-start font-medium">{t.plan.projectionTitle}</caption>
            <thead className="text-xs text-muted">
              <tr>
                <th scope="col" className="py-2 text-start font-medium">
                  {t.plan.after}
                </th>
                {f && (
                  <th scope="col" className="py-2 ps-3 text-end font-medium">
                    {t.plan.atUsual}
                  </th>
                )}
                {hasGoal && (
                  <th scope="col" className="py-2 ps-3 text-end font-medium">
                    {t.plan.atGoal}
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {periods.map(({ months, label }) => (
                <tr key={months}>
                  <th scope="row" className="py-2 text-start font-normal">
                    {label}
                  </th>
                  {f && (
                    <td className={`py-2 ps-3 text-end tabular ${f.usualSaved < 0 ? "text-danger" : ""}`}>
                      <bdi>{money(f.usualSaved * months)}</bdi>
                    </td>
                  )}
                  {hasGoal && <td className="py-2 ps-3 text-end font-semibold tabular">{money(goalMonthly * months)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted">{t.plan.estimateNote}</p>
    </section>
  );
}

function FrequencySelect({ id, value, onChange }: { id: string; value: Granularity; onChange: (f: Granularity) => void }) {
  const { t } = useI18n();
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value as Granularity)} className="input">
      {PLAN_FREQUENCIES.map((f) => (
        <option key={f} value={f}>
          {t.plan.every[f]}
        </option>
      ))}
    </select>
  );
}

function GoalForm({
  amount,
  frequency,
  onAmount,
  onFrequency,
  saved,
}: {
  amount: string;
  frequency: Granularity;
  onAmount: (v: string) => void;
  onFrequency: (f: Granularity) => void;
  saved: Recurring | null;
}) {
  const { t } = useI18n();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const value = Number(amount) || 0;
  const unchanged = saved ? value === saved.amount && frequency === saved.frequency : value === 0;

  function submit(e: FormEvent) {
    e.preventDefault();
    start(async () => {
      const res = await saveSavingsGoal({ amount, frequency });
      setError(res.error ?? null);
    });
  }

  return (
    <form onSubmit={submit} className="card space-y-3 p-4 sm:p-5">
      <div>
        <h2 className="font-semibold">{t.plan.goalTitle}</h2>
        <p className="text-sm text-muted">{t.plan.goalHelp}</p>
      </div>
      {error && <Alert>{error}</Alert>}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="goal-amount" className="label">
            {t.plan.amount}
          </label>
          <input
            id="goal-amount"
            type="number"
            inputMode="decimal"
            min="0"
            max="999999999"
            step="0.01"
            value={amount}
            onChange={(e) => onAmount(e.target.value)}
            placeholder="0"
            className="input font-semibold tabular"
            dir="ltr"
          />
        </div>
        <div>
          <label htmlFor="goal-frequency" className="label">
            {t.plan.howOften}
          </label>
          <FrequencySelect id="goal-frequency" value={frequency} onChange={onFrequency} />
        </div>
      </div>
      <button type="submit" className="btn-primary w-full" disabled={pending || unchanged}>
        {pending ? t.common.saving : saved && unchanged ? t.common.saved : t.plan.saveGoal}
      </button>
    </form>
  );
}

function IncomeForm({ income, onDone }: { income?: IncomeRow; onDone: () => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(income?.name ?? "");
  const [amount, setAmount] = useState(income ? String(income.amount) : "");
  const [frequency, setFrequency] = useState<Granularity>(income?.frequency ?? "month");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const run = (action: () => ReturnType<typeof saveIncome>) =>
    start(async () => {
      const res = await action();
      if (res.error) setError(res.error);
      else onDone();
    });

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => saveIncome({ id: income?.id, name, amount, frequency }));
      }}
    >
      {error && <Alert>{error}</Alert>}
      <div>
        <label htmlFor="income-name" className="label">
          {t.plan.name}
        </label>
        <input
          id="income-name"
          required
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t.plan.namePlaceholder}
          className="input"
          dir="auto"
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="income-amount" className="label">
            {t.plan.amount}
          </label>
          <input
            id="income-amount"
            type="number"
            inputMode="decimal"
            min="0.01"
            max="999999999"
            step="0.01"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="input font-semibold tabular"
            dir="ltr"
          />
        </div>
        <div>
          <label htmlFor="income-frequency" className="label">
            {t.plan.howOften}
          </label>
          <FrequencySelect id="income-frequency" value={frequency} onChange={setFrequency} />
        </div>
      </div>
      <div className="flex gap-2">
        <button type="submit" className="btn-primary flex-1" disabled={pending}>
          {pending ? t.common.saving : t.common.save}
        </button>
        {income && (
          <button
            type="button"
            className="btn-ghost text-danger"
            disabled={pending}
            onClick={() => {
              if (window.confirm(fmt(t.plan.deleteConfirm, { name: income.name }))) run(() => deleteIncome(income.id));
            }}
          >
            <Trash2 className="size-4" aria-hidden />
            {t.common.delete}
          </button>
        )}
      </div>
    </form>
  );
}
