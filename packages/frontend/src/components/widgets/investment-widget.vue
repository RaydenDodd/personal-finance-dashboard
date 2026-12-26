<script setup lang="ts">
import { format, parseISO } from 'date-fns';
import { computeTrendPeriods } from './cash-flow-widget/helpers';
import { useIntersectionObserver, useResizeObserver } from '@vueuse/core';
import { useDashboardPeriod } from './composables/use-dashboard-period';
import { dashboardInvestmentRange } from './composables/dashboard-investment-range';
import { useModuleLayout } from './composables/use-module-layout';
import type { DashboardWidgetConfig } from '@/api/user-settings';
import { Button } from '@/components/lib/ui/button';
import { payrollToday } from '@/pages/income-management/payroll/date-range';
import { usesCustomPositionPeriod } from '@/components/investment-analytics/performers-model';
import { INVESTMENT_TIME_SERIES_WIDGETS, investmentRange } from '@/components/investment-analytics/date-range';
import AnalyticsPanel from '@/components/investment-analytics/analytics-panel.vue';
import PerformanceSummary from '@/components/investment-analytics/performance-summary.vue';
import { selectedPerformanceSummary } from '@/components/investment-analytics/performance-summary';
import { investmentSectionForWidget } from '@bt/shared/types/investment-analytics-read';
import { useInvestmentAnalytics } from '@/composable/data-queries/investment-analytics';
import { useInvestmentHistory } from '@/composable/data-queries/investment-history';
import { usePortfolios } from '@/composable/data-queries/portfolios';
import { ArrowUpRightIcon } from '@lucide/vue';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { computed, inject, onErrorCaptured, provide, ref, unref, watch, type Ref } from 'vue';
import ErrorState from './components/error-state.vue';
import LoadingState from './components/loading-state.vue';
import WidgetWrapper from './components/widget-wrapper.vue';
import InvestmentWidgetSettings from './investment-widget-settings.vue';
import { INVESTMENT_WIDGET_DEFINITIONS, investmentWidgetKind, investmentWidgetSettings } from './investment-widgets';

const { dashboardRange } = useDashboardPeriod();
const { bounded } = useModuleLayout();
const widget = inject<Ref<DashboardWidgetConfig>>('dashboard-widget-config')!;
const persist =
  inject<(args: { widgetId: string; config: Record<string, unknown> }) => Promise<unknown>>(
    'dashboard-save-widget-config',
  );
const kind = computed(() => investmentWidgetKind(widget.value.widgetId) ?? 'overview');
const hasDashboardPresets = computed(
  () => Boolean(dashboardRange.value) && ['performance', 'heatmap'].includes(kind.value),
);
const dashboardPreset = computed(
  () => optimisticSettings.value.dashboardPeriod ?? widget.value.config?.dashboardPeriod ?? '1M',
);
const effectiveDashboardRange = computed(() =>
  dashboardRange.value && hasDashboardPresets.value
    ? dashboardInvestmentRange(dashboardRange.value, dashboardPreset.value, payrollToday())
    : dashboardRange.value,
);
const inlinePerformanceHeader = computed(() => ['performance', 'portfolio-comparison'].includes(kind.value));
const chartModes = [
  { value: 'dollars', label: '$', title: 'Account value' },
  { value: 'gains', label: '+/-', title: 'Dollar gain / loss' },
  { value: 'percent', label: '%', title: 'Percentage return' },
] as const;
const definition = computed(() => INVESTMENT_WIDGET_DEFINITIONS[widget.value.widgetId]);
const defaultCurrentDay = inject<Ref<boolean> | boolean>('investment-default-current-day', false);
const optimisticSettings = ref<Record<string, unknown>>(
  unref(defaultCurrentDay) && ['performance', 'heatmap'].includes(kind.value)
    ? {
        dateRange: '1D',
        from: payrollToday(),
        through: payrollToday(),
        colorBy: 'daily',
      }
    : {},
);
const pageSettings = inject<Ref<Record<string, unknown>> | null>('investment-page-settings', null);
const fullPage = inject('investment-full-page', false);
const pagePeriodShortcuts = computed(
  () =>
    fullPage && [...INVESTMENT_TIME_SERIES_WIDGETS, 'heatmap', 'performers', 'dividend-calendar'].includes(kind.value),
);
const periodShortcutsTarget = ref<HTMLElement | null>(null);
provide('investment-period-shortcuts', periodShortcutsTarget);
const performanceModesTarget = ref<HTMLElement | null>(null);
const bodyRef = ref<InstanceType<typeof ScrollArea> | HTMLDivElement | null>(null);
const overlapVisible = ref(false);
const overlapObserver = useIntersectionObserver(
  bodyRef,
  ([entry]) => {
    if (!entry?.isIntersecting) return;
    overlapVisible.value = true;
    overlapObserver.stop();
  },
  { immediate: fullPage && kind.value === 'overlap', rootMargin: '160px' },
);
const chartEnabled = computed(
  () => !fullPage || kind.value !== 'overlap' || !overlapObserver.isSupported.value || overlapVisible.value,
);
const chartError = ref(false);
onErrorCaptured((error, _instance, info) => {
  chartError.value = true;
  console.error('Investment widget rendering failed', { kind: kind.value, info, error });
  return false;
});
const availableHeight = ref(0);
useResizeObserver(bodyRef, (entries) => {
  if (bounded.value) availableHeight.value = entries[0]?.contentRect.height ?? 0;
});
provide(
  'investment-chart-height',
  computed(() => {
    if (bounded.value && availableHeight.value > 100)
      return Math.max(
        140,
        availableHeight.value -
          (kind.value === 'heatmap'
            ? 80
            : kind.value === 'risk' || kind.value === 'contributions'
              ? 160
              : kind.value === 'performance'
                ? inlinePerformanceHeader.value
                  ? 24
                  : 48
                : 46),
      );
    const base = kind.value === 'heatmap' ? (fullPage ? 380 : 340) : fullPage ? 288 : 208;
    return base + Math.max(0, (fullPage || bounded.value ? (widget.value.rowSpan ?? 1) : 1) - 1) * 180;
  }),
);
const settings = computed(() =>
  investmentWidgetSettings(kind.value, {
    ...pageSettings?.value,
    ...widget.value.config,
    ...optimisticSettings.value,
    ...(dashboardRange.value
      ? {
          // Ignore legacy 1D/1M widget overrides whenever the Dashboard owns the range.
          dashboardPeriod: undefined,
          dateRange: 'custom',
          from: ['contributions', 'dividends'].includes(kind.value)
            ? format(
                computeTrendPeriods({
                  from: parseISO(dashboardRange.value.from),
                  to: parseISO(dashboardRange.value.through),
                })[0].from,
                'yyyy-MM-dd',
              )
            : effectiveDashboardRange.value!.from,
          through: effectiveDashboardRange.value!.through,
          aggregation: 'monthly',
          colorBy: 'custom',
          performerPeriod: 'custom',
        }
      : {}),
    ...(kind.value === 'performance'
      ? {
          portfolioIds: [],
          breakdown: 'combined',
          ...(dashboardRange.value ? { series: undefined } : {}),
        }
      : {}),
  }),
);
const { data: portfolios } = usePortfolios();
const portfolioIds = computed(() => {
  const requested = settings.value.portfolioIds;
  if (!requested.length || !portfolios.value) return requested;
  const available = new Set<string>(portfolios.value.map((p) => p.id));
  return requested.filter((id) => available.has(id));
});
// An empty API scope means every portfolio. Never broaden a saved selection if its last account was hidden.
const unavailableSelection = computed(
  () => settings.value.portfolioIds.length > 0 && portfolios.value != null && !portfolioIds.value.length,
);
// A previous render error must not block a new portfolio or date range.
watch(
  [
    () => portfolioIds.value.join(','),
    () => settings.value.dateRange,
    () => settings.value.from,
    () => settings.value.through,
    () => settings.value.unit,
  ],
  () => {
    chartError.value = false;
  },
);
const sharedBenchmarks = inject<Ref<string[]> | null>('investment-shared-benchmarks', null);
const benchmarks = computed(
  () => sharedBenchmarks?.value ?? (kind.value === 'benchmark' ? settings.value.benchmarks : []),
);
const positionPeriod = computed(() =>
  kind.value === 'heatmap'
    ? String(settings.value.colorBy ?? 'daily')
    : String(settings.value.performerPeriod ?? 'daily'),
);
const performanceFrom = computed(() =>
  ['heatmap', 'performers'].includes(kind.value) &&
  !(kind.value === 'heatmap' && settings.value.holdingsMode === 'underlying') &&
  usesCustomPositionPeriod(settings.value, positionPeriod.value)
    ? String(settings.value.from)
    : undefined,
);
const performanceThrough = computed(() =>
  performanceFrom.value && settings.value.through
    ? [String(settings.value.through), payrollToday()].sort()[0]
    : undefined,
);
const focusedHistory = computed(() => ['performance', 'value-capital', 'portfolio-comparison'].includes(kind.value));
const broad = useInvestmentAnalytics({
  portfolioIds,
  benchmarks: () => (kind.value === 'benchmark' ? benchmarks.value : []),
  performanceFrom: () => (['heatmap', 'performers'].includes(kind.value) ? performanceFrom.value : undefined),
  performanceThrough: () => (['heatmap', 'performers'].includes(kind.value) ? performanceThrough.value : undefined),
  section: () =>
    kind.value === 'heatmap' && settings.value.holdingsMode === 'underlying'
      ? 'exposure'
      : investmentSectionForWidget(kind.value),
  enabled: () => !unavailableSelection.value && !focusedHistory.value && chartEnabled.value,
});
const narrow = useInvestmentHistory({
  portfolioIds,
  enabled: () => !unavailableSelection.value && (focusedHistory.value || kind.value === 'benchmark'),
  // The performance widget shows both gain and return even when the chart
  // itself displays account value in dollars.
  includeCapital: () => inlinePerformanceHeader.value || ['value-capital', 'benchmark'].includes(kind.value),
  gainFrom: () => {
    const range = investmentRange(settings.value, '1900-01-01');
    const short = Date.parse(payrollToday()) - Date.parse(range.from) <= 7 * 86400000;
    const needsPeriodReturns = inlinePerformanceHeader.value || kind.value === 'benchmark';
    return needsPeriodReturns || short ? range.from : undefined;
  },
  includeEvents: () => Boolean(settings.value.showEvents),
  // Benchmarks use end-of-day closes, including on the 1D view.
  intraday: () =>
    kind.value === 'benchmark' ? false : hasDashboardPresets.value ? dashboardPreset.value === '1D' : undefined,
});
const data = computed(() =>
  unavailableSelection.value
    ? undefined
    : focusedHistory.value
      ? narrow.data.value
      : kind.value === 'benchmark' && broad.data.value && narrow.data.value?.accountHistory
        ? {
            ...broad.data.value,
            accountHistory: narrow.data.value.accountHistory,
          }
        : broad.data.value,
);
const summary = computed(() =>
  selectedPerformanceSummary(
    data.value?.accountHistory,
    investmentRange(settings.value, data.value?.coverage?.historyStart ?? '1900-01-01'),
  ),
);
const isPending = computed(() => (focusedHistory.value ? narrow.isPending.value : broad.isPending.value));
const isFetching = computed(() => (focusedHistory.value ? narrow.isFetching.value : broad.isFetching.value));
const error = computed(() => (focusedHistory.value ? narrow.error.value : broad.error.value));
const refetch = () => (focusedHistory.value ? narrow.refetch() : broad.refetch());
const settingsOpen = ref(false);
const saving = ref(false);
const saveError = ref('');
const pageByKind: Record<string, string> = {
  performance: 'performance',
  'value-capital': 'performance',
  benchmark: 'performance',
  holdings: 'holdings',
  performers: 'holdings',
  dividends: 'dividends',
  'dividend-calendar': 'dividends',
  allocation: 'allocation',
  'allocation-underlying': 'allocation',
  heatmap: 'allocation',
  exposure: 'allocation',
  sector: 'allocation',
  geography: 'allocation',
  overlap: 'allocation',
  'portfolio-comparison': 'performance',
};
const page = computed(() => pageByKind[kind.value] ?? 'overview');

let queuedSettings: Record<string, unknown> | null = null;
let closeAfterSave = false;
const saveSettings = async (patch: Record<string, unknown>, close = false, saveDashboardPreset = false) => {
  if (!persist) return;
  if (dashboardRange.value) {
    patch = Object.fromEntries(
      Object.entries(patch).filter(([key]) => {
        if (['dateRange', 'from', 'through', 'colorBy', 'performerPeriod'].includes(key)) return false;
        return key !== 'dashboardPeriod' || saveDashboardPreset;
      }),
    );
    if (!Object.keys(patch).length) return;
  }
  // Keep rapid period/legend changes visible while the preceding save is in flight.
  // The next request contains the latest value of every queued setting.
  optimisticSettings.value = { ...optimisticSettings.value, ...patch };
  queuedSettings = { ...queuedSettings, ...patch };
  closeAfterSave ||= close;
  if (saving.value) return;
  saving.value = true;
  saveError.value = '';
  try {
    while (queuedSettings) {
      const next = queuedSettings;
      queuedSettings = null;
      try {
        await persist({
          widgetId: widget.value.id ?? widget.value.instanceId ?? widget.value.widgetId,
          config: next,
        });
        for (const [key, value] of Object.entries(next)) {
          if (JSON.stringify(optimisticSettings.value[key]) === JSON.stringify(value))
            delete optimisticSettings.value[key];
        }
      } catch {
        // Retain failed and subsequent changes for the next explicit retry.
        queuedSettings = { ...next, ...(queuedSettings ?? {}) };
        saveError.value = 'Settings could not be saved. Try again.';
        return;
      }
    }
    if (closeAfterSave) settingsOpen.value = false;
    closeAfterSave = false;
  } finally {
    saving.value = false;
  }
};
</script>

<template>
  <WidgetWrapper
    :is-fetching="!unavailableSelection && (isFetching || isPending)"
    :mobile-stack-header="hasDashboardPresets || pagePeriodShortcuts"
    :align-controls-right="inlinePerformanceHeader && !fullPage"
    :controls-class="pagePeriodShortcuts ? '@3xl/widget:flex-1' : undefined"
    :header-class="inlinePerformanceHeader ? 'sm:pt-3 sm:pb-2' : undefined"
    :data-investment-widget="kind"
  >
    <template #title
      >{{ definition?.name ?? 'Investment analytics'
      }}<span
        v-if="
          dashboardRange &&
          [
            'allocation',
            'allocation-underlying',
            'sector',
            'geography',
            'holdings',
            'exposure',
            'concentration',
            'gains',
            'overlap',
            'overview',
            'health',
          ].includes(kind)
        "
        class="text-muted-foreground text-xs font-normal"
      >
        &middot; current</span
      ></template
    >
    <template #controls>
      <div v-if="pagePeriodShortcuts" ref="periodShortcutsTarget" class="min-w-0 empty:hidden @3xl/widget:flex-1" />
      <div v-if="inlinePerformanceHeader && fullPage" ref="performanceModesTarget" class="empty:hidden" />
      <div
        v-if="hasDashboardPresets"
        class="bg-muted/60 inline-flex shrink-0 gap-0.5 rounded-lg p-0.5"
        role="group"
        aria-label="Investment period"
        data-chart-controls
        data-chart-period-controls
      >
        <Button
          v-for="period in ['1D', '1M']"
          :key="period"
          size="sm"
          class="px-2 text-xs"
          :variant="dashboardPreset === period ? 'secondary' : 'ghost'"
          :aria-pressed="dashboardPreset === period"
          @click="saveSettings({ dashboardPeriod: period }, false, true)"
          >{{ period }}</Button
        >
      </div>
      <Teleport
        v-if="inlinePerformanceHeader && (!fullPage || performanceModesTarget)"
        :to="performanceModesTarget"
        :disabled="!fullPage"
      >
        <div
          class="bg-muted/60 inline-flex shrink-0 gap-0.5 rounded-lg p-0.5"
          role="group"
          :aria-label="
            kind === 'portfolio-comparison' ? 'Portfolio comparison chart mode' : 'Portfolio performance chart mode'
          "
          data-chart-controls
        >
          <Button
            v-for="mode in chartModes"
            :key="mode.value"
            size="icon-sm"
            class="font-semibold tabular-nums"
            :aria-label="mode.title"
            :title="mode.title"
            :variant="settings.unit === mode.value ? 'secondary' : 'ghost'"
            :aria-pressed="settings.unit === mode.value"
            @click="saveSettings({ unit: mode.value, series: undefined })"
            >{{ mode.label }}</Button
          >
        </div>
      </Teleport>
    </template>
    <template #action>
      <Button v-if="!fullPage" as-child variant="ghost" size="icon-sm" aria-label="Open Investments page"
        ><router-link :to="`/finances/investments/${page}`"
          ><ArrowUpRightIcon class="text-muted-foreground size-4" /></router-link
      ></Button>
      <InvestmentWidgetSettings
        v-model:open="settingsOpen"
        :kind="kind"
        :settings="settings"
        :portfolios="portfolios ?? []"
        :saving="saving"
        :save-error="saveError"
        @save="saveSettings($event, true)"
      />
    </template>
    <template #header-bottom>
      <PerformanceSummary
        v-if="inlinePerformanceHeader && fullPage && !unavailableSelection"
        :summary="summary"
        :currency="data?.currencyCode ?? 'USD'"
        :loading="isFetching || isPending"
      />
    </template>
    <div
      v-if="inlinePerformanceHeader && !fullPage && !unavailableSelection"
      class="mb-2 flex min-w-0 items-center gap-x-3"
    >
      <PerformanceSummary
        :summary="summary"
        :currency="data?.currencyCode ?? 'USD'"
        :loading="isFetching || isPending"
      />
    </div>
    <component
      ref="bodyRef"
      :is="bounded ? ScrollArea : 'div'"
      :class="bounded ? 'min-h-0 min-w-0 flex-1' : 'min-w-0'"
      viewport-class="pr-2 overscroll-y-auto [&>div]:!block"
      :data-investment-instance="widget.id ?? widget.instanceId ?? widget.widgetId"
    >
      <p v-if="unavailableSelection" class="text-muted-foreground p-4 text-sm">
        Choose a visible portfolio in widget settings.
      </p>
      <ErrorState v-else-if="chartError" message="This chart could not be displayed." @retry="chartError = false" />
      <LoadingState v-else-if="isPending && !data" />
      <ErrorState v-else-if="error && !data" message="Investment analytics could not be loaded." @retry="refetch()" />
      <AnalyticsPanel
        v-else-if="data"
        :analytics="data"
        :kind="kind"
        :settings="settings"
        :compact="!fullPage"
        :inline-performance-header="inlinePerformanceHeader"
        @settings-change="saveSettings($event)"
      />
      <p v-else class="text-muted-foreground p-4 text-sm">
        Investment analytics are unavailable. Check your portfolio records and data sources in Investments.
      </p>
      <p v-if="saveError && !settingsOpen" class="text-destructive mt-2 text-xs" role="alert">
        {{ saveError }}
      </p>
    </component>
  </WidgetWrapper>
</template>
