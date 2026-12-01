import { describe, expect, it } from 'vitest';

import { dashboardInvestmentRange } from './dashboard-investment-range';

describe('dashboard investment dates', () => {
  const november = { preset: 'custom' as const, from: '2026-11-01', through: '2026-11-30' };
  it('anchors one day to the selected historical month', () => {
    expect(dashboardInvestmentRange(november, '1D', '2026-12-01')).toEqual({
      preset: 'custom',
      from: '2026-11-30',
      through: '2026-11-30',
    });
  });
  it('uses the selected month for one month', () => {
    expect(dashboardInvestmentRange(november, '1M', '2026-12-01')).toEqual(november);
  });
  it('caps the current month at today', () => {
    expect(
      dashboardInvestmentRange({ ...november, from: '2026-12-01', through: '2026-12-31' }, '1D', '2026-12-02').through,
    ).toBe('2026-12-02');
  });
});
