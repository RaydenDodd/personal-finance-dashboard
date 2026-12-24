import type { DashboardWidgetConfig } from '@/api/user-settings';
import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { computed, nextTick, ref, toValue } from 'vue';

import { INVESTMENT_WIDGETS } from './investment-widgets';

const analytics = ref<unknown>({ selectedPortfolioIds: ['a'], holdings: [], metrics: {} });
const pending = ref(false);
const error = ref<unknown>(null);
type BroadArgs = NonNullable<
  Parameters<typeof import('@/composable/data-queries/investment-analytics').useInvestmentAnalytics>[0]
>;
type HistoryArgs = NonNullable<
  Parameters<typeof import('@/composable/data-queries/investment-history').useInvestmentHistory>[0]
>;
const queryCalls: BroadArgs[] = [];
const historyCalls: HistoryArgs[] = [];
const refetch = vi.fn();
vi.mock('@/composable/data-queries/investment-analytics', () => ({
  useInvestmentAnalytics: (args: (typeof queryCalls)[number]) => {
    queryCalls.push(args);
    return { data: analytics, isPending: pending, isFetching: computed(() => pending.value), error, refetch };
  },
}));
vi.mock('@/composable/data-queries/investment-history', () => ({
  useInvestmentHistory: (args: HistoryArgs) => {
    historyCalls.push(args);
    return { data: analytics, isPending: pending, isFetching: computed(() => pending.value), error, refetch };
  },
}));
vi.mock('@/composable/data-queries/portfolios', () => ({
  usePortfolios: () => ({ data: ref(['a', 'b', 'c'].map((id) => ({ id, name: 'Broker ' + id }))) }),
}));
vi.mock('@/components/investment-analytics/analytics-panel.vue', () => ({
  default: {
    name: 'AnalyticsPanel',
    props: { analytics: Object, kind: String, settings: Object, compact: Boolean, inlinePerformanceHeader: Boolean },
    emits: ['settings-change'],
    template: '<div data-testid="shared-investment-panel">{{ kind }}</div>',
  },
}));
vi.mock('./investment-widget-settings.vue', () => ({
  default: {
    name: 'InvestmentWidgetSettings',
    props: ['settings', 'open', 'kind', 'saveError'],
    emits: ['save', 'update:open'],
    template: '<div data-testid="settings">{{ saveError }}</div>',
  },
}));
vi.mock('./components/widget-wrapper.vue', () => ({
  default: {
    template:
      '<div><slot name="title" /><div data-testid="widget-header-controls"><slot name="controls" /></div><div data-testid="widget-header-action"><slot name="action" /></div><div data-testid="widget-header-bottom"><slot name="header-bottom" /></div><slot /></div>',
  },
}));
vi.mock('./components/loading-state.vue', () => ({
  default: { template: '<div data-testid="loading">Loading</div>' },
}));
vi.mock('./components/error-state.vue', () => ({
  default: {
    props: ['message'],
    emits: ['retry'],
    template: '<button data-testid="error" @click="$emit(\'retry\')">{{ message }}</button>',
  },
}));
import InvestmentWidget from './investment-widget.vue';

beforeEach(() => {
  queryCalls.length = 0;
  historyCalls.length = 0;
  analytics.value = { selectedPortfolioIds: ['a'], holdings: [], metrics: {} };
  pending.value = false;
  error.value = null;
  refetch.mockReset();
});

describe('investment widget adapters use shared live analytics', () => {
  const create = (
    kind: string,
    config: Record<string, unknown> = {},
    period?: ReturnType<typeof ref>,
    fullPage = false,
  ) => {
    const widget = ref<DashboardWidgetConfig>({
      widgetId: `investment-${kind}`,
      instanceId: 'instance-b',
      colSpan: 2,
      config,
    });
    const persist = vi.fn().mockResolvedValue(undefined);
    const wrapper = mount(InvestmentWidget, {
      global: {
        provide: {
          'dashboard-widget-config': widget,
          'dashboard-save-widget-config': persist,
          'investment-full-page': fullPage,
          ...(period ? { 'dashboard-period': period } : {}),
        },
        stubs: { 'router-link': { template: '<a><slot /></a>' } },
      },
    });
    return { wrapper, persist, widget };
  };

  it('keeps the open-page link on dashboard widgets and omits it inside Investments', () => {
    const inInvestments = create('performance', {}, undefined, true);
    const inDashboard = create('performance');
    expect(inInvestments.wrapper.find('[aria-label="Open Investments page"]').exists()).toBe(false);
    expect(inDashboard.wrapper.find('[aria-label="Open Investments page"]').exists()).toBe(true);
  });

  it.each(INVESTMENT_WIDGETS)('%s connects its shared panel to selected portfolio data', async (kind) => {
    const { wrapper, widget } = create(kind, { portfolioIds: ['a'], benchmarks: ['QQQ'], dateRange: 'YTD' });
    expect(queryCalls).toHaveLength(1);
    expect(historyCalls).toHaveLength(1);
    const focused = ['performance', 'value-capital', 'portfolio-comparison'].includes(kind);
    const broad = queryCalls[0]!;
    const history = historyCalls[0]!;
    expect(toValue(broad.enabled)).toBe(!focused);
    expect(toValue(history.enabled)).toBe(focused || kind === 'benchmark');
    if (focused || kind === 'benchmark') {
      expect(toValue(history.includeCapital)).toBe(true);
    }
    if (kind === 'benchmark') expect(toValue(history.intraday)).toBe(false);
    expect(toValue(broad.portfolioIds)).toEqual(kind === 'performance' ? [] : ['a']);
    expect(toValue(history.portfolioIds)).toEqual(kind === 'performance' ? [] : ['a']);
    expect(toValue(broad.benchmarks)).toEqual(kind === 'benchmark' ? ['QQQ'] : []);
    const panel = wrapper.findComponent({ name: 'AnalyticsPanel' });
    expect(panel.props('analytics')).toBe(analytics.value);
    expect(panel.props('kind')).toBe(kind);
    expect(panel.props('settings')).toMatchObject({
      portfolioIds: kind === 'performance' ? [] : ['a'],
      dateRange: 'YTD',
    });
    expect(panel.props('compact')).toBe(true);
    widget.value.config = { portfolioIds: ['b', 'c'], dateRange: '3M' };
    await nextTick();
    expect(toValue(queryCalls[0]!.portfolioIds)).toEqual(kind === 'performance' ? [] : ['b', 'c']);
    expect(toValue(historyCalls[0]!.portfolioIds)).toEqual(kind === 'performance' ? [] : ['b', 'c']);
    expect(panel.props('settings')).toMatchObject({
      portfolioIds: kind === 'performance' ? [] : ['b', 'c'],
      dateRange: '3M',
    });
    wrapper.unmount();
  });

  it.each(['portfolio-comparison', 'holdings', 'benchmark'])(
    'keeps a stale %s filter from expanding to every account',
    async (kind) => {
      const { wrapper, widget } = create(kind, { portfolioIds: ['hidden'] });
      expect(toValue(queryCalls[0]!.enabled)).toBe(false);
      expect(toValue(historyCalls[0]!.enabled)).toBe(false);
      expect(wrapper.text()).toContain('Choose a visible portfolio');
      expect(wrapper.find('[data-testid="investment-performance-summary"]').exists()).toBe(false);
      expect(wrapper.findComponent({ name: 'AnalyticsPanel' }).exists()).toBe(false);
      widget.value.config = { portfolioIds: ['hidden', 'b'] };
      await nextTick();
      expect(toValue(queryCalls[0]!.portfolioIds)).toEqual(['b']);
      expect(toValue(historyCalls[0]!.portfolioIds)).toEqual(['b']);
      expect(wrapper.findComponent({ name: 'AnalyticsPanel' }).exists()).toBe(true);
      wrapper.unmount();
    },
  );

  it('routes the dedicated underlying allocation widget to the existing exposure section on the Dashboard', () => {
    const period = ref({ from: new Date(2026, 9, 1), to: new Date(2026, 9, 31) });
    const { wrapper } = create('allocation-underlying', { portfolioIds: ['a'], allocationMode: 'holdings' }, period);
    const panel = wrapper.findComponent({ name: 'AnalyticsPanel' });
    expect(wrapper.text()).toContain('Investment Allocation – Underlying Companies');
    expect(toValue(queryCalls[0]!.section)).toBe('exposure');
    expect(toValue(queryCalls[0]!.portfolioIds)).toEqual(['a']);
    expect(panel.props('kind')).toBe('allocation-underlying');
    expect(panel.props('settings').allocationMode).toBe('underlying');
    wrapper.unmount();
  });

  it('persists chart date and gear changes using the instance identity', async () => {
    const { wrapper, persist } = create('allocation');
    wrapper
      .findComponent({ name: 'AnalyticsPanel' })
      .vm.$emit('settings-change', { dateRange: 'custom', from: '2025-01-01', through: '2025-12-31' });
    await nextTick();
    expect(persist).toHaveBeenLastCalledWith({
      widgetId: 'instance-b',
      config: { dateRange: 'custom', from: '2025-01-01', through: '2025-12-31' },
    });
    await nextTick();
    wrapper
      .findComponent({ name: 'InvestmentWidgetSettings' })
      .vm.$emit('save', { allocationMode: 'underlying', portfolioIds: ['b'] });
    await nextTick();
    expect(persist).toHaveBeenLastCalledWith({
      widgetId: 'instance-b',
      config: { allocationMode: 'underlying', portfolioIds: ['b'] },
    });
    wrapper.unmount();
  });

  it('shows loading and retry states without rendering fabricated analytics', async () => {
    pending.value = true;
    analytics.value = undefined;
    const { wrapper } = create('overview');
    expect(wrapper.find('[data-testid="loading"]').exists()).toBe(true);
    expect(wrapper.findComponent({ name: 'AnalyticsPanel' }).exists()).toBe(false);
    pending.value = false;
    error.value = new Error('Unavailable');
    await nextTick();
    await wrapper.get('[data-testid="error"]').trigger('click');
    expect(refetch).toHaveBeenCalledOnce();
    expect(wrapper.findComponent({ name: 'AnalyticsPanel' }).exists()).toBe(false);
    error.value = null;
    analytics.value = undefined;
    await nextTick();
    expect(wrapper.text()).toContain('Investment analytics are unavailable');
    wrapper.unmount();
  });

  it('retains the last successful analytics while refreshing or after a refresh error', async () => {
    const { wrapper } = create('overview');
    pending.value = true;
    await nextTick();
    expect(wrapper.findComponent({ name: 'AnalyticsPanel' }).exists()).toBe(true);
    expect(wrapper.find('[data-testid="loading"]').exists()).toBe(false);
    pending.value = false;
    error.value = new Error('Refresh failed');
    await nextTick();
    expect(wrapper.findComponent({ name: 'AnalyticsPanel' }).exists()).toBe(true);
    wrapper.unmount();
  });

  it('keeps a failed settings change reviewable and reports persistence errors', async () => {
    const { wrapper, persist } = create('holdings');
    persist.mockRejectedValueOnce(new Error('Offline'));
    wrapper.findComponent({ name: 'InvestmentWidgetSettings' }).vm.$emit('save', { portfolioIds: ['b'] });
    await nextTick();
    await nextTick();
    expect(wrapper.text()).toContain('Settings could not be saved');
    expect(wrapper.findComponent({ name: 'AnalyticsPanel' }).props('settings').portfolioIds).toEqual(['b']);
    wrapper.unmount();
  });

  it('serializes rapid chart changes and retains the newest settings while an earlier save is in flight', async () => {
    const { wrapper, persist, widget } = create('performance', { dateRange: '1Y' });
    let completeFirst!: () => void;
    persist
      .mockImplementationOnce(
        ({ config }) =>
          new Promise<void>((resolve) => {
            completeFirst = () => {
              widget.value.config = { ...widget.value.config, ...config };
              resolve();
            };
          }),
      )
      .mockImplementation(async ({ config }) => {
        widget.value.config = { ...widget.value.config, ...config };
      });
    const panel = wrapper.findComponent({ name: 'AnalyticsPanel' });
    panel.vm.$emit('settings-change', { dateRange: '3M', from: '2026-08-20', through: '2026-11-20' });
    panel.vm.$emit('settings-change', { dateRange: '6M', from: '2026-05-20', through: '2026-11-20' });
    panel.vm.$emit('settings-change', { series: ['marketValue', 'netInvested'] });
    await nextTick();
    expect(persist).toHaveBeenCalledTimes(1);
    expect(panel.props('settings')).toMatchObject({ dateRange: '6M', series: ['marketValue', 'netInvested'] });
    completeFirst();
    await nextTick();
    await nextTick();
    expect(persist).toHaveBeenCalledTimes(2);
    expect(persist).toHaveBeenLastCalledWith({
      widgetId: 'instance-b',
      config: { dateRange: '6M', from: '2026-05-20', through: '2026-11-20', series: ['marketValue', 'netInvested'] },
    });
    expect(widget.value.config).toMatchObject({
      dateRange: '6M',
      from: '2026-05-20',
      series: ['marketValue', 'netInvested'],
    });
    expect(panel.props('settings').dateRange).toBe('6M');
    wrapper.unmount();
  });
});

it('follows the Dashboard month without persisting it into each widget configuration', async () => {
  const period = ref({ from: new Date(2026, 9, 1), to: new Date(2026, 9, 31) });
  const widget = ref<DashboardWidgetConfig>({
    widgetId: 'investment-performance',
    instanceId: 'test-period',
    colSpan: 2,
    config: { dateRange: '1Y', portfolioIds: ['a'], unit: 'percent', breakdown: 'accounts' },
  });
  const persist = vi.fn();
  const wrapper = mount(InvestmentWidget, {
    global: {
      provide: {
        'dashboard-widget-config': widget,
        'dashboard-save-widget-config': persist,
        'dashboard-period': period,
      },
      stubs: { 'router-link': { template: '<a><slot/></a>' } },
    },
  });
  const panel = wrapper.findComponent({ name: 'AnalyticsPanel' });
  expect(panel.props('settings')).toMatchObject({
    dateRange: 'custom',
    from: '2026-10-01',
    through: '2026-10-31',
    unit: 'percent',
    breakdown: 'combined',
    portfolioIds: [],
  });
  period.value = { from: new Date(2026, 8, 1), to: new Date(2026, 8, 30) };
  await nextTick();
  expect(panel.props('settings').from).toBe('2026-09-01');
  panel.vm.$emit('settings-change', { dateRange: 'custom', from: '2026-09-01', through: '2026-09-30' });
  await nextTick();
  expect(persist).not.toHaveBeenCalled();
  expect(widget.value.config?.dateRange).toBe('1Y');
  wrapper.unmount();
});

it('does not send a future Dashboard month-end to the holding-performance endpoint', () => {
  const date = new Date(),
    year = date.getFullYear();
  const period = ref({ from: new Date(year, 0, 1), to: new Date(year, 11, 31) });
  const widget = ref<DashboardWidgetConfig>({ widgetId: 'investment-heatmap', instanceId: 'range-test', colSpan: 2 });
  const wrapper = mount(InvestmentWidget, {
    global: {
      provide: { 'dashboard-widget-config': widget, 'dashboard-period': period },
      stubs: { 'router-link': { template: '<a><slot/></a>' } },
    },
  });
  const through = toValue(queryCalls.at(-1)?.performanceThrough);
  expect(through).toBeDefined();
  expect(Date.parse(through!)).toBeLessThanOrEqual(Date.now());
  wrapper.unmount();
});

it('keeps benchmark and custom range requests out of unrelated Dashboard tile kinds', () => {
  const period = ref({ from: new Date(2026, 9, 1), to: new Date(2026, 9, 31) }),
    shared = ref(['SPY']);
  const mountKind = (kind: string) =>
    mount(InvestmentWidget, {
      global: {
        provide: {
          'dashboard-widget-config': ref({ widgetId: 'investment-' + kind, colSpan: 2 }),
          'dashboard-period': period,
          'investment-shared-benchmarks': shared,
        },
        stubs: { 'router-link': { template: '<a><slot/></a>' } },
      },
    });
  const first = mountKind('allocation'),
    second = mountKind('heatmap');
  const a = queryCalls.at(-2)!,
    b = queryCalls.at(-1)!;
  expect(toValue(a.benchmarks)).toEqual([]);
  expect(toValue(b.benchmarks)).toEqual([]);
  expect(toValue(a.portfolioIds)).toEqual(toValue(b.portfolioIds));
  expect(toValue(a.performanceThrough)).toBeUndefined();
  expect(toValue(b.performanceThrough)).toBeDefined();
  first.unmount();
  second.unmount();
});

it.each([
  { page: 'Dashboard', fullPage: false, kind: 'performance' },
  { page: 'Investments', fullPage: true, kind: 'performance' },
  { page: 'Dashboard', fullPage: false, kind: 'portfolio-comparison' },
  { page: 'Investments', fullPage: true, kind: 'portfolio-comparison' },
])('shows signed $kind returns and persists the header chart mode on $page', async ({ fullPage, kind }) => {
  const period = ref({ from: new Date(2026, 9, 1), to: new Date(2026, 9, 31) });
  analytics.value = {
    currencyCode: 'USD',
    accountHistory: {
      gainFrom: '2026-10-01',
      dates: ['2026-10-31'],
      accounts: [],
      periodGains: ['247.82'],
      periodReturnPercent: ['0.83'],
    },
  };
  const widget = ref<DashboardWidgetConfig>({
    widgetId: 'investment-' + kind,
    instanceId: 'performance-header',
    colSpan: 2,
    config: {
      unit: 'dollars',
      ...(fullPage && { dateRange: 'custom', from: '2026-10-01', through: '2026-10-31' }),
    },
  });
  const persist = vi.fn(async ({ config }) => {
    widget.value.config = { ...widget.value.config, ...config };
  });
  const wrapper = mount(InvestmentWidget, {
    global: {
      provide: {
        'dashboard-widget-config': widget,
        'dashboard-save-widget-config': persist,
        'investment-full-page': fullPage,
        ...(!fullPage && { 'dashboard-period': period }),
      },
      stubs: { 'router-link': { template: '<a><slot/></a>' } },
    },
  });
  const summary = wrapper.get('[data-testid="investment-performance-summary"]');
  expect(summary.text()).toContain('+$247.82');
  expect(summary.text()).toContain('+0.83%');
  expect(wrapper.find('[aria-label="Widget period"]').exists()).toBe(false);
  await nextTick();
  expect(toValue(historyCalls[0]!.gainFrom)).toBe('2026-10-01');
  expect(toValue(historyCalls[0]!.includeCapital)).toBe(true);
  const modes = wrapper.get(
    kind === 'portfolio-comparison'
      ? '[aria-label="Portfolio comparison chart mode"]'
      : '[aria-label="Portfolio performance chart mode"]',
  );
  expect(modes.findAll('button').map((button) => button.text())).toEqual(['$', '+/-', '%']);
  expect(modes.element.closest('[data-testid]')?.getAttribute('data-testid')).toBe('widget-header-controls');
  expect(wrapper.find('[aria-label="Open Investments page"]').exists()).toBe(!fullPage);
  expect(
    wrapper.get('[data-testid="widget-header-bottom"]').find('[data-testid="investment-performance-summary"]').exists(),
  ).toBe(fullPage);
  expect(wrapper.find('[data-testid="settings"]').exists()).toBe(true);
  expect(wrapper.findComponent({ name: 'AnalyticsPanel' }).props('inlinePerformanceHeader')).toBe(true);
  await modes.get('[aria-label="Dollar gain / loss"]').trigger('click');
  expect(persist).toHaveBeenCalledWith({
    widgetId: 'performance-header',
    config: { unit: 'gains', series: undefined },
  });
  expect(wrapper.findComponent({ name: 'AnalyticsPanel' }).props('settings').unit).toBe('gains');
  expect(summary.text()).toContain('+$247.82');
  wrapper.unmount();
});

it('persists the 1D dashboard period from its header button', async () => {
  const period = ref({ from: new Date(2026, 9, 1), to: new Date(2026, 9, 31) });
  const widget = ref<DashboardWidgetConfig>({
    widgetId: 'investment-performance',
    instanceId: 'performance-period',
    colSpan: 2,
    config: { dashboardPeriod: '1M' },
  });
  const persist = vi.fn(async ({ config }) => {
    widget.value.config = { ...widget.value.config, ...config };
  });
  const wrapper = mount(InvestmentWidget, {
    global: {
      provide: {
        'dashboard-widget-config': widget,
        'dashboard-save-widget-config': persist,
        'dashboard-period': period,
      },
      stubs: { 'router-link': { template: '<a><slot/></a>' } },
    },
  });

  expect(toValue(historyCalls.at(-1)!.intraday)).toBe(false);
  const periodControls = wrapper.get('[aria-label="Investment period"]');
  await periodControls.findAll('button')[0]!.trigger('click');

  expect(persist).toHaveBeenCalledWith({
    widgetId: 'performance-period',
    config: { dashboardPeriod: '1D' },
  });
  expect(periodControls.findAll('button')[0]!.attributes('aria-pressed')).toBe('true');
  expect(toValue(historyCalls.at(-1)!.intraday)).toBe(true);
  wrapper.unmount();
});

it.each(['today', 'month'])(
  'ignores legacy %s overrides and follows both Dashboard range boundaries',
  async (dashboardPeriod) => {
    const period = ref({ from: new Date(2025, 8, 1), to: new Date(2025, 8, 30) });
    const persist = vi.fn();
    const mountKind = (kind: string) =>
      mount(InvestmentWidget, {
        global: {
          provide: {
            'dashboard-widget-config': ref({
              widgetId: 'investment-' + kind,
              colSpan: 2,
              config: { dashboardPeriod, dateRange: '1M', from: '2026-11-01', through: '2026-11-25', unit: 'gains' },
            }),
            'dashboard-period': period,
            'dashboard-save-widget-config': persist,
          },
          stubs: { 'router-link': { template: '<a><slot/></a>' } },
        },
      });
    const heatmap = mountKind('heatmap');
    const performance = mountKind('performance');
    const comparison = mountKind('portfolio-comparison');
    const heatmapRequest = queryCalls[0]!;
    const performanceRequest = historyCalls[1]!;
    const comparisonRequest = historyCalls[2]!;
    const settings = (wrapper: typeof heatmap) => wrapper.findComponent({ name: 'AnalyticsPanel' }).props('settings');
    expect(toValue(heatmapRequest.performanceFrom)).toBe('2025-09-01');
    expect(toValue(heatmapRequest.performanceThrough)).toBe('2025-09-30');
    expect(toValue(performanceRequest.gainFrom)).toBe('2025-09-01');
    expect(toValue(comparisonRequest.gainFrom)).toBe('2025-09-01');
    for (const wrapper of [heatmap, performance, comparison]) {
      expect(settings(wrapper)).toMatchObject({ dateRange: 'custom', from: '2025-09-01', through: '2025-09-30' });
      expect(wrapper.find('[aria-label="Widget period"]').exists()).toBe(false);
    }
    period.value = { from: new Date(2025, 8, 1), to: new Date(2025, 8, 15) };
    await nextTick();
    expect(toValue(heatmapRequest.performanceThrough)).toBe('2025-09-15');
    expect(settings(performance).through).toBe('2025-09-15');
    period.value = { from: new Date(2025, 9, 2), to: new Date(2025, 9, 12) };
    await nextTick();
    expect(toValue(heatmapRequest.performanceFrom)).toBe('2025-10-02');
    expect(toValue(heatmapRequest.performanceThrough)).toBe('2025-10-12');
    expect(toValue(performanceRequest.gainFrom)).toBe('2025-10-02');
    expect(toValue(comparisonRequest.gainFrom)).toBe('2025-10-02');
    performance.findComponent({ name: 'AnalyticsPanel' }).vm.$emit('settings-change', { dashboardPeriod: 'today' });
    await nextTick();
    expect(persist).not.toHaveBeenCalled();
    for (const wrapper of [heatmap, performance, comparison]) wrapper.unmount();
  },
);
