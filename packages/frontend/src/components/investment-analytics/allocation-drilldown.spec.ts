import type { InvestmentAnalytics } from '@bt/shared/types/investment-analytics';
import { it, expect } from 'vitest';

import { allocationDrilldown } from './allocation-drilldown';

it('combines Morningstar sectors without counting named plan constituents again on drilldown', () => {
  const analytics = {
    allocations: {
      sector: [
        {
          key: 'a',
          label: 'Morningstar · Technology',
          value: '40',
          securityIds: ['plan'],
          sourceAmounts: [{ id: 'plan', label: 'RTX S&P 500 · 2026-09-30', value: '40' }],
        },
        {
          key: 'b',
          label: 'GICS · Information Technology',
          value: '20',
          securityIds: ['stock'],
          sourceAmounts: [{ id: 'stock', label: 'Stock', value: '20' }],
        },
      ],
    },
    holdings: [],
    exposure: [{ id: 'stock', symbol: 'Stock', totalValue: '28' }],
  } as unknown as InvestmentAnalytics;
  expect(allocationDrilldown(analytics, 'sector')).toEqual([
    {
      id: 'Technology',
      name: 'Technology',
      amount: 60,
      children: [
        { id: 'plan', name: 'RTX S&P 500 · 2026-09-30', amount: 40 },
        { id: 'stock', name: 'Stock', amount: 20 },
      ],
    },
  ]);
});

it('drills through investment types to the instruments actually owned', () => {
  const analytics = {
    allocations: { investmentType: [{ key: 'ETFs', label: 'ETFs', value: '1000', securityIds: ['voo'] }] },
    holdings: [{ id: 'voo', symbol: 'VOO', isFund: true, marketValue: '1000' }],
    exposure: [{ id: 'aapl', symbol: 'AAPL', totalValue: '70' }],
  } as unknown as InvestmentAnalytics;
  expect(allocationDrilldown(analytics, 'investmentType')).toEqual([
    { id: 'ETFs', name: 'ETFs', amount: 1000, children: [{ id: 'voo', name: 'VOO', amount: 1000 }] },
  ]);
});

it('combines equivalent sector labels while keeping the company sources and unresolved slices', () => {
  const sectors = [
    { label: 'iShares sector · Information Technology', id: 'aapl', ticker: 'AAPL', value: '52.75' },
    { label: 'Yahoo Finance · Technology', id: 'msft', ticker: 'MSFT', value: '31.15' },
    { label: 'GICS · Information Technology', id: 'nvda', ticker: 'NVDA', value: '16.10' },
    { label: 'ICB · Technology', id: 'other', ticker: 'OTHER', value: '4' },
    { label: 'Unknown (conflicting classifications)', id: 'conflict', ticker: 'REVIEW', value: '3' },
    { label: 'Unknown', id: 'unknown', ticker: 'MISSING', value: '2' },
    { label: 'Non-company assets', id: 'cash', ticker: 'CASH', value: '1' },
  ];
  const analytics = {
    allocations: {
      sector: sectors.map(({ label, value, id }) => ({ key: label, label, value, securityIds: [id] })),
    },
    exposure: sectors.map(({ label, id, ticker, value }) => ({ id, symbol: ticker, sector: label, totalValue: value })),
  } as unknown as InvestmentAnalytics;
  const before = structuredClone(analytics);
  const tree = allocationDrilldown(analytics, 'sector');
  expect(tree.map(({ name }) => name)).toEqual([
    'Technology',
    'Unknown (conflicting classifications)',
    'Unknown',
    'Non-company assets',
  ]);
  expect(tree[0]).toEqual({
    id: 'Technology',
    name: 'Technology',
    amount: 104,
    children: [
      { id: 'aapl', name: 'AAPL · iShares', amount: 52.75 },
      { id: 'msft', name: 'MSFT · Yahoo Finance', amount: 31.15 },
      { id: 'nvda', name: 'NVDA · GICS', amount: 16.1 },
      { id: 'other', name: 'OTHER · ICB', amount: 4 },
    ],
  });
  expect(tree.reduce((sum, slice) => sum + slice.amount, 0)).toBe(110);
  expect(analytics).toEqual(before);
});
it('keeps ETFs intact at the root and uses only that fund?s recorded contributions on drilldown', () => {
  const analytics = {
    allocations: { holdings: [{ key: 'voo', label: 'VOO', value: '1000', percent: '50', securityIds: ['voo'] }] },
    holdings: [{ id: 'voo', isFund: true }],
    exposure: [
      {
        id: 'nvda',
        symbol: 'NVDA',
        unknown: false,
        contributions: [
          { fundId: 'voo', value: '70' },
          { fundId: 'qqq', value: '120' },
          { fundId: null, value: '50' },
        ],
      },
      { id: 'unknown', name: 'Unreported holdings', unknown: true, contributions: [{ fundId: 'voo', value: '930' }] },
    ],
  } as unknown as InvestmentAnalytics;
  const tree = allocationDrilldown(analytics, 'holdings');
  expect(tree[0]?.name).toBe('VOO');
  expect(tree[0]?.amount).toBe(1000);
  expect(tree[0]?.children?.find((c) => c.id === 'nvda')?.amount).toBe(70);
  expect(tree[0]?.children?.reduce((sum, c) => sum + c.amount, 0)).toBe(1000);
  const before = structuredClone(analytics);
  allocationDrilldown(analytics, 'holdings');
  expect(analytics).toEqual(before);
});

it('groups Stock Analysis and Morningstar with other technology providers', () => {
  const sector = [
    'Stock Analysis · Technology',
    'Morningstar · Technology',
    'iShares sector · Information Technology',
    'Yahoo Finance · Technology',
  ].map((label) => ({ key: label, label, value: '30', securityIds: [] }));
  const data = { allocations: { sector }, exposure: [] } as unknown as InvestmentAnalytics;
  expect(allocationDrilldown(data, 'sector')).toEqual([{ id: 'Technology', name: 'Technology', amount: 120 }]);
});

it('keeps equivalent non-technology sectors in one slice across providers', () => {
  const pairs = [
    ['Health Care', 'Healthcare'],
    ['Financials', 'Financial Services'],
    ['Communication Services', 'Communication'],
    ['Materials', 'Basic Materials'],
    ['Consumer Discretionary', 'Consumer Cyclical'],
    ['Consumer Staples', 'Consumer Defensive'],
  ];
  const sector = pairs.flatMap(([left, right]) =>
    ['iShares sector · ' + left, 'Yahoo Finance · ' + right].map((label) => ({
      key: label,
      label,
      value: '10',
      securityIds: [],
    })),
  );
  const data = { allocations: { sector }, exposure: [] } as unknown as InvestmentAnalytics;
  const slices = allocationDrilldown(data, 'sector');
  expect(slices.map((s) => s.name)).toEqual(pairs.map(([name]) => name));
  expect(slices.every((s) => s.amount === 20)).toBe(true);
});

it('combines company slices across direct and fund positions, preserving sources and unrelated same-symbol issuers', () => {
  const exposure = [
    'Example Technologies, Inc.',
    'EXAMPLE TECHN-A',
    'Example Technologies Class A',
    'Different Industries',
  ].map((name, i) => ({
    id: String(i),
    symbol: 'EX',
    name,
    totalValue: String(i + 1),
    sector: 'Yahoo Finance · Technology',
    contributions: [
      {
        portfolioId: 'account',
        portfolioName: 'Brokerage',
        fundId: i === 0 ? null : String(i),
        fundSymbol: i === 0 ? null : 'Fund ' + i,
        value: String(i + 1),
      },
    ],
  }));
  const data = {
    exposure,
    allocations: {
      underlying: exposure.map((r) => ({ key: r.id, label: r.symbol, value: r.totalValue, securityIds: [r.id] })),
      sector: [{ key: 'Technology', label: 'Technology', value: '10', securityIds: exposure.map((r) => r.id) }],
    },
  } as unknown as InvestmentAnalytics;
  const before = structuredClone(data);
  const tree = allocationDrilldown(data, 'underlying');
  expect(tree.map((r) => r.amount)).toEqual([6, 4]);
  expect(tree[0]?.children?.map((r) => r.amount)).toEqual([3, 2, 1]);
  expect(allocationDrilldown(data, 'sector')[0]?.children?.map((r) => r.amount)).toEqual([6, 4]);
  expect(data).toEqual(before);
});
