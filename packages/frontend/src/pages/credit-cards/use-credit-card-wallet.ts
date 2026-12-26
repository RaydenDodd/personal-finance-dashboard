import { loadTransactions } from '@/api/transactions';
import { VUE_QUERY_GLOBAL_PREFIXES } from '@/common/const/vue-query';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import type { Period } from '@/composable/use-period-navigation';
import { useAccountsStore, useCategoriesStore, useUserStore } from '@/stores';
import { computeCreditUsed, getCreditBalanceMode } from '@bt/shared/credit-cards/credit-balance';
import { type CardPreferences, isOwnedCreditCard } from '@bt/shared/credit-cards/rewards';
import { resolveRewardCard } from '@bt/shared/credit-cards/wallet';
import { SORT_DIRECTIONS, TRANSACTION_SORT_FIELD, type TransactionModel } from '@bt/shared/types';
import { useQuery } from '@tanstack/vue-query';
import { useStorage } from '@vueuse/core';
import { endOfDay } from 'date-fns';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';

export function useCreditCardWallet() {
  const { activeAccounts, isAccountsFetched, isAccountsError } = storeToRefs(useAccountsStore());
  const { categoriesMap, isFetched: categoriesFetched } = storeToRefs(useCategoriesStore());
  const { user } = storeToRefs(useUserStore());
  const { data: settings, patch, isPatching } = useUserSettings();
  const storageKey = computed(() => `credit-card-wallet:${user.value?.id ?? 'signed-out'}`);
  const preferences = useStorage<Record<string, CardPreferences>>(storageKey, {});
  const cards = computed(() =>
    activeAccounts.value
      .filter((account) => isOwnedCreditCard({ account, userId: user.value?.id }))
      .map((account) => {
        const { simpleFin, ...balanceMode } = getCreditBalanceMode({
          account,
          includeCreditLimit: Boolean(settings.value?.includeCreditLimitInStats),
        });
        return {
          ...resolveRewardCard({
            account,
            settings: settings.value,
            legacyPreferences: preferences.value[account.id],
            productHint: account.id === import.meta.env.VITE_ALTITUDE_GO_ACCOUNT_ID ? 'altitudeGo' : undefined,
          }),
          account,
          simpleFin,
          debt: computeCreditUsed({
            ...balanceMode,
            balance: account.currentBalance,
            creditLimit: account.creditLimit,
          }),
          refDebt: computeCreditUsed({
            ...balanceMode,
            balance: account.refCurrentBalance,
            creditLimit: account.refCreditLimit,
          }),
        };
      }),
  );
  const accountIds = computed(() => cards.value.map(({ id }) => id).sort());
  function useRewardTransactions({ period, enabled }: { period: () => Period; enabled: () => boolean }) {
    return useQuery({
      queryKey: computed(() => {
        const { from, to } = period();
        return [
          VUE_QUERY_GLOBAL_PREFIXES.transactionChange,
          'credit-card-purchases',
          user.value?.id,
          accountIds.value,
          from.toISOString(),
          endOfDay(to).toISOString(),
        ] as const;
      }),
      enabled: computed(() => accountIds.value.length > 0 && enabled()),
      staleTime: 60_000,
      queryFn: async ({ signal, queryKey: [, , , ids, from, to] }) => {
        const rows: TransactionModel[] = [];
        const limit = 500;
        for (let offset = 0; ; offset += limit) {
          signal.throwIfAborted();
          const page = await loadTransactions({
            accountIds: ids,
            from,
            to,
            limit,
            offset,
            isPlanned: false,
            includeRefundedAmount: true,
            excludeTransfer: true,
            excludeBalanceAdjustments: true,
            sortBy: TRANSACTION_SORT_FIELD.time,
            order: SORT_DIRECTIONS.asc,
          });
          rows.push(...page);
          if (page.length < limit) return rows;
        }
      },
    });
  }

  return {
    cards,
    accountIds,
    settings,
    setCapConfirmation: (key: string, confirmed: boolean) =>
      patch({ creditCardCapConfirmations: { [key]: confirmed ? new Date().toISOString() : null } }),
    isPatchingCapConfirmation: isPatching,
    setCardPreferences: (id: string, change: CardPreferences) => patch({ creditCardPreferences: { [id]: change } }),
    syncLegacyPreferences: () => {
      if (!settings.value) return;
      const unsaved = Object.fromEntries(
        cards.value.flatMap(({ id }) => {
          const local = preferences.value[id];
          return local && !settings.value?.creditCardPreferences?.[id] ? [[id, local] as const] : [];
        }),
      );
      if (Object.keys(unsaved).length) patch({ creditCardPreferences: unsaved });
    },
    categoriesMap,
    categoriesFetched,
    isAccountsFetched,
    isAccountsError,
    useRewardTransactions,
  };
}
