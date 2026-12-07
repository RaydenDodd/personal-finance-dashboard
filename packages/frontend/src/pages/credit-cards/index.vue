<script setup lang="ts">
import PageWrapper from '@/components/common/page-wrapper.vue';
import { Button } from '@/components/lib/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/lib/ui/card';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { useFormatCurrency } from '@/composable/formatters';
import type { Period } from '@/composable/use-period-navigation';
import { cn } from '@/lib/utils';
import PeriodSelector from '@/pages/analytics/subpages/cash-flow/components/period-selector.vue';
import { ROUTES_NAMES } from '@/routes/constants';
import { useUserStore } from '@/stores';
import { TRANSACTION_TYPES } from '@bt/shared/types';
import {
  ArrowDownRightIcon,
  ArrowUpRightIcon,
  BadgeCheckIcon,
  BarChart3Icon,
  CalculatorIcon,
  ChevronRightIcon,
  CreditCardIcon,
  ExternalLinkIcon,
  LayersIcon,
  PercentIcon,
  ScanLineIcon,
  SparklesIcon,
  TargetIcon,
  WalletIcon,
} from '@lucide/vue';
import { endOfQuarter, endOfYear, format, isSameDay, min, parseISO, startOfQuarter, startOfYear } from 'date-fns';
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { type CardProduct, type ProductId, type PurchaseCategory, cardProducts } from './card-catalog';
import CreditCardCoverage from './components/credit-card-coverage.vue';
import CreditCardPurchasePicker from './components/credit-card-purchase-picker.vue';
import CreditScoreHistory from './components/credit-score-history.vue';
import DiscoverCalendarEditor from './components/discover-calendar-editor.vue';
import IssuerPointsReport from './components/issuer-points-report.vue';
import RewardTotalsDialog from './components/reward-totals-dialog.vue';
import {
  type CardPreferences,
  categoryLabel,
  getPointRedemption,
  getRewardCapProgress,
  pointValueInDollars,
  summarizeRewards,
} from './rewards';
import { useCreditCardWallet } from './use-credit-card-wallet';

const controlClass = 'border-input bg-background min-h-9 rounded-md border px-3 py-1.5 text-sm';
const router = useRouter();
const { t } = useI18n();
const {
  cards,
  accountIds,
  settings,
  setCapConfirmation,
  isPatchingCapConfirmation,
  preferences,
  categoriesMap,
  categoriesFetched,
  isAccountsFetched,
  isAccountsError,
  useRewardTransactions,
} = useCreditCardWallet();
const { user, isDemo } = storeToRefs(useUserStore());
const { formatBaseCurrency, formatAmountByCurrencyCode } = useFormatCurrency();
const expanded = ref<string>();
const spendingGroups = ['category', 'rewards', 'rate'] as const;
const spendingGroup = ref<(typeof spendingGroups)[number]>('category');
const today = new Date();
const thisYear = startOfYear(today);
const selectedPeriod = ref<Period>({ from: thisYear, to: endOfYear(today) });
const reportStart = computed(() => selectedPeriod.value.from);
const reportEnd = computed(() => min([selectedPeriod.value.to, today]));
const reportPeriod = computed(() => ({ from: reportStart.value, to: reportEnd.value }));
const reportIncludesToday = computed(() => isSameDay(reportEnd.value, today));
const reportRange = computed(
  () => `${format(reportStart.value, 'MMM d, yyyy')} – ${format(reportEnd.value, 'MMM d, yyyy')}`,
);
const compactPeriodLabel = computed(() => {
  const { from, to } = selectedPeriod.value;
  if (isSameDay(from, thisYear) && isSameDay(to, today)) return 'YTD';
  if (isSameDay(from, startOfQuarter(from)) && isSameDay(to, endOfQuarter(from))) return format(from, "'Q'Q");
  return 'Dates';
});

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
    includeSpendBreakdown: true,
  }),
);
const rows = computed(() => {
  if (spendingGroup.value === 'rate') {
    return [...summary.value.rewardRates]
      .sort(([a], [b]) => (b ?? -1) - (a ?? -1))
      .map(([rate, row]) => ({ label: rate === null ? t('creditCardSpending.unmodeled') : `${rate}%`, row }));
  }
  const groups =
    spendingGroup.value === 'category'
      ? [...summary.value.spendingCategories].map(([label, row]) => ({ label, row, uncategorized: label === 'Other' }))
      : [...summary.value.rows].map(([category, row]) => ({
          label: category === 'other' ? t('creditCardSpending.baseRewards') : categoryLabel({ category }),
          row,
          uncategorized: category === 'other',
        }));
  return groups.sort((a, b) => Number(a.uncategorized) - Number(b.uncategorized) || b.row.spend - a.row.spend);
});
const purchaseRewards = computed(() => [...summary.value.rows.values()].reduce((total, row) => total + row.earned, 0));
const rewardEvidence = (row: { modeledSpend: number; verifiedSpend: number }) =>
  row.verifiedSpend === row.modeledSpend ? 'verified' : row.verifiedSpend ? 'mixed' : 'estimated';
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
  const cardSpend = [...(totals?.categories.values() ?? [])].reduce((total, category) => total + category.spend, 0);
  const firstQuarter = format(startOfQuarter(reportStart.value), 'yyyy-MM');
  const lastQuarter = format(startOfQuarter(reportEnd.value), 'yyyy-MM');
  return card.product.rules
    .filter(({ quarter }) => !quarter || (quarter >= firstQuarter && quarter <= lastQuarter))
    .map((rule) => {
      const spending =
        dataReady.value && card.rewardsModeled
          ? (totals?.ruleSpending.get(rule) ?? { spend: 0, transactionIds: new Set<string>() })
          : undefined;
      return {
        rule,
        spending,
        spendShare:
          !rule.cap && spending && cardSpend > 0 ? Math.min(100, (spending.spend / cardSpend) * 100) : undefined,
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
      };
    });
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
    label: t('creditCardRewardTotals.estimated'),
    breakdown: true,
    value: dataReady.value ? formatBaseCurrency(summary.value.earned) : '—',
    icon: SparklesIcon,
    tone: 'bg-warning/10 text-warning-text',
  },
  {
    label: 'Avg. reward rate',
    value: dataReady.value
      ? percent(summary.value.earned - summary.value.issuerBonusCents / 100, summary.value.modeledSpend)
      : '—',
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

function updatePreferences(id: string, change: Partial<CardPreferences>) {
  preferences.value = { ...preferences.value, [id]: { ...preferences.value[id], ...change } };
}

function viewRewardPurchases({
  label,
  transactionIds,
  period = reportPeriod.value,
  accounts = accountIds.value,
  permalink = false,
}: {
  label: string;
  transactionIds: ReadonlySet<string>;
  period?: Period;
  accounts?: string[];
  permalink?: boolean;
}) {
  const ids = [...transactionIds];
  void router.push({
    name: ROUTES_NAMES.transactions,
    query: {
      start: format(period.from, 'yyyy-MM-dd'),
      end: format(period.to, 'yyyy-MM-dd'),
      accountIds: accounts,
      transactionType: TRANSACTION_TYPES.expense,
      rewardPurchases: label,
      ...(permalink && ids.length <= 75 ? { calendarIds: ids.join(',') } : {}),
    },
    // Keep large lists of IDs out of the address bar.
    state: { rewardTransactionIds: ids },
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
            class="@md/wallet:bg-card @md/wallet:border-border @md/wallet:rounded-xl @md/wallet:border"
            :class="stat.breakdown ? '' : 'flex items-center justify-between gap-3 px-3 py-2 @md/wallet:p-3'"
          >
            <template v-if="stat.breakdown">
              <dt class="sr-only">{{ stat.label }}</dt>
              <dd class="h-full">
                <RewardTotalsDialog :ready="dataReady" :report-range="reportRange" :totals="summary">
                  <template #trigger>
                    <button
                      type="button"
                      class="hover:bg-muted/50 focus-visible:outline-ring flex h-full w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 @md/wallet:p-3"
                    >
                      <span :class="cn('grid size-8 shrink-0 place-items-center rounded-lg', stat.tone)">
                        <SparklesIcon class="size-4" aria-hidden="true" />
                      </span>
                      <span class="flex min-w-0 flex-1 items-baseline justify-between gap-x-2 @md/wallet:block">
                        <span class="text-muted-foreground text-sm @md/wallet:block @md/wallet:text-xs">{{
                          stat.label
                        }}</span>
                        <span class="text-base font-semibold tabular-nums @md/wallet:text-lg">{{ stat.value }}</span>
                      </span>
                      <ChevronRightIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
                    </button>
                  </template>
                </RewardTotalsDialog>
              </dd>
            </template>
            <template v-else>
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
            </template>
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
                      <dt class="sr-only">{{ $t('creditCardRewardTotals.estimated') }}</dt>
                      <dd>
                        <RewardTotalsDialog
                          :ready="dataReady && card.rewardsModeled"
                          :report-range="reportRange"
                          :totals="summary.byCard.get(card.id)"
                        >
                          <template #trigger>
                            <button
                              type="button"
                              class="hover:bg-muted/50 focus-visible:outline-ring -ml-2 flex w-full items-center gap-1 rounded-md px-2 py-1 text-left focus-visible:outline-2"
                            >
                              <span class="min-w-0 flex-1">
                                <span class="text-muted-foreground block">{{
                                  $t('creditCardRewardTotals.estimated')
                                }}</span>
                                <span class="font-medium tabular-nums">{{
                                  dataReady && card.rewardsModeled
                                    ? formatBaseCurrency(summary.byCard.get(card.id)?.earned ?? 0)
                                    : '—'
                                }}</span>
                              </span>
                              <ChevronRightIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
                            </button>
                          </template>
                        </RewardTotalsDialog>
                      </dd>
                    </div>
                  </dl>

                  <IssuerPointsReport
                    v-if="card.pointReport"
                    :report="card.pointReport"
                    :from="format(reportStart, 'yyyy-MM-dd')"
                    :to="format(reportEnd, 'yyyy-MM-dd')"
                  />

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
                    <label v-if="!card.pointValuation" class="flex flex-wrap items-center gap-2 text-sm">
                      Point valuation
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
                    <details
                      v-if="card.rewardsModeled && summary.byCard.get(card.id)?.categories.size"
                      class="text-muted-foreground text-sm"
                    >
                      <summary class="w-fit cursor-pointer">Points by category</summary>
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
                      <details
                        v-for="{ rule, spending, spendShare, caps } in expandedRewardRules"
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
                            <span class="text-muted-foreground whitespace-nowrap tabular-nums">
                              {{
                                spending ? formatAmountByCurrencyCode(spending.spend, card.account.currencyCode) : '—'
                              }}
                            </span>
                          </span>
                        </summary>
                        <p class="text-muted-foreground mt-2">
                          {{ rule.detail || rule.categories.map((category) => categoryLabel({ category })).join(', ') }}
                        </p>
                        <div v-if="spendShare !== undefined" class="mt-3 flex items-center gap-2.5">
                          <div
                            class="bg-muted h-1.5 min-w-0 flex-1 overflow-hidden rounded-full"
                            role="meter"
                            :aria-label="$t('creditCardSpending.spendShareLabel', { category: rule.label })"
                            :aria-valuenow="spendShare"
                          >
                            <div class="bg-primary h-full rounded-full" :style="{ width: `${spendShare}%` }" />
                          </div>
                          <span class="text-muted-foreground text-xs tabular-nums">
                            {{ $t('creditCardSpending.spendShare', { percent: spendShare.toFixed(1) }) }}
                          </span>
                        </div>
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
                                  cap.confirmedReached && cap.confirmation
                                    ? $t('creditCardCaps.confirmedByYou', {
                                        date: format(
                                          parseISO(cap.confirmation),
                                          cap.confirmation.length === 10 ? 'MMM d' : 'MMM d, p',
                                        ),
                                      })
                                    : cap.remaining
                                      ? $t('creditCardCaps.estimatedRemaining', {
                                          amount: formatAmountByCurrencyCode(cap.remaining, 'USD'),
                                        })
                                      : 'Cap reached'
                                }}
                              </span>
                              <button
                                v-if="cap.overCap && cap.overCapTransactionIds?.size"
                                type="button"
                                class="text-primary inline-flex items-center gap-1 text-right hover:underline"
                                @click="
                                  viewRewardPurchases({
                                    label: `${rule.label} · ${cap.label} over cap`,
                                    transactionIds: cap.overCapTransactionIds,
                                    accounts: [card.id],
                                    period: cap.period,
                                    permalink: true,
                                  })
                                "
                              >
                                {{
                                  cap.confirmedReached
                                    ? $t('creditCardCaps.trackedOverCap', {
                                        amount: formatAmountByCurrencyCode(cap.overCap, 'USD'),
                                      })
                                    : `${formatAmountByCurrencyCode(cap.overCap, 'USD')} over cap`
                                }}
                                ·
                                {{ earnRate(card.product, card.product.baseRate) }}
                                <ArrowUpRightIcon class="size-3 shrink-0" aria-hidden="true" />
                              </button>
                            </div>
                            <Button
                              v-if="cap.confirmedReached || (reportIncludesToday && isSameDay(cap.period.to, today))"
                              variant="ghost-primary"
                              size="xs"
                              type="button"
                              :disabled="isPatchingCapConfirmation"
                              class="-ml-2"
                              @click="setCapConfirmation(cap.key, !cap.confirmedReached)"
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
                      <details class="group/reward border-border rounded-md border px-3 py-2 text-sm">
                        <summary class="cursor-pointer list-none font-medium [&::-webkit-details-marker]:hidden">
                          <span class="grid grid-cols-[auto_1fr_auto] items-baseline gap-x-1.5">
                            <ChevronRightIcon
                              class="mt-1 size-3.5 self-start group-open/reward:rotate-90"
                              aria-hidden="true"
                            />
                            <span>
                              {{ $t('creditCardSpending.baseRewards') }}
                              <span class="text-warning-text ml-1 text-xs whitespace-nowrap tabular-nums">{{
                                earnRate(card.product, card.product.baseRate)
                              }}</span>
                            </span>
                            <span class="text-muted-foreground whitespace-nowrap tabular-nums">
                              {{
                                dataReady && card.rewardsModeled
                                  ? formatAmountByCurrencyCode(
                                      summary.byCard.get(card.id)?.baseSpending.spend ?? 0,
                                      card.account.currencyCode,
                                    )
                                  : '—'
                              }}
                            </span>
                          </span>
                        </summary>
                        <Button
                          v-if="summary.byCard.get(card.id)?.baseSpending.transactionIds.size"
                          variant="link"
                          size="xs"
                          class="text-primary-text px-0"
                          @click="
                            viewRewardPurchases({
                              label: $t('creditCardSpending.baseRewards'),
                              transactionIds: summary.byCard.get(card.id)!.baseSpending.transactionIds,
                              accounts: [card.id],
                            })
                          "
                          >{{ $t('creditCardSpending.viewTransactions')
                          }}<ArrowUpRightIcon class="size-3" aria-hidden="true"
                        /></Button>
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
                  {{ $t(`creditCardSpending.groupTitles.${spendingGroup}`) }}
                </CardTitle>
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <p class="text-muted-foreground text-xs">{{ reportRange }}</p>
                  <div
                    :aria-label="$t('creditCardSpending.groupBy')"
                    class="bg-muted/60 inline-flex gap-0.5 rounded-lg p-0.5"
                    role="group"
                  >
                    <Button
                      v-for="group in spendingGroups"
                      :key="group"
                      size="sm"
                      class="px-2 text-xs"
                      :aria-pressed="spendingGroup === group"
                      :variant="spendingGroup === group ? 'secondary' : 'ghost'"
                      @click="spendingGroup = group"
                      >{{ $t(`creditCardSpending.groups.${group}`) }}</Button
                    >
                  </div>
                </div>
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
                        <th scope="col" class="text-left">
                          <span class="sr-only">{{ $t(`creditCardSpending.groups.${spendingGroup}`) }}</span>
                        </th>
                        <th scope="col" class="text-right">Spend</th>
                        <th scope="col" class="text-right">{{ $t('creditCardSpending.reward') }}</th>
                        <th scope="col" class="text-right" :title="$t('creditCardSpending.averageRateInfo')">
                          Avg. rate
                        </th>
                      </tr>
                    </thead>
                    <tbody class="divide-border divide-y">
                      <tr v-for="{ label, row } in rows" :key="label">
                        <th scope="row" class="py-2 pr-2 text-left text-xs font-medium">
                          <button
                            type="button"
                            class="text-primary inline-flex items-center gap-1 text-left hover:underline"
                            @click="
                              viewRewardPurchases({
                                label,
                                transactionIds: row.transactionIds,
                              })
                            "
                          >
                            {{ label }}
                            <ArrowUpRightIcon class="size-3 shrink-0" aria-hidden="true" />
                          </button>
                          <span
                            class="bg-muted mt-1 block h-1 w-full max-w-28 overflow-hidden rounded-full"
                            aria-hidden="true"
                          >
                            <span
                              class="bg-primary block h-full rounded-full"
                              :style="{ width: percent(row.spend, summary.spend) }"
                            />
                          </span>
                        </th>
                        <td class="pl-2 text-right tabular-nums">{{ formatBaseCurrency(row.spend) }}</td>
                        <td class="text-success-text pl-2 text-right tabular-nums">
                          <span
                            v-if="row.modeledSpend"
                            class="inline-flex items-center justify-end gap-1"
                            :title="$t(`creditCardSpending.${rewardEvidence(row)}`)"
                          >
                            <BadgeCheckIcon
                              v-if="row.verifiedSpend === row.modeledSpend"
                              class="size-3 shrink-0"
                              aria-hidden="true"
                            />
                            <CalculatorIcon v-else class="text-muted-foreground size-3 shrink-0" aria-hidden="true" />
                            <span>{{ formatBaseCurrency(row.earned) }}</span>
                            <span class="sr-only">{{ $t(`creditCardSpending.${rewardEvidence(row)}`) }}</span>
                          </span>
                          <span v-else>—</span>
                        </td>
                        <td class="text-muted-foreground pl-2 text-right text-xs tabular-nums">
                          {{ percent(row.earned, row.modeledSpend) }}
                        </td>
                      </tr>
                    </tbody>
                    <tfoot class="border-border border-t font-semibold">
                      <tr>
                        <th scope="row" class="py-2 text-left">{{ $t('creditCardSpending.purchaseTotal') }}</th>
                        <td class="text-right">{{ formatBaseCurrency(summary.spend) }}</td>
                        <td class="text-right">{{ formatBaseCurrency(purchaseRewards) }}</td>
                        <td class="text-right">{{ percent(purchaseRewards, summary.modeledSpend) }}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader class="px-4 pt-4 pb-3">
                <CardTitle class="flex items-center gap-2 text-base">
                  <SparklesIcon class="text-warning-text size-4" aria-hidden="true" />
                  {{ $t('dashboard.widgets.cardRewards.coverageTitle') }}
                </CardTitle>
              </CardHeader>
              <CardContent class="px-4 pb-4">
                <ScrollArea class="max-h-80" viewport-class="max-h-80 overscroll-contain-if-scrollable [&>div]:!block">
                  <CreditCardCoverage />
                </ScrollArea>
              </CardContent>
            </Card>
            <CreditCardPurchasePicker />
          </div>
        </div>
      </template>
      <CreditScoreHistory v-if="user && !isDemo" :key="user.id" :user-id="user.id" />
    </main>
  </PageWrapper>
</template>
