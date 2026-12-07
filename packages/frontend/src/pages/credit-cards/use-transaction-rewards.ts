import { loadTransactions } from '@/api/transactions';
import { VUE_QUERY_GLOBAL_PREFIXES } from '@/common/const/vue-query';
import type { FiltersStruct } from '@/components/records-filters/const';
import { buildFilterParams } from '@/components/records-filters/transactions-with-filters';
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

import { type TransactionReward, summarizeRewards } from './rewards';
import { type RewardSort, sortRewardTransactions, transactionRewardsKey } from './transaction-reward-display';
import { useCreditCardWallet } from './use-credit-card-wallet';

export function useTransactionRewards({
  visibleRows,
  filters,
  sort,
}: {
  visibleRows: ComputedRef<TransactionModel[]>;
  filters: Ref<FiltersStruct>;
  sort: Ref<RewardSort>;
}) {
  const wallet = useCreditCardWallet();
  const modeledCardIds = computed(
    () => new Set<string>(wallet.cards.value.filter((card) => card.rewardsModeled).map(({ id }) => id)),
  );
  const sortFilters = computed(() => {
    const params = buildFilterParams({ filter: filters.value });
    return {
      ...params,
      accountIds: params.accountIds?.filter((id) => modeledCardIds.value.has(id)) ?? [...modeledCardIds.value],
    };
  });
  const canSort = computed(() =>
    Boolean(
      sort.value &&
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
          sortBy: TRANSACTION_SORT_FIELD.time,
          order: SORT_DIRECTIONS.desc,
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
    const rows = sort.value ? (canSort.value ? (matchingPurchases.data.value ?? []) : []) : visibleRows.value;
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

  const sortedRows = computed(() =>
    !sort.value || !canSort.value
      ? []
      : sortRewardTransactions({
          rows: matchingPurchases.data.value ?? [],
          rewards: rewards.value,
          sort: sort.value,
        }),
  );
  return {
    hasRewardCards: computed(() => modeledCardIds.value.size > 0),
    sortedRows,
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
