import type { InvestmentAnalytics, InvestmentDividend } from '@bt/shared/types/investment-analytics';
// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { ref } from 'vue';

import AnalyticsPanel from './analytics-panel.vue';

const base = (): InvestmentAnalytics => ({
  generatedAt: '2026-11-20T12:00:00Z',
  currencyCode: 'USD',
  selectedPortfolioIds: [],
  portfolios: [],
  metrics: {
    marketValue: {
      value: null,
      status: 'unavailable',
      reason: 'One unvalued position',
    },
    knownMarketValue: { value: '1000', status: 'partial' },
  },
  holdings: [],
  history: [],
  events: [],
  dividends: [],
  exposure: [],
  allocations: {},
  fundSnapshots: [],
  overlap: [],
  benchmarks: [],
  health: [],
  coverage: {
    historyStart: '2024-01-01',
    historyEnd: '2026-11-20',
    costBasisPercent: '0',
    lookThroughPercent: '0',
    pricePercent: '0',
    methodology: [],
  },
  refresh: {
    supported: false,
    lastSuccess: null,
    schedule: 'Existing schedule',
    provider: 'Existing providers',
  },
});
const stubs = {
  DialogContent: true,
  ExpenseDonut: true,
  SeriesChart: true,
  HoldingsTable: true,
  Treemap: true,
  InvestmentDateRange: true,
  HistoryCoverage: true,
  ModuleBody: { template: '<div><slot/></div>' },
};
const panel = (kind: string, analytics = base(), settings: Record<string, unknown> = {}) =>
  mount(AnalyticsPanel, {
    props: { kind, analytics, settings: { dateRange: 'MAX', ...settings } },
    global: { stubs },
  });

describe('shared investment panels', () => {
  it('keeps the exact reinvestment total accessible when a narrow calendar cell uses compact currency', async () => {
    const analytics = base();
    analytics.dividends = ['1200', '34.56'].map((amount, i) => ({
      id: String(i),
      date: '2026-12-16',
      portfolioId: 'p',
      portfolioName: 'Portfolio',
      securityId: 'sec',
      symbol: 'FUND',
      name: 'Fund',
      amount,
      currencyCode: 'USD',
      status: 'recorded',
      reinvested: true,
      type: 'dividend',
    }));
    analytics.dividends.push({
      ...analytics.dividends[0]!,
      id: 'credit',
      amount: '1.23',
      type: 'interest',
      reinvested: null,
    });
    const wrapper = panel('dividend-calendar', analytics, {
      dateRange: 'custom',
      from: '2026-12-01',
      through: '2026-12-31',
    });
    const cell = wrapper.get('button[aria-label^="2026-12-16"]');
    expect(cell.text()).toContain('$1.2K');
    expect(cell.attributes('aria-label')).toContain('$1,234.56');
    await cell.trigger('click');
    expect(wrapper.text()).toContain('2026-12-16 · $1,234.56');
    expect(wrapper.text()).toContain('Reinvested');
    expect(wrapper.text()).not.toContain('Treatment unknown');
  });
  it('labels covered gains without presenting missing investment interest as zero', () => {
    const analytics = base();
    analytics.metrics.knownCombinedGain = { status: 'partial', value: '-12.34' };
    analytics.metrics.interest = { status: 'unavailable', value: null };
    const wrapper = panel('gains', analytics);
    expect(wrapper.text()).toContain('Combined gains · covered portfolios');
    expect(wrapper.text()).toContain('-$12.34');
    expect(wrapper.text()).not.toContain('Recorded interest');
  });
  it('draws underlying company values rather than direct fund values on the dashboard', () => {
    const analytics = base();
    analytics.allocations = {
      holdings: [{ key: 'fund', label: 'ETF', value: '100', percent: '100', securityIds: ['fund'] }],
      underlying: [
        { key: 'company', label: 'Company', value: '80', percent: '80', securityIds: ['company'] },
        { key: 'unknown', label: 'Unknown', value: '20', percent: '20', securityIds: ['unknown'] },
      ],
    };
    const wrapper = mount(AnalyticsPanel, {
      props: { kind: 'allocation-underlying', analytics, settings: { allocationMode: 'holdings' }, compact: true },
      global: {
        stubs: { ...stubs, DrilldownDonut: true },
        provide: { 'dashboard-period': ref({ from: new Date(2026, 9, 1), to: new Date(2026, 9, 31) }) },
      },
    });
    const chart = wrapper.getComponent({ name: 'DrilldownDonut' });
    expect(chart.props('data')).toEqual([
      { id: 'company', name: 'Company', amount: 80 },
      { id: 'unknown', name: 'Unknown', amount: 20 },
    ]);
    expect(chart.props('total')).toBe(100);
    expect(wrapper.find('[aria-label="Investment allocation mode"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('plots backend dollar gains instead of overriding them with market value', () => {
    const analytics = base();
    analytics.accountHistory = {
      dates: ['2026-11-01'],
      gains: ['170'],
      periodGains: ['-30'],
      accounts: [{ id: 'p', gains: ['170'], periodGains: ['-30'] }],
    } as NonNullable<InvestmentAnalytics['accountHistory']>;
    analytics.portfolios = [{ id: 'p', name: 'Brokerage' }] as InvestmentAnalytics['portfolios'];
    const lifetime = panel('performance', analytics, {
      unit: 'gains',
    }).findComponent({ name: 'SeriesChart' });
    expect(lifetime.props('points')[0].values).toEqual({ gain: -30 });
    const period = panel('performance', analytics, {
      unit: 'period-gains',
    }).findComponent({ name: 'SeriesChart' });
    expect(period.props('points')[0].values).toEqual({ gain: -30 });
    const accounts = panel('performance', analytics, {
      unit: 'period-gains',
      breakdown: 'accounts',
    }).findComponent({ name: 'SeriesChart' });
    expect(accounts.props('points')[0].values).toEqual({ gain: -30 });
  });

  it('defaults saved partial account history to a single combined dollar line, with account lines optional', () => {
    const analytics = base();
    analytics.coverage.historyStart = '2019-12-12';
    analytics.accountHistory = {} as NonNullable<InvestmentAnalytics['accountHistory']>;
    analytics.portfolios = [
      { id: 'p', name: 'Account A' },
      { id: 'q', name: 'Account B' },
    ] as InvestmentAnalytics['portfolios'];
    analytics.history = [
      {
        date: '2019-12-12',
        marketValue: null,
        knownMarketValue: '30',
        netInvested: null,
        cumulativeGain: null,
        unrealizedGain: null,
        realizedGain: null,
        returnPercent: null,
        contributions: null,
        withdrawals: null,
        portfolios: { p: null, q: null },
        knownPortfolios: { p: '10', q: '20' },
        coverage: 0,
        source: '2 priced positions · partial holdings / cash',
      },
    ] as InvestmentAnalytics['history'];
    const combined = panel('performance', analytics);
    const chart = combined.findComponent({ name: 'SeriesChart' });
    expect(chart.props('series').map((s: { key: string }) => s.key)).toEqual(['marketValue']);
    expect(chart.props('points')[0].values).toEqual({ marketValue: 30 });
    const accounts = panel('performance', analytics, {
      breakdown: 'accounts',
    }).findComponent({ name: 'SeriesChart' });
    expect(accounts.props('series').map((s: { key: string }) => s.key)).toEqual(['marketValue']);
    expect(accounts.props('points')[0].values).toMatchObject({ marketValue: 30 });
  });
  it('opens the actual metric breakdown and keeps explanations out of the overview', async () => {
    const wrapper = panel('overview');
    expect(wrapper.text()).toContain('Known investment value');
    expect(wrapper.text()).toContain('$1,000.00');
    expect(wrapper.text()).not.toContain('One unvalued position');
    expect(wrapper.text()).not.toContain('Partial ·');
    expect(wrapper.text()).toContain('Unavailable');
    await wrapper.get('button[aria-label^="Known investment value"]').trigger('click');
    expect(wrapper.findComponent({ name: 'MetricBreakdown' }).props()).toMatchObject({
      metric: 'marketValue',
      value: '1000',
      reason: 'One unvalued position',
    });
    wrapper.unmount();
  });
  it('separates unknown dividend treatment from actual cash and reinvestment', () => {
    const analytics = base();
    analytics.dividends = [null, false, true].map(
      (reinvested, index) =>
        ({
          id: String(index),
          date: '2026-01-15',
          portfolioId: 'p',
          portfolioName: 'Portfolio',
          securityId: 's',
          symbol: 'FUND',
          name: 'Fund',
          amount: '10',
          currencyCode: 'USD',
          status: 'recorded',
          reinvested,
          type: 'dividend',
        }) as InvestmentDividend,
    );
    const wrapper = panel('dividends', analytics);
    const chart = wrapper.findComponent({ name: 'SeriesChart' });
    expect(chart.props('points')[0].values).toEqual({
      cash: 10,
      reinvested: 10,
      unknown: 10,
      interest: 0,
    });
  });
  it('keeps unavailable interest unavailable instead of reducing an empty source to verified zero', () => {
    const analytics = base();
    analytics.metrics.interest = {
      value: null,
      status: 'unavailable',
      reason: 'No verified interest history.',
    };
    analytics.metrics.dividends = { value: '10', status: 'partial' };
    analytics.dividends = [
      {
        id: 'synthetic',
        date: '2026-11-01',
        portfolioId: 'p',
        portfolioName: 'Portfolio',
        securityId: 'synthetic',
        symbol: 'SYNTH',
        name: 'Synthetic',
        amount: '10',
        currencyCode: 'USD',
        status: 'recorded',
        reinvested: false,
        type: 'dividend',
      },
    ];
    const wrapper = panel('dividends', analytics);
    expect(wrapper.find('[data-testid="investment-income-summary-interest"]').exists()).toBe(false);
    const lifetime = wrapper.get('[data-testid="investment-income-summary-lifetime"]');
    expect(lifetime.text()).toContain('Recorded dividends');
    expect(lifetime.text()).toContain('partial history');
    expect(wrapper.find('[data-testid="investment-income-breakdown-interest-synthetic"]').exists()).toBe(false);
  });
  it('keeps recorded income summaries scoped to the selected security', () => {
    const analytics = base();
    analytics.metrics.interest = { value: '5', status: 'partial' };
    analytics.metrics.dividends = { value: '0', status: 'partial' };
    analytics.dividends = [
      {
        id: 'one',
        date: '2026-11-01',
        portfolioId: 'p',
        portfolioName: 'Portfolio',
        securityId: 'one',
        symbol: 'SYNTH-A',
        name: 'Synthetic A',
        amount: '2',
        currencyCode: 'USD',
        status: 'recorded',
        reinvested: false,
        type: 'interest',
      },
      {
        id: 'two',
        date: '2026-11-01',
        portfolioId: 'p',
        portfolioName: 'Portfolio',
        securityId: 'two',
        symbol: 'SYNTH-B',
        name: 'Synthetic B',
        amount: '3',
        currencyCode: 'USD',
        status: 'recorded',
        reinvested: false,
        type: 'interest',
      },
    ];
    const interest = panel('dividends', analytics, { securityId: 'one' }).get(
      '[data-testid="investment-income-summary-interest"]',
    );
    expect(interest.text()).toContain('$2.00');
    expect(interest.text()).not.toContain('$5.00');
    expect(interest.text()).toContain('partial history');
  });
  it('honors portfolio comparison percent mode but does not fabricate returns from recorded balances', () => {
    const analytics = base();
    analytics.portfolios = [{ id: 'p', name: 'Account A' }] as InvestmentAnalytics['portfolios'];
    analytics.accountHistory = {
      dates: ['2026-11-01'],
      accounts: [{ id: 'p', values: ['1000'], periodReturnPercent: [null] }],
    } as NonNullable<InvestmentAnalytics['accountHistory']>;
    const wrapper = panel('portfolio-comparison', analytics, { unit: 'percent' });
    const chart = wrapper.findComponent({ name: 'SeriesChart' });
    expect(chart.props('percent')).toBe(true);
    expect(chart.props('points')).toEqual([]);
    expect(wrapper.text()).toContain('Missing returns remain gaps');
    wrapper.unmount();
  });
  it('keeps value versus invested capital in dollars even with old percent settings', () => {
    const wrapper = panel('value-capital', base(), { unit: 'percent' });
    expect(wrapper.findComponent({ name: 'SeriesChart' }).props('percent')).toBe(false);
  });
  it('ranks actual position changes instead of substituting historical price appreciation', async () => {
    const analytics = base();
    analytics.holdings = [
      {
        id: 'synthetic',
        securityId: 'synthetic',
        symbol: 'SYNTH',
        name: 'Synthetic',
        unrealizedPercent: '40',
        dailyChangePercent: '1',
        periodReturns: { daily: '579.96', weekly: '-2' },
      },
    ] as InvestmentAnalytics['holdings'];
    const wrapper = panel('performers', analytics);
    expect(wrapper.get('[data-testid="investment-performer-row"]').text()).toContain('1.00%');
    expect(wrapper.text()).not.toContain('579.96%');
    await wrapper.setProps({
      settings: { dateRange: 'MAX', performerPeriod: 'weekly' },
    });
    expect(wrapper.find('[data-testid="investment-performer-row"]').exists()).toBe(false);
    await wrapper.setProps({
      settings: { dateRange: 'MAX', performerPeriod: 'unrealized' },
    });
    expect(wrapper.get('[data-testid="investment-performer-row"]').text()).toContain('40.00%');
  });
  it('preserves unsupported risk as gaps instead of substituting account balance returns', () => {
    const analytics = base();
    analytics.history = [
      {
        date: '2025-01-01',
        marketValue: '100',
        netInvested: '50',
        cumulativeGain: '50',
        unrealizedGain: null,
        realizedGain: null,
        returnPercent: null,
        contributions: '50',
        withdrawals: '0',
        portfolios: { p: '100' },
        coverage: 50,
        source: 'recorded',
      },
    ];
    const wrapper = panel('risk', analytics);
    expect(wrapper.findComponent({ name: 'SeriesChart' }).props('points')).toEqual([]);
  });
  it('shows announced future payments separately from the historical calendar range', () => {
    const analytics = base();
    analytics.dividends = [
      {
        id: 'future',
        date: '2026-12-15',
        portfolioId: 'p',
        portfolioName: 'Portfolio',
        securityId: 's',
        symbol: 'FUND',
        name: 'Fund',
        amount: '15',
        currencyCode: 'USD',
        status: 'announced',
        reinvested: null,
        type: 'dividend',
      },
    ];
    const wrapper = panel('dividend-calendar', analytics);
    expect(wrapper.get('[data-testid="investment-upcoming-dividends"]').text()).toContain('2026-12-15');
    expect(wrapper.get('[data-testid="investment-upcoming-dividends"]').text()).toContain('Announced payment');
  });
  it('groups recorded investment income by account without counting an upcoming estimate', () => {
    const analytics = base();
    analytics.dividends = [
      {
        id: 'one',
        date: '2026-01-15',
        portfolioId: 'p',
        portfolioName: 'Portfolio A',
        securityId: 's',
        symbol: 'FUND',
        name: 'Fund',
        amount: '10',
        currencyCode: 'USD',
        status: 'recorded',
        reinvested: true,
        type: 'dividend',
      },
      {
        id: 'two',
        date: '2026-02-15',
        portfolioId: 'p',
        portfolioName: 'Portfolio A',
        securityId: 'other',
        symbol: 'OTHER',
        name: 'Other',
        amount: '2',
        currencyCode: 'USD',
        status: 'recorded',
        reinvested: false,
        type: 'interest',
      },
      {
        id: 'future',
        date: '2026-12-15',
        portfolioId: 'p',
        portfolioName: 'Portfolio A',
        securityId: 's',
        symbol: 'FUND',
        name: 'Fund',
        amount: '1000',
        currencyCode: 'USD',
        status: 'estimated',
        reinvested: null,
        type: 'dividend',
      },
    ];
    const wrapper = panel('dividends', analytics, {
      dividendGrouping: 'portfolio',
    });
    const breakdown = wrapper.get('[data-testid="investment-income-breakdown"]').text();
    expect(breakdown).toContain('Portfolio A');
    expect(breakdown).toContain('$12.00');
    expect(breakdown).not.toContain('$1,000.00');
    expect(breakdown).not.toContain('Dividend growth');
  });
});

it('keeps dollar and percent performance on the same date-selected account history', async () => {
  const analytics = base();
  analytics.accountHistory = {
    generatedAt: analytics.generatedAt,
    currencyCode: 'USD',
    dates: ['2026-11-19', '2026-11-20'],
    total: ['1000', '950'],
    accountsKnown: [1, 1],
    accountsFull: [1, 1],
    accounts: [],
    pending: false,
    periodGains: ['0', '-50'],
    periodReturnPercent: ['0', '-5'],
  };
  analytics.history = analytics.accountHistory.dates.map((date, i) => ({
    date,
    marketValue: analytics.accountHistory!.total[i],
    knownMarketValue: analytics.accountHistory!.total[i],
    portfolios: {},
    coverage: 100,
  })) as InvestmentAnalytics['history'];
  const wrapper = panel('performance', analytics, { unit: 'dollars' });
  expect(wrapper.get('[data-testid="investment-performance-summary"]').text()).toContain('-$50.00');
  expect(wrapper.get('[data-testid="investment-performance-summary"]').text()).toContain('-5.00%');
  expect(wrapper.findComponent({ name: 'SeriesChart' }).props('series')).toHaveLength(1);
  await wrapper.setProps({ settings: { dateRange: 'MAX', unit: 'percent' } });
  expect(wrapper.findComponent({ name: 'SeriesChart' }).props('points').at(-1).values.gain).toBe(-5);
  expect(wrapper.findComponent({ name: 'SeriesChart' }).props('percent')).toBe(true);
  await wrapper.setProps({ settings: { dateRange: 'MAX', unit: 'gains' } });
  expect(wrapper.findComponent({ name: 'SeriesChart' }).props('points').at(-1).values.gain).toBe(-50);
});

it('uses the existing account-return history instead of clipping benchmarks to today?s youngest holding', () => {
  const analytics = base();
  analytics.priceRisk = {
    points: [{ date: '2026-06-26', returnPercent: '0', drawdown: '0' }],
  } as InvestmentAnalytics['priceRisk'];
  analytics.benchmarks = [
    {
      id: 'spy',
      symbol: 'SPY',
      returnType: 'price-only',
      points: [
        { date: '2019-12-13', returnPercent: '0' },
        { date: '2026-06-26', returnPercent: '100' },
      ],
    },
  ] as InvestmentAnalytics['benchmarks'];
  analytics.accountHistory = { dates: ['2019-12-13', '2026-06-26'], periodReturnPercent: ['0', '10'] } as NonNullable<
    InvestmentAnalytics['accountHistory']
  >;
  analytics.coverage.historyStart = '2019-12-13';
  const wrapper = panel('benchmark', analytics);
  const points = wrapper.findComponent({ name: 'SeriesChart' }).props('points');
  expect(points[0].date).toBe('2019-12-13');
  expect(points[0].values.portfolio).toBe(0);
  expect(points.at(-1).values.portfolio).toBeCloseTo(10);
});

it('shows signed gains and returns for a selected value-chart period and does not reuse another opening date', async () => {
  const analytics = base();
  analytics.accountHistory = {
    generatedAt: analytics.generatedAt,
    currencyCode: 'USD',
    dates: ['2026-11-19', '2026-11-20'],
    total: ['1000', '1050'],
    accountsKnown: [1, 1],
    accountsFull: [1, 1],
    accounts: [],
    pending: false,
    gainFrom: '2026-11-20',
    periodGains: [null, '50'],
    periodReturnPercent: [null, '5'],
  };
  analytics.history = analytics.accountHistory.dates.map((date, i) => ({
    date,
    marketValue: analytics.accountHistory!.total[i],
    knownMarketValue: analytics.accountHistory!.total[i],
    portfolios: {},
    coverage: 100,
  })) as InvestmentAnalytics['history'];
  const wrapper = panel('performance', analytics, {
    dateRange: '1D',
    from: '2026-11-20',
    through: '2026-11-20',
    unit: 'dollars',
  });
  const summary = wrapper.get('[data-testid="investment-performance-summary"]');
  expect(summary.text()).toContain('+$50.00');
  expect(summary.text()).toContain('+5.00%');
  await wrapper.setProps({ inlinePerformanceHeader: true });
  expect(wrapper.find('[data-testid="investment-performance-summary"]').exists()).toBe(false);
  await wrapper.setProps({ inlinePerformanceHeader: false });
  await wrapper.setProps({ settings: { dateRange: '1M', from: '2026-11-01', through: '2026-11-20', unit: 'dollars' } });
  expect(wrapper.find('[data-testid="investment-performance-summary"]').exists()).toBe(false);
});

it('shows portfolio and benchmark dollars, percent and the signed gap at the same close', () => {
  const analytics = base();
  analytics.benchmarks = [
    {
      id: 'spy',
      symbol: 'SPY',
      returnType: 'price-only',
      points: [
        { date: '2026-11-18', returnPercent: '0' },
        { date: '2026-11-19', returnPercent: '8' },
      ],
    },
  ] as InvestmentAnalytics['benchmarks'];
  analytics.accountHistory = {
    dates: ['2026-11-18', '2026-11-19', '2026-11-20'],
    accounts: [],
    periodOpeningDate: '2026-11-18',
    periodGains: ['0', '50', '99'],
    periodReturnPercent: ['0', '5', '9.9'],
  } as unknown as InvestmentAnalytics['accountHistory'];
  const wrapper = panel('benchmark', analytics);
  const summary = wrapper.get('[data-testid="benchmark-figures"]').text();
  for (const value of ['+$50.00', '+5.00%', '+$80.00', '+8.00%', '-$30.00', '-3.00 pp'])
    expect(summary).toContain(value);
  expect(summary).not.toContain('+$99');
  expect(wrapper.text()).toContain('flow-weighted capital');
  const points = wrapper.findComponent({ name: 'SeriesChart' }).props('points');
  expect(points.at(-1)?.values).toEqual({ portfolio: 5, spy: 8 });
});
