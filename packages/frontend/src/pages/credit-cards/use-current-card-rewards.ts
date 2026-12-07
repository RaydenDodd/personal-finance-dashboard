import { summarizeRewards } from '@bt/shared/credit-cards/rewards';
import { format, startOfYear } from 'date-fns';
import { computed } from 'vue';

import { useCreditCardWallet } from './use-credit-card-wallet';

export function useCurrentCardRewards({ enabled = () => true }: { enabled?: () => boolean } = {}) {
  const { cards, categoriesMap, categoriesFetched, isAccountsFetched, isAccountsError, useRewardTransactions } =
    useCreditCardWallet();
  const today = new Date();
  const start = startOfYear(today);
  const date = format(today, 'yyyy-MM-dd');
  const modeledCards = computed(() => cards.value.filter(({ rewardsModeled }) => rewardsModeled));
  const { data, isPending, isError, refetch } = useRewardTransactions({
    period: () => ({ from: start, to: today }),
    enabled: () => modeledCards.value.length > 0 && enabled(),
  });
  const loading = computed(
    () =>
      !isAccountsFetched.value ||
      (modeledCards.value.length > 0 && enabled() && (!categoriesFetched.value || isPending.value)),
  );
  const failed = computed(() => isAccountsError.value || (enabled() && isError.value));
  const usage = computed(
    () =>
      summarizeRewards({
        cards: modeledCards.value,
        transactions: data.value ?? [],
        categoryName: (id) => categoriesMap.value[id]?.name,
        from: format(start, 'yyyy-MM-dd'),
        to: date,
      }).usage,
  );

  return { modeledCards, loading, failed, usage, date, refetch };
}
