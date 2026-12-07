import { loadTransactions } from '@/api/transactions';
import { VUE_QUERY_GLOBAL_PREFIXES } from '@/common/const/vue-query';
import type { FiltersStruct } from '@/components/records-filters/const';
import { buildFilterParams } from '@/components/records-filters/transactions-with-filters';
import { type TableSorting } from '@/components/transactions-table/columns';
import { type TransactionReward, summarizeRewards } from '@bt/shared/credit-cards/rewards';
import {
  SORT_DIRECTIONS,
  TRANSACTION_SORT_FIELD,
  TRANSACTION_TYPES,
  type RecordId,
  type TransactionModel,
} from '@bt/shared/types';
import { useQuery } from '@tanstack/vue-query';
import { endOfDay, endOfYear, format, startOfYear } from 'date-fns';
import { computed, provide, type ComputedRef, type Ref } from 'vue';

import {
  type RewardFilters,
  type RewardSort,
  matchingRewardRows,
  sortRewardTransactions,
  transactionRewardsKey,
} from './transaction-reward-display';
import { useCreditCardWallet } from './use-credit-card-wallet';

export function useTransactionRewards({
  visibleRows,
  filters,
  sort,
  sorting,
  rewardFilters,
}: {
  visibleRows: ComputedRef<TransactionModel[]>;
  filters: Ref<FiltersStruct>;
  sort: Ref<RewardSort>;
  sorting: Ref<TableSorting>;
  rewardFilters: Ref<RewardFilters>;
}) {
  const wallet = useCreditCardWallet();
  const modeledCardIds = computed(
    () => new Set<string>(wallet.cards.value.filter((card) => card.rewardsModeled).map(({ id }) => id)),
  );
  const rewardViewActive = computed(() => Boolean(sort.value) || Object.keys(rewardFilters.value).length > 0);
  const sortFilters = computed(() => {
    const params = buildFilterParams({ filter: filters.value });
    return {
      ...params,
      accountIds: params.accountIds?.filter((id) => modeledCardIds.value.has(id)) ?? [...modeledCardIds.value],
      // Fetch in the stored transaction order when the reward filter is the only extra constraint.
      ...(sort.value ? { sortBy: TRANSACTION_SORT_FIELD.time, order: SORT_DIRECTIONS.desc } : sorting.value),
    };
  });
  const canSort = computed(() =>
    Boolean(
      rewardViewActive.value &&
      sortFilters.value.accountIds.length &&
      sortFilters.value.isPlanned !== true &&
      (!sortFilters.value.transactionType || sortFilters.value.transactionType === TRANSACTION_TYPES.expense),
    ),
  );
  const matchingPurchases = useQuery({
    queryKey: computed(() => [VUE_QUERY_GLOBAL_PREFIXES.transactionChange, 'reward-sort', sortFilters.value] as const),
    enabled: canSort,
    staleTime: 60_000,
    queryFn: async ({ signal, queryKey: [, , params] }) => {
      const rows: TransactionModel[] = [];
      const limit = 500;
      for (let offset = 0; ; offset += limit) {
        signal.throwIfAborted();
        const page = await loadTransactions({
          ...params,
          transactionType: TRANSACTION_TYPES.expense,
          isPlanned: false,
          offset,
          limit,
        });
        rows.push(...page);
        if (page.length < limit) return rows;
      }
    },
  });

  const period = computed<{ from: Date; to: Date } | undefined>((previous) => {
    const now = new Date();
    let earliest = Infinity;
    let latest = -Infinity;
    const rows = rewardViewActive.value
      ? canSort.value
        ? (matchingPurchases.data.value ?? [])
        : []
      : visibleRows.value;
    for (const row of rows) {
      if (
        !modeledCardIds.value.has(row.accountId) ||
        row.isPlanned ||
        row.isPending ||
        row.transactionType !== TRANSACTION_TYPES.expense
      )
        continue;
      const time = +new Date(row.time);
      earliest = Math.min(earliest, time);
      latest = Math.max(latest, time);
    }
    if (!Number.isFinite(earliest) || earliest > +now) return undefined;
    const from = startOfYear(earliest);
    const to = new Date(Math.min(+endOfYear(latest), +endOfDay(now)));
    if (previous && +previous.from === +from && +previous.to === +to) return previous;
    return { from, to };
  });
  const history = wallet.useRewardTransactions({
    period: () => period.value ?? { from: new Date(0), to: new Date(0) },
    enabled: () => Boolean(period.value),
  });
  const rewards = computed(() => {
    if (!period.value || !history.data.value || !wallet.categoriesFetched.value)
      return new Map<RecordId, TransactionReward>();
    return summarizeRewards({
      transactions: history.data.value,
      cards: wallet.cards.value.filter((card) => card.rewardsModeled),
      categoryName: (id) => wallet.categoriesMap.value[id]?.name,
      from: format(period.value.from, 'yyyy-MM-dd'),
      to: format(period.value.to, 'yyyy-MM-dd'),
      includeTransactionRewards: true,
    }).byTransaction;
  });
  provide(transactionRewardsKey, rewards);

  const sortedRows = computed(() => {
    if (!canSort.value) return [];
    const rows = matchingRewardRows({
      rows: matchingPurchases.data.value ?? [],
      rewards: rewards.value,
      filters: rewardFilters.value,
    });
    return sort.value ? sortRewardTransactions({ rows, rewards: rewards.value, sort: sort.value }) : rows;
  });
  return {
    hasRewardCards: computed(() => modeledCardIds.value.size > 0),
    sortedRows,
    rewardViewActive,
    isLoadingSort: computed(
      () =>
        canSort.value &&
        (matchingPurchases.isPending.value ||
          (Boolean(period.value) && (history.isPending.value || !wallet.categoriesFetched.value))),
    ),
    isSortError: computed(
      () => canSort.value && (matchingPurchases.isError.value || (Boolean(period.value) && history.isError.value)),
    ),
  };
}
