import { getIncomes, getProfile, getTransactionsInRange } from "@/lib/data";
import { addDays, resolveRange, startOfDay } from "@/lib/dates";
import { getDict } from "@/lib/i18n/server";
import { HISTORY_DAYS, spendingBasis } from "@/lib/plan";
import { Planner } from "./planner";

export async function generateMetadata() {
  const { t } = await getDict();
  return { title: t.plan.title };
}

export default async function PlanPage() {
  const { t } = await getDict();
  const now = new Date();
  const [incomes, profile, rows] = await Promise.all([
    getIncomes(),
    getProfile(),
    // 90 days back always includes the start of this month.
    getTransactionsInRange({ from: addDays(startOfDay(now), -HISTORY_DAYS), to: resolveRange("month", now).to }),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t.plan.title}</h1>
        <p className="mt-1 text-sm text-muted">{t.plan.subtitle}</p>
      </div>
      <Planner incomes={incomes} goal={profile.savings_goal} basis={spendingBasis(rows, now)} />
    </div>
  );
}
