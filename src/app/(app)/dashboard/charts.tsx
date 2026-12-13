"use client";

import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Granularity } from "@/lib/dates";
import { formatBucket, formatCompact, formatHour, formatMoney, formatPercent, weekdayNames } from "@/lib/format";
import { useI18n } from "@/lib/i18n/client";

/*
 * Chart conventions (single series → no legend, one themed hue, recessive
 * grid, rounded data-ends, hover tooltip). RTL: the category axis is reversed
 * and the value axis sits on the right so time reads right-to-left.
 */

const AXIS = { fontSize: 11, fill: "var(--muted)" };

function MoneyTooltip({ active, payload, label }: { active?: boolean; payload?: Array<{ value: number }>; label?: string }) {
  const { locale } = useI18n();
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-lg">
      <p className="mb-0.5 text-muted">{label}</p>
      <p className="font-semibold tabular text-fg">{formatMoney(payload[0].value, locale)}</p>
    </div>
  );
}

function SimpleBars({ data, height = 220 }: { data: Array<{ label: string; value: number }>; height?: number }) {
  const { locale } = useI18n();
  const rtl = locale === "ar";
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }} barCategoryGap="20%">
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="0" />
        <XAxis dataKey="label" reversed={rtl} tick={AXIS} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={8} />
        <YAxis
          orientation={rtl ? "right" : "left"}
          tick={AXIS}
          tickLine={false}
          axisLine={false}
          width={44}
          tickFormatter={(v: number) => formatCompact(v, locale)}
        />
        <Tooltip content={<MoneyTooltip />} cursor={{ fill: "var(--subtle)" }} />
        <Bar dataKey="value" fill="var(--primary)" radius={[4, 4, 0, 0]} maxBarSize={36} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function SpendingOverTime({ series, granularity }: { series: Array<{ bucket: string; spent: number }>; granularity: Granularity }) {
  const { locale } = useI18n();
  return <SimpleBars data={series.map((p) => ({ label: formatBucket(p.bucket, granularity, locale), value: p.spent }))} height={240} />;
}

export function WeekdayChart({ values }: { values: number[] }) {
  const { locale } = useI18n();
  const names = weekdayNames(locale);
  return <SimpleBars data={values.map((v, i) => ({ label: names[i], value: v }))} height={180} />;
}

export function HourChart({ values }: { values: number[] }) {
  const { locale } = useI18n();
  return <SimpleBars data={values.map((v, h) => ({ label: formatHour(h, locale), value: v }))} height={180} />;
}

export interface DonutSlice {
  id: string;
  label: string;
  color: string;
  value: number;
}

/** Part-to-whole by category; the labeled list next to it carries identity and values. */
export function CategoryDonut({ slices, total }: { slices: DonutSlice[]; total: number }) {
  const { locale } = useI18n();
  return (
    <div className="grid items-center gap-4 sm:grid-cols-[180px_1fr]">
      <div className="relative mx-auto size-44">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={slices}
              dataKey="value"
              nameKey="label"
              innerRadius="68%"
              outerRadius="100%"
              paddingAngle={slices.length > 1 ? 1.5 : 0}
              stroke="var(--card)"
              strokeWidth={2}
              isAnimationActive={false}
            >
              {slices.map((s) => (
                <Cell key={s.id} fill={s.color} />
              ))}
            </Pie>
            <Tooltip
              content={({ active, payload }) =>
                active && payload?.length ? (
                  <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-lg">
                    <p className="text-muted">{String(payload[0].name)}</p>
                    <p className="font-semibold tabular text-fg">{formatMoney(Number(payload[0].value), locale)}</p>
                  </div>
                ) : null
              }
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <span className="text-sm font-semibold tabular">{formatCompact(total, locale)}</span>
        </div>
      </div>
      <ul className="space-y-2">
        {slices.map((s) => (
          <li key={s.id} className="flex items-center gap-2 text-sm">
            <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{s.label}</span>
            <span className="text-xs text-muted tabular">{formatPercent(total ? s.value / total : 0, locale)}</span>
            <span className="w-28 text-end font-medium tabular">{formatMoney(s.value, locale)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
