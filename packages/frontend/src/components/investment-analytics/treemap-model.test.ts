import type { InvestmentAnalytics } from '@bt/shared/types/investment-analytics';
import { describe, expect, it } from 'vitest';

import { investmentTreemapRows } from './treemap-model';
const fixture = (): InvestmentAnalytics =>
  ({
    currencyCode: 'USD',
    metrics: { marketValue: { value: '1000', status: 'verified' } },
    portfolios: [
      { id: 'one', name: 'One', broker: 'Broker A', accountType: 'Roth' },
      { id: 'two', name: 'Two', broker: 'Broker B', accountType: 'Taxable' },
    ],
    holdings: [
      {
        id: 'security',
        securityId: 'security',
        symbol: 'TEST',
        name: 'Test',
        marketValue: '1000',
        costBasis: '800',
        unrealizedGain: '200',
        averageCost: '8',
        price: '10',
        currencyCode: 'USD',
        priceDate: '2026-11-20',
        dailyChangePercent: '1',
        weight: '100',
        accounts: [
          {
            portfolioId: 'one',
            portfolioName: 'One',
            marketValue: '300',
            costBasis: '200',
            unrealizedGain: '100',
            averageCost: '6.66',
          },
          {
            portfolioId: 'two',
            portfolioName: 'Two',
            marketValue: '700',
            costBasis: '600',
            unrealizedGain: '100',
            averageCost: '8.57',
          },
        ],
      },
    ],
    exposure: [],
  }) as unknown as InvestmentAnalytics;
describe('portfolio heatmap grouping', () => {
  it('shows scoped plan funds by short label and dates partial NAV changes separately from personal gains', () => {
    const analytics = fixture();
    const symbol = 'PLAN:RTX-SP500-0123456789abcdef';
    Object.assign(analytics.holdings[0]!, {
      symbol,
      name: 'RTX Savings Plan - Equity Fund (S&P 500)',
      planNavReturns: { custom: { from: '2025-01-03', through: '2025-01-17', percent: '5', partial: true } },
      priceDate: '2025-01-17T00:00:00.000Z',
      personalGains: { custom: '50' },
    });
    const [row] = investmentTreemapRows(analytics, { colorBy: 'monthly', from: '2025-01-01', through: '2025-01-31' });
    expect(row).toMatchObject({
      id: 'security',
      symbol: 'RTX S&P 500',
      name: 'Equity Fund (S&P 500)',
      change: 5,
      partial: true,
      gain: null,
      asOf: '2025-01-17',
    });
    expect(row?.description).toContain('Partial NAV return · 2025-01-03 to 2025-01-17');
    expect(analytics.holdings[0]?.symbol).toBe(symbol);
  });
  it('does not carry a last known plan return into the current day', () => {
    const analytics = fixture();
    Object.assign(analytics.holdings[0]!, {
      symbol: 'PLAN:RTX-SMALL-0123456789abcdef',
      dailyChangePercent: null,
      planNavReturns: { monthly: { from: '2025-01-03', through: '2025-01-17', percent: '5', partial: true } },
    });
    const [row] = investmentTreemapRows(analytics, { colorBy: 'daily' });
    expect(row).toMatchObject({ symbol: 'RTX Small Cap', change: null, gain: null });
    expect(row?.description).toContain('No matching plan NAVs');
  });
  it('labels a prior-session NAV independently and keeps it out of historical daily selections', () => {
    const analytics = fixture();
    Object.assign(analytics.holdings[0]!, {
      symbol: 'PLAN:RTX-STOCK-0123456789abcdef',
      dailyChangePercent: null,
      planNavReturns: { priorSession: { from: '2025-01-16', through: '2025-01-17', percent: '2', partial: true } },
    });
    const [row] = investmentTreemapRows(analytics, { colorBy: 'daily' });
    expect(row).toMatchObject({ symbol: 'RTX Stock', change: 2, gain: null, partial: true, priorSession: true });
    expect(row?.description).toContain('Prior session NAV return · 2025-01-16 to 2025-01-17');
    const [historical] = investmentTreemapRows(analytics, {
      colorBy: 'daily',
      from: '2024-01-12',
      through: '2024-01-12',
    });
    expect(historical).toMatchObject({ change: null, gain: null, priorSession: false });
  });
  it('splits one combined security into its actual brokerage contributions', () => {
    const rows = investmentTreemapRows(fixture(), {
      grouping: 'brokerage',
      sizeBy: 'marketValue',
      colorBy: 'unrealized',
    });
    expect(rows.map((row) => [row.group, row.value, row.weight, row.change])).toEqual([
      ['Broker A', 300, 30, 50],
      ['Broker B', 700, 70, (100 / 600) * 100],
    ]);
    expect(rows.reduce((sum, row) => sum + row.size, 0)).toBe(1000);
  });
  it('uses the corresponding account basis when sizing by cost', () => {
    const rows = investmentTreemapRows(fixture(), { grouping: 'accountType', sizeBy: 'costBasis', colorBy: 'daily' });
    expect(rows.map((row) => [row.group, row.size, row.change])).toEqual([
      ['Roth', 200, 1],
      ['Taxable', 600, 1],
    ]);
  });
  it('splits indirect exposure using provenance instead of counting a wrapper again', () => {
    const analytics = fixture();
    analytics.exposure = [
      {
        id: 'company',
        symbol: 'CO',
        name: 'Company',
        totalValue: '100',
        directValue: '0',
        indirectValue: '100',
        weight: '10',
        sourceDate: '2026-11-01',
        contributions: [
          {
            portfolioId: 'one',
            portfolioName: 'One',
            fundId: 'fund',
            fundSymbol: 'ETF',
            value: '30',
            asOf: '2026-11-01',
          },
          {
            portfolioId: 'two',
            portfolioName: 'Two',
            fundId: 'fund',
            fundSymbol: 'ETF',
            value: '70',
            asOf: '2026-11-01',
          },
        ],
      },
    ] as InvestmentAnalytics['exposure'];
    const rows = investmentTreemapRows(analytics, {
      holdingsMode: 'underlying',
      grouping: 'brokerage',
      sizeBy: 'marketValue',
    });
    expect(rows.map((row) => [row.group, row.size])).toEqual([
      ['Broker A', 30],
      ['Broker B', 70],
    ]);
    expect(rows.reduce((sum, row) => sum + row.size, 0)).toBe(100);
    expect(investmentTreemapRows(analytics, { holdingsMode: 'underlying', sizeBy: 'costBasis' })).toEqual([]);
  });
});

it('shows MAX open cost gain for a plan without presenting it as a tax lot', () => {
  const data = fixture();
  Object.assign(data.holdings[0]!, {
    symbol: 'PLAN:RTX-SP500-0123456789abcdef',
    planBasisThrough: '2026-12-14',
    costBasis: '800',
    unrealizedGain: '200',
  });
  const [row] = investmentTreemapRows(data, { colorBy: 'all' });
  expect(row).toMatchObject({ symbol: 'RTX S&P 500', change: 25, gain: 200 });
  expect(row?.description).toContain('tracked average cost through 2026-12-14');
});
