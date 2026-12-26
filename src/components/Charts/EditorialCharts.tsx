import React, { useState } from 'react';
import { formatCurrencyAmount } from '../../utils/currency';

export interface DailyExpenseDatum {
  date: string;
  label: string;
  amount: number;
}

interface DailyExpenseBarChartProps {
  data: DailyExpenseDatum[];
  baseCurrency: string;
  selectedDate: string | null;
  onSelectDate: (date: string) => void;
  isZh?: boolean;
}

/**
 * Crisp zero-dependency SVG bar chart for daily trip spending.
 * Immune to Recharts ResponsiveContainer zero-width bugs and cuts ~370 KB from precache.
 */
export const DailyExpenseBarChart: React.FC<DailyExpenseBarChartProps> = ({
  data,
  baseCurrency,
  selectedDate,
  onSelectDate,
  isZh = true,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (!data || data.length === 0) return null;

  const width = 560;
  const height = 220;
  const padLeft = 44;
  const padRight = 14;
  const padTop = 18;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxVal = Math.max(1, ...data.map((d) => d.amount || 0));
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => maxVal * f);
  const slotW = plotW / data.length;
  const barW = Math.max(10, Math.min(36, slotW * 0.58));

  const formatCompactTick = (val: number) => {
    if (val >= 1000000) return `${(val / 1000000).toFixed(1)}M`;
    if (val >= 1000) return `${Math.round(val / 1000)}k`;
    return String(Math.round(val));
  };

  const labelStep = data.length > 14 ? Math.ceil(data.length / 8) : data.length > 8 ? 2 : 1;
  const activeItem = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <div className="relative w-full select-none">
      {activeItem && (
        <div className="pointer-events-none absolute top-0 right-1 z-10 px-2.5 py-1 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-[11px] font-mono tabular-nums shadow-sm">
          <span className="text-zinc-400 dark:text-zinc-500 mr-1.5">{activeItem.label}</span>
          <span className="font-semibold">
            {formatCurrencyAmount(activeItem.amount, baseCurrency)}
          </span>
        </div>
      )}

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-52 sm:h-60 overflow-visible"
        role="img"
        aria-label={isZh ? '每日花費長條圖' : 'Daily spending bar chart'}
      >
        {/* Horizontal dashed gridlines & Y ticks */}
        {yTicks.map((tickVal, idx) => {
          const y = padTop + plotH - (tickVal / maxVal) * plotH;
          return (
            <g key={idx}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="currentColor"
                strokeDasharray={idx === 0 ? undefined : '3 3'}
                className={
                  idx === 0
                    ? 'text-zinc-200 dark:text-zinc-800'
                    : 'text-zinc-200/70 dark:text-zinc-800/70'
                }
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 3.5}
                textAnchor="end"
                className="fill-zinc-400 dark:fill-zinc-500 text-[10px] font-mono"
              >
                {formatCompactTick(tickVal)}
              </text>
            </g>
          );
        })}

        {/* Bars */}
        {data.map((d, idx) => {
          const cx = padLeft + slotW * idx + slotW / 2;
          const barH = d.amount > 0 ? Math.max(3, (d.amount / maxVal) * plotH) : 0;
          const x = cx - barW / 2;
          const y = padTop + plotH - barH;
          const isSelected = selectedDate === d.date;
          const isHovered = hoveredIdx === idx;
          const showLabel = idx % labelStep === 0 || idx === data.length - 1;

          return (
            <g
              key={d.date}
              className="cursor-pointer"
              onClick={() => onSelectDate(d.date)}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx((prev) => (prev === idx ? null : prev))}
            >
              {/* Invisible full-column hit target */}
              <rect
                x={padLeft + slotW * idx}
                y={padTop}
                width={slotW}
                height={plotH + padBottom}
                fill={isHovered ? 'rgba(113,113,122,0.08)' : 'transparent'}
                rx={6}
              />
              {barH > 0 && (
                <rect
                  x={x}
                  y={y}
                  width={barW}
                  height={barH}
                  rx={4}
                  className={
                    isSelected
                      ? 'fill-teal-600 dark:fill-teal-400 transition-opacity'
                      : 'fill-zinc-900 dark:fill-zinc-200 transition-opacity'
                  }
                  opacity={isHovered ? 0.85 : 1}
                >
                  <title>{`${d.label}: ${formatCurrencyAmount(d.amount, baseCurrency)}`}</title>
                </rect>
              )}
              {showLabel && (
                <text
                  x={cx}
                  y={height - 8}
                  textAnchor="middle"
                  className={`text-[10.5px] font-mono ${
                    isSelected
                      ? 'fill-teal-700 dark:fill-teal-400 font-semibold'
                      : 'fill-zinc-400 dark:fill-zinc-500'
                  }`}
                >
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export interface MonthlyTrendDatum {
  month: number;
  name: string;
  days: number;
  spotsCount: number;
  expense: number;
}

interface MonthlyTrendChartProps {
  data: MonthlyTrendDatum[];
  displayCurrency: string;
  selectedMonth: number | null;
  onSelectMonth: (month: number) => void;
  isZh?: boolean;
}

/**
 * Crisp zero-dependency SVG dual-metric chart: monthly travel days (bars) + spending trend (line).
 */
export const MonthlyTrendChart: React.FC<MonthlyTrendChartProps> = ({
  data,
  displayCurrency,
  selectedMonth,
  onSelectMonth,
  isZh = true,
}) => {
  const [hoveredMonth, setHoveredMonth] = useState<number | null>(null);

  if (!data || data.length === 0) return null;

  const width = 560;
  const height = 225;
  const padLeft = 32;
  const padRight = 14;
  const padTop = 20;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxDays = Math.max(1, ...data.map((m) => m.days));
  const maxExpense = Math.max(1, ...data.map((m) => m.expense));
  const hasAnyExpense = data.some((m) => m.expense > 0);
  const slotW = plotW / data.length;
  const barW = Math.max(12, Math.min(26, slotW * 0.56));

  const dayTickValues = Array.from(
    new Set([0, Math.ceil(maxDays / 2), maxDays])
  );

  const linePoints = data
    .map((m, idx) => {
      const cx = padLeft + slotW * idx + slotW / 2;
      const y = padTop + plotH - (m.expense / maxExpense) * plotH;
      return { x: cx, y, m };
    });

  const polylinePath = linePoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const activeDatum = hoveredMonth !== null ? data.find((d) => d.month === hoveredMonth) : null;

  return (
    <div className="relative w-full select-none">
      {activeDatum && (
        <div className="pointer-events-none absolute top-0 right-1 z-10 px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-[11px] font-mono tabular-nums shadow-sm flex items-center gap-2">
          <span className="font-semibold">{activeDatum.name}</span>
          <span>
            {activeDatum.days} {isZh ? '天' : 'd'}
          </span>
          {activeDatum.expense > 0 && (
            <span className="text-amber-300 dark:text-amber-700">
              {formatCurrencyAmount(activeDatum.expense, displayCurrency)}
            </span>
          )}
        </div>
      )}

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[225px] overflow-visible"
        role="img"
        aria-label={isZh ? '每月天數與花費圖表' : 'Monthly travel days and spending chart'}
      >
        {/* Gridlines */}
        {dayTickValues.map((tv) => {
          const y = padTop + plotH - (tv / maxDays) * plotH;
          return (
            <g key={tv}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="currentColor"
                strokeDasharray={tv === 0 ? undefined : '3 3'}
                className="text-slate-200 dark:text-slate-800"
                strokeWidth="1"
              />
              <text
                x={padLeft - 7}
                y={y + 3.5}
                textAnchor="end"
                className="fill-slate-400 text-[10.5px] font-mono"
              >
                {tv}
              </text>
            </g>
          );
        })}

        {/* Bars */}
        {data.map((entry, idx) => {
          const cx = padLeft + slotW * idx + slotW / 2;
          const barH = entry.days > 0 ? Math.max(4, (entry.days / maxDays) * plotH) : 3;
          const x = cx - barW / 2;
          const y = padTop + plotH - barH;
          const isSelected = selectedMonth === entry.month;
          const isClickable = entry.days > 0 || entry.spotsCount > 0;
          const fillColor = isSelected
            ? '#d97706'
            : entry.days > 0
              ? '#0d9488'
              : 'rgba(148,163,184,0.22)';

          return (
            <g
              key={entry.month}
              className={isClickable ? 'cursor-pointer' : ''}
              onClick={() => {
                if (isClickable) onSelectMonth(entry.month);
              }}
              onMouseEnter={() => setHoveredMonth(entry.month)}
              onMouseLeave={() => setHoveredMonth((prev) => (prev === entry.month ? null : prev))}
            >
              <rect
                x={padLeft + slotW * idx}
                y={padTop}
                width={slotW}
                height={plotH + padBottom}
                fill={hoveredMonth === entry.month ? 'rgba(13,148,136,0.07)' : 'transparent'}
                rx={6}
              />
              <rect x={x} y={y} width={barW} height={barH} rx={5} fill={fillColor}>
                <title>
                  {`${entry.name}: ${entry.days}${isZh ? '天' : 'd'} · ${formatCurrencyAmount(entry.expense, displayCurrency)}`}
                </title>
              </rect>
              <text
                x={cx}
                y={height - 8}
                textAnchor="middle"
                className={`text-[10.5px] font-mono ${
                  isSelected
                    ? 'fill-amber-600 dark:fill-amber-400 font-semibold'
                    : 'fill-slate-400'
                }`}
              >
                {isZh ? entry.name : String(entry.month)}
              </text>
            </g>
          );
        })}

        {/* Spending Trend Line */}
        {hasAnyExpense && (
          <g className="pointer-events-none">
            <polyline
              fill="none"
              stroke="#f59e0b"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={polylinePath}
            />
            {linePoints.map((pt) => (
              <circle
                key={pt.m.month}
                cx={pt.x}
                cy={pt.y}
                r={hoveredMonth === pt.m.month ? 4.5 : pt.m.expense > 0 ? 3 : 2}
                fill="#f59e0b"
                stroke="#ffffff"
                strokeWidth="1.2"
              />
            ))}
          </g>
        )}
      </svg>
    </div>
  );
};
