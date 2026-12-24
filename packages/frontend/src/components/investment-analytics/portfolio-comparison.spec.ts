import { historyChartAdapter } from '@/composable/data-queries/investment-history';
import type { InvestmentAccountHistoryResponse } from '@bt/shared/types/investment-history';
import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';

import AnalyticsPanel from './analytics-panel.vue';
import { comparisonPerformance } from './performance-summary';
import SeriesChart from './series-chart.vue';

vi.mock('@/composable/formatters', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/composable/formatters')>()),
  useFormatCurrency: () => ({ formatBaseCurrency: (value: number) => String(value) }),
}));

const range = { preset: 'custom', from: '2026-10-01', through: '2026-10-31' } as const;
const settings = { ...range, dateRange: 'custom', unit: 'dollars' };
function account(id: string, gain: string | null, percent: string | null, full = true) {
  return {
    id,
    name: id,
    broker: 'Broker',
    accountType: 'Roth',
    isEnabled: true,
    firstPurchase: null,
    firstDate: range.from,
    lastDate: range.through,
    builtAt: null,
    pending: false,
    values: ['1000', '1100'],
    full: [full, full],
    coverage: [],
    periodGains: ['90', gain],
    periodReturnPercent: ['9', percent],
  };
}
function history(): InvestmentAccountHistoryResponse {
  return {
    generatedAt: '2026-10-31T16:00:00Z',
    currencyCode: 'USD',
    gainFrom: range.from,
    dates: [range.from, range.through],
    total: ['1000', '1100'],
    accountsFull: [0, 0],
    accountsKnown: [1, 1],
    pending: false,
    accounts: [account('M1 Roth', '20', '2', false)],
    periodGains: ['90', '20'],
    periodReturnPercent: ['9', '2'],
  };
}
function render(h: InvestmentAccountHistoryResponse) {
  return mount(AnalyticsPanel, {
    props: { kind: 'portfolio-comparison', analytics: historyChartAdapter(h), settings, inlinePerformanceHeader: true },
    global: {
      provide: { 'investment-full-page': true },
      stubs: {
        InvestmentDateRange: { template: '<div><slot name="actions"/></div>' },
        ModuleBody: { template: '<div><slot/></div>' },
      },
    },
  });
}

describe('portfolio comparison', () => {
  it('renders a partial single account in all three modes without a second gear or an extra summary', async () => {
    const wrapper = render(history());
    expect(wrapper.find('[aria-label="Investment chart settings"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="investment-performance-summary"]').exists()).toBe(false);
    const chart = wrapper.getComponent(SeriesChart);
    expect(chart.props('points').at(-1)?.values['M1 Roth']).toBe(1100);
    await wrapper.setProps({ settings: { ...settings, unit: 'gains' } });
    expect(chart.props('points').at(-1)?.values['M1 Roth']).toBe(20);
    await wrapper.setProps({ settings: { ...settings, unit: 'percent' } });
    expect(chart.props('points').at(-1)?.values['M1 Roth']).toBe(2);
    wrapper.unmount();
  });

  it('ranks by signed dollar impact, keeps negative and unavailable returns and marks partial evidence', () => {
    const h = history();
    h.accounts.push(account('Loss', '-10', '-3'), account('Leader', '25', '1'), account('No close', null, null));
    const wrapper = render(h);
    const rows = wrapper
      .get('[aria-label="Chart series"]')
      .findAll('button')
      .map((row) => row.text());
    expect(rows).toHaveLength(4);
    expect(rows[0]).toContain('Leader');
    expect(rows[0]).toContain('+$25.00');
    expect(rows[0]).toContain('+1.00%');
    expect(rows[1]).toContain('Partial');
    expect(rows[2]).toContain('-$10.00');
    expect(rows[2]).toContain('-3.00%');
    expect(rows[3]).toContain('Unavailable');
    expect(rows[3]).not.toContain('90');
    wrapper.unmount();
  });

  it('does not report numbers from a different opening date', () => {
    expect(comparisonPerformance(history(), { ...range, from: '2026-10-02' })[0]?.summary).toBeNull();
  });
});
