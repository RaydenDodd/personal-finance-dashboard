import type { InvestmentBenchmark } from '@bt/shared/types/investment-analytics';
import type { InvestmentAccountHistoryResponse } from '@bt/shared/types/investment-history';
import { latestUsEquitySessionDate } from '@bt/shared/types/investment-market';

import { chartNumber, type InvestmentChartPoint } from './chart-model';

/**
 * The server's Modified Dietz return already includes the first day's change.
 * Keep it intact and rebase the index to that opening close. Only index levels and
 * linked price returns can be rebased by dividing growth factors.
 */
export function benchmarkComparison(
  portfolio: { date: string; returnPercent: string }[],
  benchmarks: InvestmentBenchmark[],
  range: { from: string; through: string },
  openingDate?: string,
): { points: InvestmentChartPoint[]; from?: string; through?: string; reason?: string } {
  const series = benchmarks.filter((b) => b.points.length);
  if (!series.length) return { points: [], reason: 'Select a benchmark with recorded prices.' };
  const prices = series.map(({ id, points }) => ({
    id,
    returns: new Map(points.map((p) => [p.date, chartNumber(p.returnPercent)])),
  }));
  const common = (date: string) => prices.every((p) => p.returns.get(date) != null);
  const matched = portfolio.filter(
    (p) => p.date >= range.from && p.date <= range.through && chartNumber(p.returnPercent) != null && common(p.date),
  );
  const first = matched[0];
  if (!first) return { points: [], reason: 'No shared portfolio and benchmark observations in this period.' };
  const from = openingDate ? latestUsEquitySessionDate(openingDate) : first.date;
  if (!common(from) || from > first.date) {
    return { points: [], reason: 'No common opening price. Select a shorter period with benchmark coverage.' };
  }
  const portfolioBase = openingDate ? 0 : Number(first.returnPercent);
  const bases = prices.map((p) => p.returns.get(from)!);
  if (portfolioBase <= -100 || bases.some((b) => b <= -100)) {
    return { points: [], reason: 'The opening observation does not support a comparison.' };
  }
  const points = matched.map(({ date, returnPercent }) => ({
    date,
    values: {
      portfolio: openingDate
        ? Number(returnPercent)
        : ((Number(returnPercent) - portfolioBase) / (100 + portfolioBase)) * 100,
      ...Object.fromEntries(
        prices.map((p, i) => [p.id, ((p.returns.get(date)! - bases[i]!) / (100 + bases[i]!)) * 100]),
      ),
    },
    note: `Compared from ${from}`,
  }));
  if (from < first.date) {
    points.unshift({
      date: from,
      values: { portfolio: 0, ...Object.fromEntries(prices.map((p) => [p.id, 0])) },
      note: 'Opening close',
    });
  }
  if (points.length < 2) return { points: [], reason: 'Two shared observations are needed to compare returns.' };
  return { points, from, through: points.at(-1)!.date };
}

/** Dollar equivalents show the plotted rate on the portfolio's own Modified Dietz
 * denominator. They do not simulate buying the index on each deposit date. */
export function benchmarkAmounts(point: InvestmentChartPoint | undefined, history?: InvestmentAccountHistoryResponse) {
  if (!point || !history?.periodOpeningDate) return;
  const i = history.dates.indexOf(point.date);
  if (i < 0) return;
  const gain = chartNumber(history.periodGains?.[i]);
  const rate = chartNumber(history.periodReturnPercent?.[i]);
  if (gain == null || rate == null || rate !== point.values.portfolio) return;
  // A zero rate or mismatched account coverage leaves the denominator unknown.
  const capital = rate !== 0 ? (gain * 100) / rate : NaN;
  const incomplete = history.accounts.some((a) => {
    const amount = chartNumber(a.periodGains?.[i]);
    return amount != null && amount !== 0 && a.periodReturnPercent?.[i] == null;
  });
  return { gain, capital: !incomplete && Number.isFinite(capital) && capital > 0 ? capital : null };
}
