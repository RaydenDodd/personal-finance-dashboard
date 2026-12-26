import { loadCreditScores } from '@/api/credit-scores';
import type { CreditScoreObservation, CreditScoreSource } from '@bt/shared/types';
import { useQuery } from '@tanstack/vue-query';
import { computed, ref } from 'vue';

export const creditScoreSources = [
  {
    value: 'creditwise',
    label: 'Capital One CreditWise',
    model: 'FICO Score 8',
    bureau: 'TransUnion',
    url: 'https://www.capitalone.com/creditwise/',
  },
  {
    value: 'amex',
    label: 'Amex MyCredit Guide',
    model: 'FICO Score 8',
    bureau: 'Experian',
    url: 'https://www.americanexpress.com/us/credit-cards/features-benefits/free-credit-score/',
  },
  {
    value: 'wells-fargo',
    label: 'Wells Fargo Credit Close-Up',
    model: 'FICO Score 9',
    bureau: 'Experian',
    url: 'https://www.wellsfargo.com/financial-education/credit-management/check-credit-score/',
  },
] satisfies { value: CreditScoreSource; label: string; model: string; bureau: string; url: string }[];

const reports = { value: 'reports', label: 'Official reports' } as const;
export const scoreViews = [...creditScoreSources, reports];

export function useCreditScoreHistory({ userId }: { userId: () => number | undefined }) {
  const queryKey = computed(() => ['credit-score-history', userId()] as const);
  const query = useQuery({ queryKey, queryFn: loadCreditScores, enabled: () => userId() !== undefined });
  const selected = ref<CreditScoreSource>();
  const showingReports = ref(false);
  const providers = computed(() =>
    (query.data.value ?? []).filter((item): item is CreditScoreObservation => !('issuer' in item)),
  );
  const lenderScores = computed(() =>
    (query.data.value ?? [])
      .filter((item) => 'issuer' in item)
      .sort((a, b) => (b.scoreDate ?? b.date).localeCompare(a.scoreDate ?? a.date) || b.date.localeCompare(a.date)),
  );
  const activeSource = computed(
    () =>
      creditScoreSources.find(({ value }) => value === (selected.value ?? providers.value.at(-1)?.source)) ??
      creditScoreSources[0]!,
  );
  const history = computed(() => providers.value.filter(({ source }) => source === activeSource.value.value));
  const latest = computed(() => history.value.at(-1));
  const change = computed(() => {
    const previous = history.value.at(-2);
    return previous && latest.value ? latest.value.score - previous.score : undefined;
  });
  const view = computed<(typeof scoreViews)[number]>({
    get: () => (showingReports.value ? reports : activeSource.value),
    set: (next) => {
      if (!next) return;
      showingReports.value = next.value === 'reports';
      if (next.value !== 'reports') selected.value = next.value;
    },
  });
  return { ...query, queryKey, selected, activeSource, history, lenderScores, latest, change, view, showingReports };
}
