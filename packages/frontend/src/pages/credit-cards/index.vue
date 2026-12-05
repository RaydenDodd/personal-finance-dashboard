<script setup lang="ts">
import { loadTransactions } from '@/api/transactions';
import { VUE_QUERY_GLOBAL_PREFIXES } from '@/common/const/vue-query';
import { computeCreditUsed } from '@/common/utils/account-balance';
import PageWrapper from '@/components/common/page-wrapper.vue';
import { Button } from '@/components/lib/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/lib/ui/card';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { useFormatCurrency } from '@/composable/formatters';
import type { Period } from '@/composable/use-period-navigation';
import { cn } from '@/lib/utils';
import PeriodSelector from '@/pages/analytics/subpages/cash-flow/components/period-selector.vue';
import { ROUTES_NAMES } from '@/routes/constants';
import { useAccountsStore, useCategoriesStore, useUserStore } from '@/stores';
import {
  ACCOUNT_TYPES,
  BANK_PROVIDER_TYPE,
  SORT_DIRECTIONS,
  TRANSACTION_SORT_FIELD,
  TRANSACTION_TYPES,
  type TransactionModel,
} from '@bt/shared/types';
import {
  ArrowDownLeftIcon,
  ArrowDownRightIcon,
  ArrowUpRightIcon,
  BarChart3Icon,
  ChevronRightIcon,
  CreditCardIcon,
  ExternalLinkIcon,
  GlobeIcon,
  LayersIcon,
  PercentIcon,
  ScanLineIcon,
  SparklesIcon,
  TargetIcon,
  WalletIcon,
  ZapIcon,
} from '@lucide/vue';
import { useQuery } from '@tanstack/vue-query';
import { useStorage } from '@vueuse/core';
import { endOfDay, endOfQuarter, endOfYear, format, isSameDay, min, startOfQuarter, startOfYear } from 'date-fns';
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';

import {
  type CardProduct,
  type ProductId,
  type PurchaseCategory,
  cardProducts,
  identifyProduct,
  purchaseCategories,
} from './card-catalog';
import CreditScoreHistory from './components/credit-score-history.vue';
import DiscoverCalendarEditor from './components/discover-calendar-editor.vue';
import { discoverQuarterRules } from './discover-calendar';
import {
  type CardPreferences,
  categoryLabel,
  estimatePurchase,
  getPointRedemption,
  getRewardCapProgress,
  getRewardCategorySpending,
  isOwnedCreditCard,
  pointValueInDollars,
  summarizeRewards,
} from './rewards';

const controlClass = 'border-input bg-background min-h-9 rounded-md border px-3 py-1.5 text-sm';
const router = useRouter();
const { activeAccounts, isAccountsFetched, isAccountsError } = storeToRefs(useAccountsStore());
const { categoriesMap, isFetched: categoriesFetched } = storeToRefs(useCategoriesStore());
const { user, isDemo } = storeToRefs(useUserStore());
const { data: settings } = useUserSettings();
const { formatBaseCurrency, formatAmountByCurrencyCode } = useFormatCurrency();
const storageKey = computed(() => `credit-card-wallet:${user.value?.id ?? 'signed-out'}`);
const preferences = useStorage<Record<string, CardPreferences>>(storageKey, {});
const expanded = ref<string>();
const category = ref<PurchaseCategory>('other');
const purchaseAmount = ref<number>();
const foreign = ref(false);
const today = new Date();
const todayKey = format(today, 'yyyy-MM-dd');
const currentYear = format(today, 'yyyy');
const thisYear = startOfYear(today);
const selectedPeriod = ref<Period>({ from: thisYear, to: endOfYear(today) });
const reportStart = computed(() => selectedPeriod.value.from);
const reportEnd = computed(() => min([selectedPeriod.value.to, today]));
const reportPeriod = computed(() => ({ from: reportStart.value, to: reportEnd.value }));
const reportRange = computed(
  () => `${format(reportStart.value, 'MMM d, yyyy')} – ${format(reportEnd.value, 'MMM d, yyyy')}`,
);
const reportIncludesToday = computed(() => isSameDay(reportEnd.value, today));
const compactPeriodLabel = computed(() => {
  const { from, to } = selectedPeriod.value;
  if (isSameDay(from, thisYear) && isSameDay(to, today)) return 'YTD';
  if (isSameDay(from, startOfQuarter(from)) && isSameDay(to, endOfQuarter(from))) return format(from, "'Q'Q");
  return 'Dates';
});

const cards = computed(() =>
  activeAccounts.value
    .filter((account) => isOwnedCreditCard({ account, userId: user.value?.id }))
    .map((account) => {
      const pref = preferences.value[account.id];
      const productId =
        pref?.product && Object.hasOwn(cardProducts, pref.product)
          ? (pref.product as ProductId)
          : account.id === import.meta.env.VITE_ALTITUDE_GO_ACCOUNT_ID
            ? 'altitudeGo'
            : identifyProduct({ name: account.name });
      const product: CardProduct | undefined =
        productId === 'discover' && pref?.discoverCalendarOverrides
          ? { ...cardProducts.discover, rules: discoverQuarterRules({ overrides: pref.discoverCalendarOverrides }) }
          : productId
            ? cardProducts[productId]
            : undefined;
      const simpleFin =
        account.type === ACCOUNT_TYPES.simplefin || account.bankProviderType === BANK_PROVIDER_TYPE.SIMPLEFIN;
      const balanceIncludesCreditLimit = !simpleFin && account.type !== ACCOUNT_TYPES.system && account.creditLimit > 0;
      const balanceIsAvailableCredit = !simpleFin && Boolean(settings.value?.includeCreditLimitInStats);
      const balanceMode = { balanceIncludesCreditLimit, balanceIsAvailableCredit };
      return {
        id: account.id,
        account,
        product,
        rewardsModeled: Boolean(product && account.currencyCode === 'USD' && !account.excludeFromStats),
        pointRedemptionId: pref?.pointRedemptionId,
        productId,
        onlineRetailCapConfirmedOn: pref?.onlineRetailCapConfirmedOn,
        pref,
        simpleFin,
        name: product?.name ?? account.name,
        debt: computeCreditUsed({ ...balanceMode, balance: account.currentBalance, creditLimit: account.creditLimit }),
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
          excludeRefundTxs: true,
          sortBy: TRANSACTION_SORT_FIELD.time,
          order: SORT_DIRECTIONS.asc,
        });
        rows.push(...page);
        if (page.length < limit) return rows;
      }
    },
  });
}

const {
  data: transactions,
  isPending,
  isError,
  refetch,
} = useRewardTransactions({
  // Start with the first cap window even when a custom range starts partway through the year.
  period: () => ({ from: startOfYear(reportStart.value), to: reportEnd.value }),
  enabled: () => true,
});
const {
  data: currentTransactions,
  isPending: currentTransactionsPending,
  isError: currentTransactionsError,
  refetch: refetchCurrentTransactions,
} = useRewardTransactions({
  period: () => ({ from: thisYear, to: today }),
  enabled: () => !reportIncludesToday.value && Number(purchaseAmount.value) > 0,
});

const analyticsInput = computed(() => ({
  cards: cards.value.filter(({ account }) => !account.excludeFromStats),
  transactions: transactions.value ?? [],
  categoryName: (id: string) => categoriesMap.value[id]?.name,
}));
const summary = computed(() =>
  summarizeRewards({
    ...analyticsInput.value,
    from: format(reportStart.value, 'yyyy-MM-dd'),
    to: format(reportEnd.value, 'yyyy-MM-dd'),
  }),
);
const currentUsage = computed(() =>
  reportIncludesToday.value
    ? summary.value.usage
    : summarizeRewards({
        ...analyticsInput.value,
        transactions: currentTransactions.value ?? [],
        from: format(thisYear, 'yyyy-MM-dd'),
        to: todayKey,
      }).usage,
);
const rows = computed(() =>
  [...summary.value.rows].sort(([a, x], [b, y]) => (a === 'other' ? 1 : b === 'other' ? -1 : y.spend - x.spend)),
);
const totalDebt = computed(() => cards.value.reduce((sum, card) => sum + card.refDebt, 0));
const totalLimit = computed(() => cards.value.reduce((sum, { account }) => sum + account.refCreditLimit, 0));
const unusedLimit = computed(() =>
  cards.value.reduce(
    (sum, { account, refDebt }) =>
      account.refCreditLimit > 0 ? sum + Math.max(0, account.refCreditLimit - refDebt) : sum,
    0,
  ),
);
const knownLimitDebt = computed(() =>
  cards.value.reduce((sum, { account, refDebt }) => (account.refCreditLimit > 0 ? sum + refDebt : sum), 0),
);
const unknownLimits = computed(() => cards.value.filter(({ account }) => account.creditLimit <= 0).length);
const dataReady = computed(() => !isPending.value && !isError.value && categoriesFetched.value);
const expandedRewardRules = computed(() => {
  const card = cards.value.find(({ id }) => id === expanded.value);
  if (!card?.product) return [];
  const totals = summary.value.byCard.get(card.id);
  const firstQuarter = format(startOfQuarter(reportStart.value), 'yyyy-MM');
  const lastQuarter = format(startOfQuarter(reportEnd.value), 'yyyy-MM');
  return card.product.rules
    .filter(({ quarter }) => !quarter || (quarter >= firstQuarter && quarter <= lastQuarter))
    .map((rule) => ({
      rule,
      spending:
        !rule.cap && dataReady.value && !card.account.excludeFromStats
          ? getRewardCategorySpending({ totals, categories: rule.categories })
          : undefined,
      isOnlineRetailCap:
        rule.categories.includes('onlineRetail') && Boolean(rule.cap && !rule.quarter && !rule.quarterlyCap),
      caps:
        dataReady.value && card.rewardsModeled
          ? getRewardCapProgress({
              card,
              rule,
              ...reportPeriod.value,
              usage: summary.value.usage,
              capSpending: summary.value.capSpending,
            })
          : [],
    }));
});
const percent = (value: number, total: number) => (total > 0 ? `${((100 * value) / total).toFixed(1)}%` : '—');
const earnRate = (product: CardProduct, rate: number) =>
  product.pointRedemptions ? `${rate}× points` : `${rate}% back`;
const stats = computed(() => [
  {
    label: 'Current debt',
    value: formatBaseCurrency(totalDebt.value),
    icon: ArrowDownRightIcon,
    tone: 'bg-destructive/10 text-destructive-text',
  },
  {
    label: 'Credit limit',
    value: totalLimit.value > 0 ? formatBaseCurrency(totalLimit.value) : '—',
    detail: unknownLimits.value ? `${unknownLimits.value} missing` : undefined,
    icon: CreditCardIcon,
    tone: 'bg-primary/10 text-primary-text',
  },
  {
    label: 'Available credit',
    value: totalLimit.value > 0 ? formatBaseCurrency(unusedLimit.value) : '—',
    detail: totalLimit.value > 0 ? `${percent(knownLimitDebt.value, totalLimit.value)} used` : undefined,
    icon: WalletIcon,
    tone: 'bg-primary/10 text-primary-text',
  },
  {
    label: 'Posted rewards',
    detail: 'Identified statement credits',
    value: dataReady.value ? formatBaseCurrency(summary.value.posted) : '—',
    icon: ArrowDownLeftIcon,
    tone: 'bg-success/10 text-success-text',
  },
  {
    label: 'Est. rewards',
    detail: 'From synced purchases',
    value: dataReady.value ? formatBaseCurrency(summary.value.earned) : '—',
    icon: SparklesIcon,
    tone: 'bg-warning/10 text-warning-text',
  },
  {
    label: 'Avg. reward rate',
    value: dataReady.value ? percent(summary.value.earned, summary.value.modeledSpend) : '—',
    icon: PercentIcon,
    tone: 'bg-success/10 text-success-text',
  },
  {
    label: 'Category coverage',
    value: dataReady.value ? percent(summary.value.matched, summary.value.purchases) : '—',
    detail:
      dataReady.value && summary.value.purchases ? `${summary.value.matched} / ${summary.value.purchases}` : undefined,
    icon: ScanLineIcon,
    tone: 'bg-primary/10 text-primary-text',
  },
  {
    label: 'Bonus capture',
    value: dataReady.value ? percent(summary.value.captured, summary.value.opportunities) : '—',
    detail:
      dataReady.value && summary.value.opportunities
        ? `${summary.value.captured} / ${summary.value.opportunities}`
        : undefined,
    icon: TargetIcon,
    tone: 'bg-warning/10 text-warning-text',
  },
]);

const comparisons = computed(() => {
  const amount = Number(purchaseAmount.value);
  const ready = reportIncludesToday.value
    ? dataReady.value
    : categoriesFetched.value && !currentTransactionsPending.value && !currentTransactionsError.value;
  if (!ready || !Number.isFinite(amount) || amount <= 0) return [];
  return cards.value
    .flatMap((card) => {
      if (!card.product || card.account.currencyCode !== 'USD') return [];
      const available = card.account.creditLimit > 0 ? Math.max(0, card.account.creditLimit - card.debt) : undefined;
      const reward = estimatePurchase({
        card,
        category: category.value,
        amount,
        date: todayKey,
        foreign: foreign.value,
        usage: currentUsage.value,
        prospective: true,
      });
      const fee = foreign.value ? (amount * card.product.foreignFee) / 100 : 0;
      return [
        {
          id: card.id,
          name: card.name,
          earned: reward.earned,
          fee,
          net: reward.earned - fee,
          overLimit: available !== undefined && amount + fee > available,
        },
      ];
    })
    .sort((a, b) => Number(a.overLimit) - Number(b.overLimit) || b.net - a.net);
});

function updatePreferences(id: string, change: Partial<CardPreferences>) {
  preferences.value = { ...preferences.value, [id]: { ...preferences.value[id], ...change } };
}

function updateOnlineRetailCap({ id, year, confirmed }: { id: string; year: string; confirmed: boolean }) {
  const confirmations = { ...preferences.value[id]?.onlineRetailCapConfirmedOn };
  if (confirmed) confirmations[year] = todayKey;
  else delete confirmations[year];
  updatePreferences(id, { onlineRetailCapConfirmedOn: confirmations });
}

function viewRewardPurchases({
  label,
  transactionIds,
  period = reportPeriod.value,
  accounts = accountIds.value,
}: {
  label: string;
  transactionIds: ReadonlySet<string>;
  period?: Period;
  accounts?: string[];
}) {
  void router.push({
    name: ROUTES_NAMES.transactions,
    query: {
      start: format(period.from, 'yyyy-MM-dd'),
      end: format(period.to, 'yyyy-MM-dd'),
      accountIds: accounts,
      transactionType: TRANSACTION_TYPES.expense,
      rewardPurchases: label,
    },
    // Keep large lists of IDs out of the address bar.
    state: { rewardTransactionIds: [...transactionIds] },
  });
}
</script>

<template>
  <PageWrapper>
    <main class="@container/wallet mx-auto max-w-6xl space-y-7 pb-8">
      <header class="flex items-center justify-between gap-2 @sm/wallet:gap-4">
        <h1 class="min-w-0 text-lg font-semibold tracking-tight @xs/wallet:text-2xl @sm/wallet:text-3xl">
          {{ $t('navigation.creditCards') }}
        </h1>
        <div v-if="cards.length" role="group" aria-label="Rewards period" class="w-1/2 max-w-72 min-w-44 shrink-0">
          <PeriodSelector v-model="selectedPeriod" :payday="settings?.payday ?? 1" fluid>
            <template #trigger-label="{ triggerText }">
              <template v-if="triggerText.length <= 4">{{ triggerText }}</template>
              <template v-else>
                <span class="sr-only @xl/wallet:not-sr-only">{{ triggerText }}</span>
                <span class="@xl/wallet:hidden" aria-hidden="true">{{ compactPeriodLabel }}</span>
              </template>
            </template>
          </PeriodSelector>
        </div>
      </header>

      <Card v-if="!isAccountsFetched || isAccountsError || !cards.length">
        <CardContent class="p-6 text-sm" role="status">
          {{
            isAccountsError
              ? 'Could not load accounts.'
              : !isAccountsFetched
                ? 'Loading cards…'
                : 'Add a credit card account or link one through SimpleFIN to fill your wallet.'
          }}
          <RouterLink v-if="isAccountsFetched" :to="{ name: ROUTES_NAMES.accounts }" class="text-primary ml-2 underline"
            >All accounts</RouterLink
          >
        </CardContent>
      </Card>
      <template v-else>
        <dl
          aria-label="Credit and rewards totals"
          class="bg-card border-border divide-border grid divide-y rounded-xl border @md/wallet:grid-cols-2 @md/wallet:gap-2 @md/wallet:divide-y-0 @md/wallet:border-0 @md/wallet:bg-transparent @3xl/wallet:grid-cols-4"
        >
          <div
            v-for="stat in stats"
            :key="stat.label"
            class="@md/wallet:bg-card @md/wallet:border-border flex items-center justify-between gap-3 px-3 py-2 @md/wallet:rounded-xl @md/wallet:border @md/wallet:p-3"
          >
            <dt class="text-muted-foreground flex min-w-0 items-center gap-2.5 text-sm @md/wallet:items-start">
              <span :class="cn('grid size-8 shrink-0 place-items-center rounded-lg', stat.tone)">
                <component :is="stat.icon" class="size-4" aria-hidden="true" />
              </span>
              <span class="@md/wallet:sr-only">{{ stat.label }}</span>
            </dt>
            <dd class="min-w-0 text-right @md/wallet:flex-1 @md/wallet:text-left">
              <span class="text-muted-foreground hidden text-xs @md/wallet:block" aria-hidden="true">{{
                stat.label
              }}</span>
              <span class="text-base font-semibold tabular-nums @md/wallet:text-lg">{{ stat.value }}</span>
              <span v-if="stat.detail" class="text-muted-foreground ml-1.5 text-xs tabular-nums">{{
                stat.detail
              }}</span>
            </dd>
          </div>
        </dl>

        <div class="grid items-start gap-6 @4xl/wallet:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <section aria-labelledby="wallet-heading" class="min-w-0 space-y-4">
            <h2 id="wallet-heading" class="flex items-center gap-2 text-xl font-semibold">
              <LayersIcon class="text-primary-text size-5" aria-hidden="true" />
              Your wallet
            </h2>
            <div class="isolate">
              <article
                v-for="(card, index) in cards"
                :key="card.id"
                :class="index > 0 && (expanded === cards[index - 1]?.id ? 'mt-3' : '-mt-1.5')"
                class="relative focus-within:z-10"
              >
                <div class="@container/deck mx-auto w-full max-w-[26rem]">
                  <button
                    type="button"
                    data-wallet-card
                    :class="
                      cn(
                        'bg-accent focus-visible:ring-ring focus-visible:ring-offset-background relative block w-full overflow-hidden rounded-[1rem] text-left shadow-lg shadow-black/25 outline-none focus-visible:ring-2 focus-visible:ring-offset-2 motion-safe:transition-[height] motion-safe:duration-300',
                        expanded === card.id || index === cards.length - 1 ? 'h-[62.95cqi]' : 'h-14',
                      )
                    "
                    :aria-expanded="expanded === card.id"
                    :aria-controls="expanded === card.id ? `wallet-${card.id}` : undefined"
                    @click="expanded = expanded === card.id ? undefined : card.id"
                  >
                    <!-- The Attune photo includes a white edge outside the card artwork. -->
                    <img
                      v-if="card.product?.art"
                      :src="`/card-art/${card.product.art}`"
                      alt=""
                      :class="
                        cn(
                          'pointer-events-none absolute inset-x-0 top-0 aspect-[1.586] w-full object-cover',
                          card.product.art === 'attune.jpg' && 'scale-105',
                        )
                      "
                    />
                    <span
                      v-else
                      class="from-primary/30 to-accent text-primary-text absolute inset-x-0 top-0 grid aspect-[1.586] w-full place-items-center bg-linear-to-br"
                      ><CreditCardIcon class="size-10" aria-hidden="true"
                    /></span>
                    <span class="sr-only">{{ card.name }}</span>
                    <span
                      class="absolute top-2.5 right-2.5 rounded-full bg-black/80 px-2.5 py-1 text-xs font-medium text-white tabular-nums"
                    >
                      {{ formatAmountByCurrencyCode(card.debt, card.account.currencyCode)
                      }}<span class="sr-only"> owed</span>
                    </span>
                  </button>
                </div>

                <div
                  v-if="expanded === card.id"
                  :id="`wallet-${card.id}`"
                  class="border-border bg-card mt-2 space-y-5 rounded-xl border p-4 @md/wallet:p-6"
                >
                  <div class="flex flex-wrap items-start justify-between gap-3">
                    <RouterLink
                      :to="{ name: ROUTES_NAMES.account, params: { id: card.id } }"
                      class="text-primary inline-flex items-center gap-1.5 text-sm underline"
                    >
                      {{ card.simpleFin ? 'SimpleFIN account' : 'Account details' }}
                      <ExternalLinkIcon class="size-3.5" />
                    </RouterLink>
                    <RouterLink
                      :to="{ name: ROUTES_NAMES.transactions, query: { accountIds: [card.id] } }"
                      class="text-primary inline-flex items-center gap-1 text-sm underline"
                    >
                      Card transactions <ArrowUpRightIcon class="size-3.5" aria-hidden="true" />
                    </RouterLink>
                    <a
                      v-if="card.product"
                      :href="card.product.source"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="text-primary text-sm underline"
                      >Issuer terms</a
                    >
                  </div>
                  <dl class="grid grid-cols-2 gap-3 text-sm @md/wallet:grid-cols-4">
                    <div>
                      <dt class="text-muted-foreground">Credit limit</dt>
                      <dd class="font-medium">
                        {{
                          card.account.creditLimit > 0
                            ? formatAmountByCurrencyCode(card.account.creditLimit, card.account.currencyCode)
                            : 'Unset'
                        }}
                      </dd>
                    </div>
                    <div>
                      <dt class="text-muted-foreground">Available credit</dt>
                      <dd class="font-medium">
                        {{
                          card.account.creditLimit > 0
                            ? formatAmountByCurrencyCode(
                                Math.max(0, card.account.creditLimit - card.debt),
                                card.account.currencyCode,
                              )
                            : '—'
                        }}
                      </dd>
                    </div>
                    <div>
                      <dt class="text-muted-foreground">Foreign fee</dt>
                      <dd class="font-medium">{{ card.product ? `${card.product.foreignFee}%` : 'Unknown' }}</dd>
                    </div>
                    <div>
                      <dt class="text-muted-foreground">Est. rewards earned</dt>
                      <dd class="font-medium">
                        {{
                          dataReady && card.rewardsModeled
                            ? formatBaseCurrency(summary.byCard.get(card.id)?.earned ?? 0)
                            : '—'
                        }}
                      </dd>
                      <dd class="text-muted-foreground text-xs">
                        {{ reportRange }}
                      </dd>
                      <dd v-if="card.product?.pointRedemptions" class="text-muted-foreground text-xs">
                        {{ getPointRedemption({ card })?.method }} value
                      </dd>
                    </div>
                  </dl>

                  <section v-if="card.product?.pointRedemptions" class="border-border space-y-3 border-t pt-4">
                    <div>
                      <h3 class="flex items-center gap-2 font-semibold">
                        <SparklesIcon class="text-warning-text size-4" aria-hidden="true" />
                        Points earned
                      </h3>
                      <p v-if="dataReady && card.rewardsModeled" class="mt-1 text-lg font-semibold tabular-nums">
                        {{
                          (summary.byCard.get(card.id)?.units ?? 0).toLocaleString(undefined, {
                            maximumFractionDigits: 2,
                          })
                        }}
                        <span class="text-muted-foreground text-sm font-normal">estimated points</span>
                      </p>
                    </div>
                    <dl class="grid grid-cols-2 gap-2 text-xs">
                      <div
                        v-for="method in card.product.pointRedemptions"
                        :key="method.id"
                        class="bg-muted/50 rounded-lg p-2.5"
                      >
                        <dt class="font-medium">{{ method.method }}</dt>
                        <dd class="text-success-text mt-0.5 text-base font-semibold tabular-nums">
                          {{
                            dataReady && card.rewardsModeled
                              ? formatAmountByCurrencyCode(
                                  pointValueInDollars({
                                    points: summary.byCard.get(card.id)?.units ?? 0,
                                    centsPerPoint: method.centsPerPoint,
                                  }),
                                  'USD',
                                )
                              : '—'
                          }}
                        </dd>
                        <dd class="text-muted-foreground">{{ method.centsPerPoint }}¢ per point</dd>
                      </div>
                    </dl>
                    <label class="flex flex-wrap items-center gap-2 text-xs">
                      Value used in dashboard and purchase comparison
                      <select
                        :class="controlClass"
                        :value="getPointRedemption({ card })?.id"
                        @change="
                          updatePreferences(card.id, { pointRedemptionId: ($event.target as HTMLSelectElement).value })
                        "
                      >
                        <option v-for="method in card.product.pointRedemptions" :key="method.id" :value="method.id">
                          {{ method.method }}
                        </option>
                      </select>
                    </label>
                    <details class="text-muted-foreground text-xs">
                      <summary class="w-fit cursor-pointer">How these points are estimated</summary>
                      <p class="my-2">
                        We estimate points from synced purchases, subtract linked refunds, and apply category rates.
                        Earlier purchases count toward caps. The dollar estimate uses the selected redemption value.
                        Your issuer shows your actual points balance.
                      </p>
                      <table
                        v-if="card.rewardsModeled && summary.byCard.get(card.id)?.categories.size"
                        class="divide-border w-full divide-y text-xs"
                      >
                        <thead>
                          <tr>
                            <th scope="col" class="text-left">Category</th>
                            <th scope="col" class="text-right">Net spend</th>
                            <th scope="col" class="text-right">Est. points</th>
                          </tr>
                        </thead>
                        <tbody class="divide-border divide-y">
                          <tr v-for="[bucket, amounts] in summary.byCard.get(card.id)?.categories" :key="bucket">
                            <th scope="row" class="py-1.5 text-left font-medium">
                              <button
                                type="button"
                                class="text-primary inline-flex items-center gap-1 text-left hover:underline"
                                @click="
                                  viewRewardPurchases({
                                    label: categoryLabel({ category: bucket }),
                                    transactionIds: amounts.transactionIds,
                                    accounts: [card.id],
                                  })
                                "
                              >
                                {{ categoryLabel({ category: bucket }) }}
                                <ArrowUpRightIcon class="size-3 shrink-0" aria-hidden="true" />
                              </button>
                            </th>
                            <td class="text-right tabular-nums">
                              {{ formatAmountByCurrencyCode(amounts.spend, 'USD') }}
                            </td>
                            <td class="text-right tabular-nums">
                              {{ amounts.units.toLocaleString(undefined, { maximumFractionDigits: 2 }) }}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </details>
                  </section>

                  <template v-if="card.product">
                    <div class="border-border space-y-2 border-t pt-4">
                      <h3 class="flex items-center gap-2 font-semibold">
                        <SparklesIcon class="text-warning-text size-4" aria-hidden="true" />
                        Rewards categories
                      </h3>
                      <p class="text-muted-foreground text-sm">
                        {{ earnRate(card.product, card.product.baseRate) }} on other eligible purchases.
                      </p>
                      <p v-if="card.productId === 'discover'" class="text-muted-foreground text-sm">
                        {{ $t('discoverCalendar.assumption') }}
                      </p>
                      <details
                        v-for="{ rule, spending, caps, isOnlineRetailCap } in expandedRewardRules"
                        :key="rule.label"
                        class="group/reward border-border rounded-md border px-3 py-2 text-sm"
                      >
                        <summary class="cursor-pointer list-none font-medium [&::-webkit-details-marker]:hidden">
                          <span class="grid grid-cols-[auto_1fr_auto] items-baseline gap-x-1.5">
                            <ChevronRightIcon
                              class="mt-1 size-3.5 self-start group-open/reward:rotate-90"
                              aria-hidden="true"
                            />
                            <span>
                              {{ rule.label }}
                              <span class="text-warning-text ml-1 text-xs whitespace-nowrap tabular-nums">{{
                                earnRate(card.product, rule.rate)
                              }}</span>
                            </span>
                            <span v-if="spending" class="text-muted-foreground whitespace-nowrap tabular-nums">
                              {{
                                $t('creditCardSpending.amountSpent', {
                                  amount: formatAmountByCurrencyCode(spending.spend, card.account.currencyCode),
                                })
                              }}
                            </span>
                          </span>
                        </summary>
                        <p class="text-muted-foreground mt-2">
                          {{ rule.detail || rule.categories.map((category) => categoryLabel({ category })).join(', ') }}
                        </p>
                        <Button
                          v-if="spending?.transactionIds.size"
                          variant="link"
                          size="xs"
                          type="button"
                          class="text-primary-text px-0"
                          :aria-label="$t('creditCardSpending.viewCategoryTransactions', { category: rule.label })"
                          @click="
                            viewRewardPurchases({
                              label: rule.label,
                              transactionIds: spending.transactionIds,
                              accounts: [card.id],
                            })
                          "
                        >
                          {{ $t('creditCardSpending.viewTransactions') }}
                          <ArrowUpRightIcon class="size-3 shrink-0" aria-hidden="true" />
                        </Button>
                        <p v-if="rule.cap" class="mt-1">
                          Bonus cap {{ formatAmountByCurrencyCode(rule.cap, 'USD') }} in eligible spend
                          {{ rule.quarter || rule.quarterlyCap ? 'per quarter' : 'per calendar year' }}.
                        </p>
                        <ul v-if="caps.length" class="divide-border mt-2 divide-y">
                          <li v-for="cap in caps" :key="cap.key" class="space-y-1 py-2">
                            <div class="flex flex-wrap items-baseline justify-between gap-x-2">
                              <button
                                v-if="cap.transactionIds?.size"
                                type="button"
                                class="text-primary inline-flex items-center gap-1 font-medium hover:underline"
                                :aria-label="`View ${rule.label} transactions for ${cap.label}`"
                                @click="
                                  viewRewardPurchases({
                                    label: rule.label,
                                    transactionIds: cap.transactionIds,
                                    period: cap.period,
                                    accounts: [card.id],
                                  })
                                "
                              >
                                {{ cap.label }} <ArrowUpRightIcon class="size-3 shrink-0" aria-hidden="true" />
                              </button>
                              <span v-else class="font-medium">{{ cap.label }}</span>
                              <span class="tabular-nums"
                                >{{ formatAmountByCurrencyCode(cap.used, 'USD') }} /
                                {{ formatAmountByCurrencyCode(cap.cap, 'USD') }}</span
                              >
                            </div>
                            <div
                              class="bg-muted h-1.5 overflow-hidden rounded-full"
                              role="progressbar"
                              :aria-label="`${rule.label} cap for ${cap.label}`"
                              :aria-valuenow="cap.used"
                              :aria-valuemax="cap.cap"
                            >
                              <div
                                :class="cn('h-full rounded-full', cap.remaining ? 'bg-primary' : 'bg-warning')"
                                :style="{ width: percent(cap.used, cap.cap) }"
                              />
                            </div>
                            <div class="flex flex-wrap justify-between gap-x-2 text-xs">
                              <span :class="cap.remaining ? 'text-muted-foreground' : 'text-warning-text'">
                                {{
                                  cap.confirmedReached
                                    ? $t('creditCardCaps.confirmedByYou')
                                    : cap.remaining
                                      ? isOnlineRetailCap
                                        ? $t('creditCardCaps.estimatedRemaining', {
                                            amount: formatAmountByCurrencyCode(cap.remaining, 'USD'),
                                          })
                                        : `${formatAmountByCurrencyCode(cap.remaining, 'USD')} left`
                                      : 'Cap reached'
                                }}
                              </span>
                              <span v-if="cap.overCap" class="text-muted-foreground">
                                {{
                                  cap.confirmedReached
                                    ? $t('creditCardCaps.trackedOverCap', {
                                        amount: formatAmountByCurrencyCode(cap.overCap, 'USD'),
                                      })
                                    : `${formatAmountByCurrencyCode(cap.overCap, 'USD')} over cap`
                                }}
                                ·
                                {{ earnRate(card.product, card.product.baseRate) }}
                              </span>
                            </div>
                            <Button
                              v-if="
                                isOnlineRetailCap &&
                                (cap.confirmedReached ||
                                  (cap.remaining && reportIncludesToday && cap.label === currentYear))
                              "
                              variant="ghost-primary"
                              size="xs"
                              type="button"
                              class="-ml-2"
                              @click="
                                updateOnlineRetailCap({
                                  id: card.id,
                                  year: cap.label,
                                  confirmed: !cap.confirmedReached,
                                })
                              "
                            >
                              {{
                                $t(
                                  cap.confirmedReached
                                    ? 'creditCardCaps.clearConfirmation'
                                    : 'creditCardCaps.markReached',
                                )
                              }}
                            </Button>
                          </li>
                        </ul>
                      </details>
                      <p
                        v-if="card.productId === 'discover' && !expandedRewardRules.length"
                        class="text-muted-foreground text-sm"
                      >
                        {{ $t('discoverCalendar.missing') }}
                      </p>
                      <DiscoverCalendarEditor
                        v-if="card.productId === 'discover'"
                        :key="card.id"
                        :year="format(reportStart, 'yyyy')"
                        :overrides="card.pref?.discoverCalendarOverrides"
                        @save="updatePreferences(card.id, { discoverCalendarOverrides: $event })"
                      />
                    </div>
                    <div class="border-border space-y-2 border-t pt-4">
                      <h3 class="flex items-center gap-2 font-semibold">
                        <WalletIcon class="text-success-text size-4" aria-hidden="true" />
                        How to redeem
                      </h3>
                      <dl class="divide-border divide-y text-sm">
                        <div v-for="redemption in card.product.redemptions" :key="redemption.method" class="py-2">
                          <dt class="font-medium">{{ redemption.method }}</dt>
                          <dd class="text-muted-foreground">{{ redemption.value }}</dd>
                        </div>
                      </dl>
                      <p class="text-muted-foreground text-sm">{{ card.product.benefits }}</p>
                    </div>
                  </template>
                  <label class="border-border flex flex-wrap items-center gap-2 border-t pt-4 text-sm">
                    Card product
                    <select
                      :class="controlClass"
                      :value="card.pref?.product ?? ''"
                      @change="updatePreferences(card.id, { product: ($event.target as HTMLSelectElement).value })"
                    >
                      <option value="">Auto-detect</option>
                      <option v-for="(item, key) in cardProducts" :key="key" :value="key">{{ item.name }}</option>
                    </select>
                  </label>
                  <p v-if="!card.product" class="text-muted-foreground text-sm">
                    Select the issuer’s exact product to include this account in rewards estimates.
                  </p>
                </div>
              </article>
            </div>
          </section>

          <div class="min-w-0 space-y-4">
            <Card>
              <CardHeader class="px-4 pt-4 pb-3">
                <CardTitle class="flex items-center gap-2 text-base">
                  <BarChart3Icon class="text-primary-text size-4" aria-hidden="true" />
                  Spend by category
                </CardTitle>
                <p class="text-muted-foreground text-xs">{{ reportRange }}</p>
              </CardHeader>
              <CardContent class="px-4 pb-4">
                <p v-if="isError" class="text-destructive-text text-sm">
                  Could not load card transactions. <Button variant="link" @click="refetch()">Retry</Button>
                </p>
                <p v-else-if="!dataReady" role="status" class="text-muted-foreground text-sm">
                  Loading eligible transactions…
                </p>
                <p v-else-if="!rows.length" class="text-muted-foreground text-sm">
                  No posted purchases in this period.
                </p>
                <div v-else class="overflow-x-auto">
                  <table class="w-full text-sm">
                    <thead class="text-muted-foreground text-xs">
                      <tr>
                        <th scope="col" class="text-left"><span class="sr-only">Category</span></th>
                        <th scope="col" class="text-right">Spend</th>
                        <th scope="col" class="text-right">Est. reward</th>
                        <th scope="col" class="text-right" title="Estimated rewards divided by modeled spending">
                          Avg. rate
                        </th>
                      </tr>
                    </thead>
                    <tbody class="divide-border divide-y">
                      <tr v-for="[bucket, row] in rows" :key="bucket">
                        <th scope="row" class="py-2 pr-2 text-left text-xs font-medium">
                          <button
                            type="button"
                            class="text-primary inline-flex items-center gap-1 text-left hover:underline"
                            @click="
                              viewRewardPurchases({
                                label: categoryLabel({ category: bucket }),
                                transactionIds: row.transactionIds,
                              })
                            "
                          >
                            {{ categoryLabel({ category: bucket }) }}
                            <ArrowUpRightIcon class="size-3 shrink-0" aria-hidden="true" />
                          </button>
                          <span
                            class="bg-muted mt-1 block h-1 w-full max-w-28 overflow-hidden rounded-full"
                            aria-hidden="true"
                          >
                            <span
                              :class="
                                cn(
                                  'block h-full rounded-full',
                                  bucket === 'other' ? 'bg-muted-foreground' : 'bg-primary',
                                )
                              "
                              :style="{ width: percent(row.spend, summary.spend) }"
                            />
                          </span>
                        </th>
                        <td class="pl-2 text-right tabular-nums">{{ formatBaseCurrency(row.spend) }}</td>
                        <td class="text-success-text pl-2 text-right tabular-nums">
                          {{ row.modeledSpend ? formatBaseCurrency(row.earned) : '—' }}
                        </td>
                        <td class="text-muted-foreground pl-2 text-right text-xs tabular-nums">
                          {{ percent(row.earned, row.modeledSpend) }}
                        </td>
                      </tr>
                    </tbody>
                    <tfoot class="border-border border-t font-semibold">
                      <tr>
                        <th scope="row" class="py-2 text-left">Total</th>
                        <td class="text-right">{{ formatBaseCurrency(summary.spend) }}</td>
                        <td class="text-right">{{ formatBaseCurrency(summary.earned) }}</td>
                        <td class="text-right">{{ percent(summary.earned, summary.modeledSpend) }}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader class="px-4 pt-4 pb-3">
                <CardTitle class="flex items-center gap-2 text-base">
                  <ZapIcon class="text-warning-text size-4" aria-hidden="true" />
                  Which card should I use?
                </CardTitle>
              </CardHeader>
              <CardContent class="space-y-3 px-4 pb-4">
                <div class="grid gap-3 @sm/wallet:grid-cols-2">
                  <label class="grid gap-1.5 text-sm"
                    >Purchase category
                    <select v-model="category" :class="controlClass">
                      <option value="other">Other</option>
                      <option v-for="(item, key) in purchaseCategories" :key="key" :value="key">
                        {{ item.label }}
                      </option>
                    </select>
                  </label>
                  <label class="grid gap-1.5 text-sm"
                    >Amount in USD
                    <input
                      v-model.number="purchaseAmount"
                      type="number"
                      min="0.01"
                      step="0.01"
                      placeholder="0.00"
                      :class="controlClass"
                    />
                  </label>
                </div>
                <label class="text-muted-foreground flex w-fit items-center gap-1.5 text-sm">
                  <input v-model="foreign" type="checkbox" class="accent-primary" />
                  <GlobeIcon class="size-3.5" aria-hidden="true" />
                  Foreign purchase
                </label>
                <template v-if="!reportIncludesToday && Number(purchaseAmount) > 0">
                  <p v-if="currentTransactionsError" class="text-destructive-text text-sm">
                    Could not load current purchases.
                    <Button variant="link" @click="refetchCurrentTransactions()">Retry</Button>
                  </p>
                  <p v-else-if="currentTransactionsPending" class="text-muted-foreground text-sm" role="status">
                    Loading current purchases…
                  </p>
                </template>
                <ul v-if="comparisons.length" class="divide-border divide-y" aria-live="polite">
                  <li
                    v-for="(item, index) in comparisons"
                    :key="item.id"
                    class="flex items-baseline justify-between gap-3 py-2 text-sm"
                  >
                    <span>
                      <span class="font-medium">{{ item.name }}</span>
                      <span v-if="item.overLimit" class="text-destructive-text block text-xs"
                        >Above available credit</span
                      >
                      <span v-else-if="index === 0" class="text-success-text mt-0.5 flex items-center gap-1 text-xs">
                        <SparklesIcon class="size-3" aria-hidden="true" />
                        <span aria-hidden="true">Top pick</span>
                        <span class="sr-only">Highest estimated net rewards</span>
                      </span>
                    </span>
                    <span class="text-right tabular-nums">
                      {{ formatAmountByCurrencyCode(item.net, 'USD') }}
                      <span v-if="item.fee" class="text-muted-foreground block text-xs"
                        >{{ formatAmountByCurrencyCode(item.fee, 'USD') }} fee</span
                      >
                    </span>
                  </li>
                </ul>
              </CardContent>
            </Card>
          </div>
        </div>
      </template>
      <CreditScoreHistory v-if="user && !isDemo" :key="user.id" :user-id="user.id" />
    </main>
  </PageWrapper>
</template>
