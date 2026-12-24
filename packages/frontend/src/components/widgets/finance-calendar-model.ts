import { FINANCIAL_COLORS } from '@bt/shared/financial-colors';
import { FILTER_OPERATION, TRANSACTION_TYPES, type GetPivotReportResponse } from '@bt/shared/types';

export interface CalendarEntry {
  id: string;
  pairedTransactionId?: string;
  date: string;
  group: string;
  label: string;
  amount: number;
  currency: string;
  color: string;
  note?: string;
  activityOnly?: boolean;
}
export interface FundingCalendarResponse {
  entries: (Omit<CalendarEntry, 'color' | 'group'> & { group: 'Income' | 'Investments' | 'Savings' })[];
}

export type SpendingCalendarResponse = GetPivotReportResponse & { transactionIdsByDay: Record<string, string[]> };

export const calendarRoles = [
  { group: 'Income', color: FINANCIAL_COLORS.income },
  { group: 'Investments', color: FINANCIAL_COLORS.investments },
  { group: 'Savings', color: FINANCIAL_COLORS.savings },
];

export function monthBounds(month: string) {
  const year = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const count = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return { from: month + '-01', to: month + '-' + String(count).padStart(2, '0') };
}

export function monthCells(month: string) {
  const { from, to } = monthBounds(month);
  const first = new Date(from + 'T12:00:00Z').getUTCDay();
  const cells = [
    ...Array.from({ length: first }, () => null),
    ...Array.from({ length: Number(to.slice(-2)) }, (_, i) => ({
      day: i + 1,
      date: month + '-' + String(i + 1).padStart(2, '0'),
    })),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export function fundingEntries(funding?: FundingCalendarResponse): CalendarEntry[] {
  return (funding?.entries ?? []).map((row) => ({
    ...row,
    color: calendarRoles.find((role) => role.group === row.group)!.color,
  }));
}

export function fundingTransactionIds(rows: CalendarEntry[]) {
  return rows.flatMap((row) => (row.pairedTransactionId ? [row.id, row.pairedTransactionId] : [row.id]));
}

export function spendingEntries(report?: GetPivotReportResponse): CalendarEntry[] {
  if (!report?.currencyCode) return [];
  return report.rows
    .filter((row) => row.kind !== 'child')
    .flatMap((row) =>
      report.columns.flatMap((column) => {
        const amount = row.values[column.key] ?? 0;
        return amount === 0
          ? []
          : [
              {
                id: column.key + ':' + row.id,
                date: column.periodStart,
                group: row.label,
                label: row.label,
                amount,
                currency: report.currencyCode,
                color:
                  row.color && /^#[0-9a-f]{6}$/i.test(row.color) && row.color !== '#000000' ? row.color : '#94A3B8',
              },
            ];
      }),
    );
}

/** Signed totals for labels; color widths represent absolute activity, not net wealth. */
export function summarizeDay(entries: CalendarEntry[]) {
  const groups = new Map<
    string,
    { group: string; currency: string; color: string; amount: number; activity: number }
  >();
  for (const entry of entries) {
    const key = JSON.stringify([entry.group, entry.currency, entry.color]);
    const group = groups.get(key) ?? {
      group: entry.group,
      currency: entry.currency,
      color: entry.color,
      amount: 0,
      activity: 0,
    };
    group.amount += entry.amount;
    group.activity += Math.abs(entry.amount);
    groups.set(key, group);
  }
  const values = [...groups.values()].sort((a, b) => b.activity - a.activity || a.group.localeCompare(b.group));
  const currencies = new Set(values.map((row) => row.currency));
  const totalActivity = values.reduce((sum, row) => sum + row.activity, 0);
  // Different currencies cannot be compared numerically without exchange-rate evidence.
  return values.map((row) => ({
    ...row,
    width: currencies.size > 1 ? 100 / values.length : totalActivity ? (row.activity / totalActivity) * 100 : 0,
  }));
}

/** Never sum amounts in different currencies. Percentages use each currency's absolute activity. */
export function summarizeDayTotals(groups: ReturnType<typeof summarizeDay>) {
  const totals = new Map<string, { currency: string; amount: number; activity: number }>();
  for (const group of groups) {
    const total = totals.get(group.currency) ?? { currency: group.currency, amount: 0, activity: 0 };
    total.amount += group.amount;
    total.activity += group.activity;
    totals.set(group.currency, total);
  }
  return [...totals.values()];
}

/** Totals for the visible period, preserving currencies and collapsing spending categories. */
export function summarizeCalendarPeriod(entries: CalendarEntry[], spending: boolean) {
  if (spending) {
    const byCurrency = new Map<string, number>();
    for (const entry of entries) byCurrency.set(entry.currency, (byCurrency.get(entry.currency) ?? 0) + entry.amount);
    return [...byCurrency].map(([currency, amount]) => ({ group: 'Spending', currency, amount, color: '' }));
  }

  const contributions = entries.filter((entry) => !entry.activityOnly);
  const currencies = [...new Set(contributions.map((entry) => entry.currency))];
  return calendarRoles.flatMap((role) =>
    currencies.map((currency) => ({
      group: role.group,
      currency,
      color: role.color,
      amount: contributions
        .filter((entry) => entry.group === role.group && entry.currency === currency)
        .reduce((sum, entry) => sum + entry.amount, 0),
    })),
  );
}

/** Native Records page consumes these filters and replaces any previously saved view filters. */
export function calendarTransactionFilters(date: string, spending: boolean, ids: string[] = []) {
  return {
    start: date,
    end: date,
    plannedFilter: FILTER_OPERATION.exclude,
    transferFilter: FILTER_OPERATION.all,
    calendarIds: [...new Set(ids)].join(',') || 'none',
    ...(spending ? { transactionType: TRANSACTION_TYPES.expense } : {}),
  };
}

/** Split the shared dashboard range into month-sized requests (API maximum 31 days). */
export function calendarMonths(range: { from: string; through: string }, today: string) {
  const { from, through } = range;
  if (from > through) return [];
  const months: { month: string; from: string; to: string; active: boolean }[] = [];
  let month = from.slice(0, 7);
  const last = through.slice(0, 7);
  while (month <= last) {
    const bounds = monthBounds(month);
    const start = from > bounds.from ? from : bounds.from;
    const end = through < bounds.to ? through : bounds.to;
    const to = end < today ? end : today;
    months.push({ month, from: start, to, active: start <= to });
    const next = new Date(bounds.from + 'T12:00:00Z');
    next.setUTCMonth(next.getUTCMonth() + 1);
    month = next.toISOString().slice(0, 7);
  }
  return months;
}
