import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { TrendingUp, CalendarDays, BarChart2, ArrowUpRight } from "lucide-react";
import {
  ComposedChart, Bar, Line, Area, XAxis, YAxis,
  CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from "recharts";
import { api } from "../lib/api";

interface ForecastPoint {
  date: string;
  actual?: number;
  predicted?: number;
  lower?: number;
  upper?: number;
  type: "actual" | "forecast";
}

interface ForecastResponse {
  forecast_days: number;
  data: ForecastPoint[];
}

interface ChartPoint extends ForecastPoint {
  confidence_band?: number;
  date_short: string;
}

export default function ForecastingPage() {
  const { data: forecasting, isLoading } = useQuery<ForecastResponse>({
    queryKey: ["forecast", 14],
    queryFn: async () => (await api.get("/analytics/appointments/forecast?days=14")).data,
  });

  // Transform data for recharts confidence-interval rendering
  const chartData: ChartPoint[] = (forecasting?.data ?? []).map((d) => ({
    ...d,
    date_short: new Date(d.date).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
    confidence_band:
      d.upper != null && d.lower != null ? Math.max(0, d.upper - d.lower) : undefined,
  }));

  // Summary stats
  const forecastPoints = chartData.filter((d) => d.type === "forecast" && d.predicted != null);
  const next7 = forecastPoints.slice(0, 7);
  const avgForecast =
    next7.length > 0
      ? Math.round(next7.reduce((s, d) => s + (d.predicted ?? 0), 0) / next7.length)
      : null;
  const peakDay = forecastPoints.reduce<ChartPoint | null>(
    (best, d) => (best == null || (d.predicted ?? 0) > (best.predicted ?? 0) ? d : best),
    null
  );
  const trendDirection =
    forecastPoints.length >= 2
      ? (forecastPoints[forecastPoints.length - 1].predicted ?? 0) > (forecastPoints[0].predicted ?? 0)
        ? "Upward"
        : "Downward"
      : "—";

  const summaryCards = [
    {
      label: "Avg Forecast (next 7 days)",
      value: avgForecast != null ? `${avgForecast} appts` : "—",
      icon: CalendarDays,
      color: "from-blue-500 to-blue-600",
    },
    {
      label: "Peak Day",
      value: peakDay
        ? `${new Date(peakDay.date).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · ${Math.round(peakDay.predicted ?? 0)}`
        : "—",
      icon: BarChart2,
      color: "from-orange-500 to-orange-600",
    },
    {
      label: "Trend",
      value: trendDirection,
      icon: ArrowUpRight,
      color: trendDirection === "Upward" ? "from-emerald-500 to-emerald-600" : "from-rose-500 to-rose-600",
    },
  ];

  return (
    <div>
      {/* ── Page header ──────────────────────────────────────────────────── */}
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mb-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-brand to-brand-dark text-white shadow-soft">
            <TrendingUp className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-navy">Demand Forecasting</h1>
            <p className="text-sm text-slate-400">
              Appointment demand prediction — Holt&apos;s double exponential smoothing
            </p>
          </div>
        </div>
      </motion.div>

      {/* ── Summary cards ─────────────────────────────────────────────────── */}
      {isLoading ? (
        <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-100" />
          ))}
        </div>
      ) : (
        <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
          {summaryCards.map((card, i) => (
            <motion.div
              key={card.label}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.06 }}
              className="card flex items-center gap-4 p-5"
            >
              <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${card.color} text-white`}>
                <card.icon className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-slate-400">{card.label}</p>
                <p className="text-xl font-extrabold text-navy">{card.value}</p>
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {/* ── Chart card ────────────────────────────────────────────────────── */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.1 }}
        className="card p-6"
      >
        <div className="mb-5 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Appointment Volume
            </p>
            <p className="text-sm text-slate-400">Historical actuals + 14-day forecast</p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-sm bg-blue-500" /> Actual
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-6 border-t-2 border-dashed border-orange-400" /> Forecast
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-sm bg-orange-100" /> Confidence interval
            </span>
          </div>
        </div>

        {isLoading ? (
          <div className="h-80 animate-pulse rounded-xl bg-slate-100" />
        ) : (
          <ResponsiveContainer width="100%" height={380}>
            <ComposedChart data={chartData} margin={{ top: 10, right: 20, left: 0, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis
                dataKey="date_short"
                tick={{ fontSize: 11 }}
                interval={2}
                angle={-30}
                textAnchor="end"
                height={50}
              />
              <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
              <Tooltip
                contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }}
                labelStyle={{ fontWeight: 600 }}
                formatter={(value: number, name: string) => {
                  if (name === "confidence_band") return null;
                  return [Math.round(value), name];
                }}
              />
              <Legend wrapperStyle={{ fontSize: 12, paddingTop: 16 }} />

              {/* Confidence interval — stacked areas */}
              <Area
                type="monotone"
                dataKey="lower"
                fill="transparent"
                stroke="none"
                stackId="ci"
                legendType="none"
                name="lower_base"
              />
              <Area
                type="monotone"
                dataKey="confidence_band"
                fill="#f97316"
                fillOpacity={0.15}
                stroke="none"
                stackId="ci"
                legendType="none"
                name="Confidence Interval"
              />

              {/* Actual values — bars */}
              <Bar
                dataKey="actual"
                fill="#3b82f6"
                fillOpacity={0.85}
                radius={[3, 3, 0, 0]}
                name="Actual"
                maxBarSize={24}
              />

              {/* Predicted values — dashed line */}
              <Line
                type="monotone"
                dataKey="predicted"
                stroke="#f97316"
                strokeWidth={2.5}
                strokeDasharray="6 3"
                dot={{ r: 3, fill: "#f97316" }}
                activeDot={{ r: 5 }}
                name="Forecast"
                connectNulls
              />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </motion.div>

      <p className="mt-4 text-center text-xs text-slate-300">
        Forecast generated using Holt&apos;s double exponential smoothing · 95% confidence interval shown
      </p>
    </div>
  );
}
