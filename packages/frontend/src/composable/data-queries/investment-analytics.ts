import { getInvestmentAnalyticsReadModel } from '@/api/investment-analytics';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import type { InvestmentAnalyticsSection } from '@bt/shared/types/investment-analytics-read';
import { usEquityMarketOpen } from '@bt/shared/types/investment-market';
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, markRaw, toValue, type MaybeRefOrGetter } from 'vue';

/** All page and widget instances share the same cached request for each selection. */
export function useInvestmentAnalytics({
  portfolioIds = [],
  benchmarks = [],
  enabled = true,
  performanceFrom,
  performanceThrough,
  section = 'all',
}: {
  portfolioIds?: MaybeRefOrGetter<string[]>;
  benchmarks?: MaybeRefOrGetter<string[]>;
  enabled?: MaybeRefOrGetter<boolean>;
  performanceFrom?: MaybeRefOrGetter<string | undefined>;
  performanceThrough?: MaybeRefOrGetter<string | undefined>;
  section?: MaybeRefOrGetter<InvestmentAnalyticsSection>;
} = {}) {
  const client = useQueryClient();
  const { data: userSettings } = useUserSettings();
  const selection = computed(() => ({
    portfolioIds: [...toValue(portfolioIds)].sort(),
    benchmarks: [...toValue(benchmarks)].sort(),
    performanceFrom: toValue(performanceFrom),
    performanceThrough: toValue(performanceThrough),
    section: toValue(section),
  }));
  const query = useQuery({
    queryKey: computed(() => [
      'investment-analytics',
      selection.value,
      [...(userSettings.value?.effectiveHiddenPortfolioIds ?? userSettings.value?.ui?.hiddenPortfolioIds ?? [])].sort(),
    ]),
    queryFn: async ({ queryKey, signal }) => {
      const previous = client.getQueryData<Awaited<ReturnType<typeof getInvestmentAnalyticsReadModel>>>(queryKey);
      const request = queryKey[1] as typeof selection.value;
      const next = await getInvestmentAnalyticsReadModel({
        ...request,
        signal,
        knownBuiltAt: previous?.analytics ? (previous.status.builtAt ?? undefined) : undefined,
      });
      if (next.unchanged && previous?.analytics) return { ...next, analytics: previous.analytics };
      if (next.analytics) markRaw(next.analytics);
      return next;
    },
    // Reuse a published snapshot by version instead of recursively comparing thousands of constituents.
    structuralSharing: false,
    select: (response) => response.analytics ?? undefined,
    enabled: computed(() => toValue(enabled)),
    staleTime: 5 * 60 * 1000,
    retry: false,
    refetchInterval: ({ state }) => {
      if (state.status === 'error' || state.data?.status.state === 'retrying') return 30000;
      if (!state.data?.analytics) return 5000;
      if (state.data.status.state === 'stale') return 30000;
      return usEquityMarketOpen() ? 60000 : 120000;
    },
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
  });
  return { ...query, isPending: computed(() => query.isPending.value || (!query.isError.value && !query.data.value)) };
}
