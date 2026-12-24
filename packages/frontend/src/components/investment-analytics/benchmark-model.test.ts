import type { InvestmentBenchmark } from '@bt/shared/types/investment-analytics';
import type { InvestmentAccountHistoryResponse } from '@bt/shared/types/investment-history';
import { describe, expect, it } from 'vitest';

import { benchmarkAmounts, benchmarkComparison } from './benchmark-model';

const range = { from: '2026-12-01', through: '2026-12-03' };
const portfolio = [
  { date: '2026-12-01', returnPercent: '2' },
  { date: '2026-12-02', returnPercent: '3' },
  { date: '2026-12-03', returnPercent: '5' },
];
const spy: InvestmentBenchmark = {
  id: 'spy',
  symbol: 'SPY',
  name: 'SPY',
  status: 'verified',
  returnType: 'price-only',
  points: [
    { date: '2026-11-30', returnPercent: '100' },
    { date: '2026-12-01', returnPercent: '110' },
    { date: '2026-12-03', returnPercent: '120' },
  ],
};
describe('estimated portfolio and price-only benchmark dates', () => {
  it('respects the opening close, preserves the first day and compares shared dates only', () => {
    const result = benchmarkComparison(portfolio, [spy], range, '2026-11-30');
    expect(result.points.map((p) => p.date)).toEqual(['2026-11-30', '2026-12-01', '2026-12-03']);
    expect(result.points.map((p) => p.values)).toEqual([
      { portfolio: 0, spy: 0 },
      { portfolio: 2, spy: 5 },
      { portfolio: 5, spy: 10 },
    ]);
  });
  it('shows a single-day comparison against the preceding session', () => {
    const result = benchmarkComparison(portfolio, [spy], { ...range, through: range.from }, '2026-11-30');
    expect(result.points.map((p) => p.values.spy)).toEqual([0, 5]);
  });
  it('excludes leading prices unsupported by portfolio data', () => {
    const result = benchmarkComparison(portfolio, [spy], { ...range, from: '2019-12-11' });
    expect(result.from).toBe('2026-12-01');
    expect(result.points[0]?.values).toEqual({ portfolio: 0, spy: 0 });
  });
  it('does not invent a comparison where prices or an opening observation are missing', () => {
    expect(benchmarkComparison(portfolio, [], range).points).toEqual([]);
    expect(benchmarkComparison(portfolio, [spy], range, '2026-11-27').points).toEqual([]);
    expect(benchmarkComparison([], [spy], range).points).toEqual([]);
  });
});

it('uses the last shared observation and preserves signed portfolio gains and benchmark equivalents', () => {
  const history = {
    dates: ['2026-12-01', '2026-12-02', '2026-12-03'],
    periodOpeningDate: '2026-11-30',
    periodGains: ['-25', '0', '500'],
    periodReturnPercent: ['-5', '0', '20'],
    accounts: [],
  } as unknown as InvestmentAccountHistoryResponse;
  const points = history.dates.slice(0, 2).map((date, i) => ({ date, values: { portfolio: i ? 0 : -5, spy: 10 } }));
  expect(benchmarkAmounts(points[0], history)).toEqual({ gain: -25, capital: 500 });
  expect(benchmarkAmounts(points[1], history)).toEqual({ gain: 0, capital: null });
  expect(benchmarkAmounts(points[0], { ...history, periodOpeningDate: undefined })).toBeUndefined();
  expect(benchmarkAmounts({ date: history.dates[0]!, values: { portfolio: 20 } }, history)).toBeUndefined();
  const mismatch = {
    ...history,
    accounts: [{ periodGains: ['13'], periodReturnPercent: [null] }],
  } as unknown as InvestmentAccountHistoryResponse;
  expect(benchmarkAmounts(points[0], mismatch)).toEqual({ gain: -25, capital: null });
});
