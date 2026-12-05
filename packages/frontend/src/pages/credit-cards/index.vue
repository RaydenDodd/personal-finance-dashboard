<script setup lang="ts">
import { loadTransactions } from '@/api/transactions';
import { VUE_QUERY_GLOBAL_PREFIXES } from '@/common/const/vue-query';
import { computeCreditUsed } from '@/common/utils/account-balance';
import PageWrapper from '@/components/common/page-wrapper.vue';
import InputField from '@/components/fields/input-field.vue';
import { Button } from '@/components/lib/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/lib/ui/card';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { useFormatCurrency } from '@/composable/formatters';
import { ROUTES_NAMES } from '@/routes/constants';
import { useAccountsStore, useCategoriesStore, useUserStore } from '@/stores';
import {
  ACCOUNT_CATEGORIES,
  ACCOUNT_TYPES,
  BANK_PROVIDER_TYPE,
  SORT_DIRECTIONS,
  TRANSACTION_SORT_FIELD,
  type TransactionModel,
} from '@bt/shared/types';
import { ChevronDownIcon, CreditCardIcon, ExternalLinkIcon } from '@lucide/vue';
import { useQuery } from '@tanstack/vue-query';
import { useStorage } from '@vueuse/core';
import { endOfDay, endOfYear, format, startOfMonth, startOfYear, subYears } from 'date-fns';
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';

import {
  type CardProduct,
  type ProductId,
  type PurchaseCategory,
  cardProducts,
  identifyProduct,
  purchaseCategories,
} from './card-catalog';
import { type CardPreferences, categoryLabel, estimatePurchase, summarizeRewards } from './rewards';

const controlClass = 'border-input bg-background min-h-9 rounded-md border px-3 py-1.5 text-sm';
const { activeAccounts, isAccountsFetched, isAccountsError } = storeToRefs(useAccountsStore());
const { categoriesMap, isFetched: categoriesFetched } = storeToRefs(useCategoriesStore());
const { user } = storeToRefs(useUserStore());
const { data: settings } = useUserSettings();
const { formatBaseCurrency, formatAmountByCurrencyCode } = useFormatCurrency();
const storageKey = computed(() => `credit-card-wallet:${user.value?.id ?? 'signed-out'}`);
const preferences = useStorage<Record<string, CardPreferences>>(storageKey, {});
const expanded = ref<string>();
const period = ref<'ytd' | 'month' | 'lastYear'>('ytd');
const category = ref<PurchaseCategory>('other');
const purchaseAmount = ref<number>();
const foreign = ref(false);
const today = new Date();
const todayKey = format(today, 'yyyy-MM-dd');
const thisYear = startOfYear(today);
const lastYear = startOfYear(subYears(today, 1));
const reportStart = computed(() =>
  period.value === 'month' ? startOfMonth(today) : period.value === 'lastYear' ? lastYear : thisYear,
);
const reportEnd = computed(() => (period.value === 'lastYear' ? endOfYear(lastYear) : today));
const fetchStart = computed(() => (period.value === 'lastYear' ? lastYear : thisYear));

const cards = computed(() =>
  activeAccounts.value
    .filter((account) => account.accountCategory === ACCOUNT_CATEGORIES.creditCard)
    .map((account) => {
      const pref = preferences.value[account.id];
      const productId =
        pref?.product && Object.hasOwn(cardProducts, pref.product)
          ? (pref.product as ProductId)
          : account.id === import.meta.env.VITE_ALTITUDE_GO_ACCOUNT_ID
            ? 'altitudeGo'
            : identifyProduct({ name: account.name });
      const product: CardProduct | undefined = productId ? cardProducts[productId] : undefined;
      const simpleFin =
        account.type === ACCOUNT_TYPES.simplefin || account.bankProviderType === BANK_PROVIDER_TYPE.SIMPLEFIN;
      const balanceIncludesCreditLimit = !simpleFin && account.type !== ACCOUNT_TYPES.system && account.creditLimit > 0;
      const balanceIsAvailableCredit = !simpleFin && Boolean(settings.value?.includeCreditLimitInStats);
      const balanceMode = { balanceIncludesCreditLimit, balanceIsAvailableCredit };
      return {
        id: account.id,
        account,
        product,
        productId,
        activations: pref?.activations,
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
const {
  data: transactions,
  isPending,
  isError,
  refetch,
} = useQuery({
  queryKey: computed(() => [
    VUE_QUERY_GLOBAL_PREFIXES.transactionChange,
    'credit-card-purchases',
    user.value?.id,
    accountIds.value,
    format(fetchStart.value, 'yyyy-MM-dd'),
    todayKey,
  ]),
  enabled: computed(() => accountIds.value.length > 0),
  staleTime: 60_000,
  queryFn: async ({ signal }) => {
    const rows: TransactionModel[] = [];
    const ids = accountIds.value;
    const from = fetchStart.value.toISOString();
    const to = endOfDay(today).toISOString();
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
  period.value === 'lastYear'
    ? summarizeRewards({ ...analyticsInput.value, from: format(thisYear, 'yyyy-MM-dd'), to: todayKey }).usage
    : summary.value.usage,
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
const percent = (value: number, total: number) => (total > 0 ? `${((100 * value) / total).toFixed(1)}%` : '—');
const earnRate = (product: CardProduct, rate: number) => (product.centsPerPoint ? `${rate}× points` : `${rate}% back`);
const stats = computed(() => [
  { label: 'Current debt', value: formatBaseCurrency(totalDebt.value), detail: 'All active cards' },
  {
    label: 'Total credit limit',
    value: totalLimit.value > 0 ? formatBaseCurrency(totalLimit.value) : '—',
    detail: unknownLimits.value ? `${unknownLimits.value} limits missing` : 'Across your wallet',
  },
  {
    label: 'Available credit',
    value: totalLimit.value > 0 ? formatBaseCurrency(unusedLimit.value) : '—',
    detail: `${percent(knownLimitDebt.value, totalLimit.value)} utilization on known limits`,
  },
  {
    label: 'Posted rewards credits',
    value: dataReady.value ? formatBaseCurrency(summary.value.posted) : '—',
    detail: 'Identified statement redemptions',
  },
  {
    label: 'Estimated reward value',
    value: dataReady.value ? formatBaseCurrency(summary.value.earned) : '—',
    detail: 'From modeled purchases',
  },
  {
    label: 'Average reward rate',
    value: dataReady.value ? percent(summary.value.earned, summary.value.modeledSpend) : '—',
    detail: 'Weighted by modeled spend',
  },
  {
    label: 'Category coverage',
    value: dataReady.value ? percent(summary.value.matched, summary.value.purchases) : '—',
    detail: `${summary.value.matched} of ${summary.value.purchases} purchases mapped`,
  },
  {
    label: 'Bonus capture',
    value: dataReady.value ? percent(summary.value.captured, summary.value.opportunities) : '—',
    detail: `${summary.value.captured} of ${summary.value.opportunities} purchases with a bonus opportunity`,
  },
]);

const comparisons = computed(() => {
  const amount = Number(purchaseAmount.value);
  if (!dataReady.value || !Number.isFinite(amount) || amount <= 0) return [];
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

function updateActivation(id: string, quarter: string, event: Event) {
  const value = (event.target as HTMLInputElement).value;
  updatePreferences(id, { activations: { ...preferences.value[id]?.activations, [quarter]: value } });
}
</script>

<template>
  <PageWrapper>
    <main class="@container/wallet mx-auto max-w-6xl space-y-7 pb-8">
      <header class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 class="text-3xl font-semibold tracking-tight">{{ $t('navigation.creditCards') }}</h1>
          <p class="text-muted-foreground mt-1 text-sm">Balances, payments and rewards across your wallet.</p>
        </div>
        <label v-if="cards.length" class="flex items-center gap-2 text-sm">
          Rewards period
          <select v-model="period" :class="controlClass">
            <option value="ytd">Year to date</option>
            <option value="month">This month</option>
            <option value="lastYear">Last calendar year</option>
          </select>
        </label>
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
        <div
          class="border-border divide-border grid divide-y rounded-xl border @md/wallet:grid-cols-2 @md/wallet:gap-3 @md/wallet:divide-y-0 @md/wallet:border-0 @3xl/wallet:grid-cols-4"
        >
          <Card
            v-for="stat in stats"
            :key="stat.label"
            class="@md/wallet:bg-card rounded-none border-0 bg-transparent shadow-none first:rounded-t-xl last:rounded-b-xl @md/wallet:rounded-xl @md/wallet:border @md/wallet:shadow-sm"
          >
            <CardContent class="flex items-baseline justify-between gap-4 px-4 py-3 @md/wallet:block">
              <p class="text-muted-foreground text-sm">{{ stat.label }}</p>
              <div class="text-right @md/wallet:mt-1 @md/wallet:text-left">
                <p class="text-xl font-semibold tabular-nums">{{ stat.value }}</p>
                <p class="text-muted-foreground text-xs">{{ stat.detail }}</p>
              </div>
            </CardContent>
          </Card>
        </div>

        <div class="grid items-start gap-4 @3xl/wallet:grid-cols-2">
          <Card>
            <CardHeader><CardTitle>Spend by rewards category</CardTitle></CardHeader>
            <CardContent>
              <p v-if="isError" class="text-destructive-text text-sm">
                Could not load card transactions. <Button variant="link" @click="refetch()">Retry</Button>
              </p>
              <p v-else-if="!dataReady" role="status" class="text-muted-foreground text-sm">
                Loading eligible transactions…
              </p>
              <p v-else-if="!rows.length" class="text-muted-foreground text-sm">No posted purchases in this period.</p>
              <div v-else class="overflow-x-auto">
                <table class="w-full text-sm">
                  <thead class="text-muted-foreground text-xs">
                    <tr>
                      <th scope="col" class="text-left">Category</th>
                      <th scope="col" class="text-right">Spend</th>
                      <th scope="col" class="text-right">Est. reward</th>
                      <th scope="col" class="text-right">Rate</th>
                    </tr>
                  </thead>
                  <tbody class="divide-border divide-y">
                    <tr v-for="[bucket, row] in rows" :key="bucket">
                      <th scope="row" class="py-2 pr-2 text-left font-medium">
                        {{ categoryLabel({ category: bucket }) }}
                      </th>
                      <td class="pl-2 text-right tabular-nums">{{ formatBaseCurrency(row.spend) }}</td>
                      <td class="pl-2 text-right tabular-nums">
                        {{ row.modeledSpend ? formatBaseCurrency(row.earned) : '—' }}
                      </td>
                      <td class="pl-2 text-right tabular-nums">{{ percent(row.earned, row.modeledSpend) }}</td>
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
              <p v-if="dataReady && summary.spend > 0" class="text-muted-foreground mt-3 text-xs">
                Estimates use issuer rules, imported merchant codes and MoneyMatter categories.
                {{ formatBaseCurrency(summary.modeledSpend) }} of spend has modeled rates. Posted credits count
                identifiable statement redemptions. SimpleFIN history may cover only part of this period.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Which card should I use?</CardTitle></CardHeader>
            <CardContent class="space-y-4">
              <div class="grid gap-3 @sm/wallet:grid-cols-2">
                <label class="grid gap-1.5 text-sm"
                  >Purchase category
                  <select v-model="category" :class="controlClass">
                    <option value="other">Other</option>
                    <option v-for="(item, key) in purchaseCategories" :key="key" :value="key">{{ item.label }}</option>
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
              <label class="flex items-center gap-2 text-sm"
                ><input v-model="foreign" type="checkbox" class="accent-primary" /> Foreign purchase</label
              >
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
                    <span v-else-if="index === 0" class="text-muted-foreground block text-xs"
                      >Highest estimated net rewards</span
                    >
                  </span>
                  <span class="text-right tabular-nums">
                    {{ formatAmountByCurrencyCode(item.net, 'USD') }}
                    <span v-if="item.fee" class="text-muted-foreground block text-xs"
                      >{{ formatAmountByCurrencyCode(item.fee, 'USD') }} fee</span
                    >
                  </span>
                </li>
              </ul>
              <p class="text-muted-foreground text-xs">
                Uses today’s rates, recorded activation dates and remaining estimated caps. Merchant coding and issuer
                terms determine the actual reward.
              </p>
            </CardContent>
          </Card>
        </div>

        <section aria-labelledby="wallet-heading" class="space-y-4">
          <h2 id="wallet-heading" class="text-xl font-semibold">Your wallet</h2>
          <div class="mx-auto max-w-4xl">
            <article
              v-for="(card, index) in cards"
              :key="card.id"
              :class="index ? '-mt-7' : ''"
              class="relative pb-9 last:pb-0"
            >
              <button
                type="button"
                class="border-border bg-card hover:bg-accent/70 focus-visible:ring-ring relative flex w-full items-center gap-4 rounded-xl border p-3 text-left shadow-sm outline-none focus-visible:ring-2 @md/wallet:gap-5 @md/wallet:p-4"
                :aria-expanded="expanded === card.id"
                :aria-controls="`wallet-${card.id}`"
                @click="expanded = expanded === card.id ? undefined : card.id"
              >
                <img
                  v-if="card.product?.art"
                  :src="`/credit-cards/${card.product.art}`"
                  alt=""
                  class="aspect-[1.59] w-28 shrink-0 rounded-md object-contain @md/wallet:w-48"
                />
                <span
                  v-else
                  class="bg-muted text-muted-foreground grid aspect-[1.59] w-28 shrink-0 place-items-center rounded-md @md/wallet:w-48"
                  ><CreditCardIcon class="size-7"
                /></span>
                <span class="min-w-0 flex-1">
                  <span class="block font-semibold @md/wallet:text-lg">{{ card.name }}</span>
                  <span v-if="card.simpleFin" class="text-muted-foreground block text-xs">SimpleFIN</span>
                  <span class="text-muted-foreground mt-1 block text-xs"
                    >{{ formatAmountByCurrencyCode(card.debt, card.account.currencyCode) }} owed</span
                  >
                  <span v-if="card.pref?.dueDate" class="text-muted-foreground block text-xs"
                    >Payment due {{ format(card.pref.dueDate, 'MMM d, yyyy') }}</span
                  >
                </span>
                <ChevronDownIcon
                  class="size-5 shrink-0 transition-transform"
                  :class="{ 'rotate-180': expanded === card.id }"
                />
              </button>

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
                    {{ card.account.name }} <ExternalLinkIcon class="size-3.5" />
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
                    <dt class="text-muted-foreground">Est. rewards in period</dt>
                    <dd class="font-medium">
                      {{
                        dataReady &&
                        card.product &&
                        card.account.currencyCode === 'USD' &&
                        !card.account.excludeFromStats
                          ? formatBaseCurrency(summary.byCard.get(card.id)?.earned ?? 0)
                          : '—'
                      }}
                    </dd>
                    <dd
                      v-if="dataReady && card.product?.centsPerPoint && summary.byCard.has(card.id)"
                      class="text-muted-foreground text-xs"
                    >
                      {{ Math.round(summary.byCard.get(card.id)?.units ?? 0).toLocaleString() }} points
                    </dd>
                  </div>
                </dl>

                <div class="border-border space-y-3 border-t pt-4">
                  <h3 class="font-semibold">Statement & rewards balance</h3>
                  <p class="text-muted-foreground text-xs">
                    Update these from your issuer’s statement. Entries are saved in this browser.
                  </p>
                  <div class="grid gap-3 @md/wallet:grid-cols-2">
                    <InputField
                      label="Payment due"
                      type="date"
                      :model-value="card.pref?.dueDate ?? ''"
                      @update:model-value="updatePreferences(card.id, { dueDate: String($event ?? '') })"
                    />
                    <InputField
                      :label="`Statement balance (${card.account.currencyCode})`"
                      type="number"
                      only-positive
                      step="0.01"
                      :model-value="card.pref?.statementBalance ?? ''"
                      @update:model-value="updatePreferences(card.id, { statementBalance: String($event ?? '') })"
                    />
                    <InputField
                      :label="`Minimum due (${card.account.currencyCode})`"
                      type="number"
                      only-positive
                      step="0.01"
                      :model-value="card.pref?.minimumDue ?? ''"
                      @update:model-value="updatePreferences(card.id, { minimumDue: String($event ?? '') })"
                    />
                    <InputField
                      :label="`${card.product?.unit ?? 'Rewards'} balance`"
                      type="number"
                      only-positive
                      :step="card.product?.centsPerPoint ? 1 : 0.01"
                      :model-value="card.pref?.rewardBalance ?? ''"
                      @update:model-value="updatePreferences(card.id, { rewardBalance: String($event ?? '') })"
                    />
                  </div>
                </div>

                <template v-if="card.product">
                  <div class="border-border space-y-2 border-t pt-4">
                    <h3 class="font-semibold">Rewards categories</h3>
                    <p class="text-muted-foreground text-sm">
                      {{ earnRate(card.product, card.product.baseRate) }} on other eligible purchases.
                    </p>
                    <details
                      v-for="rule in card.product.rules"
                      :key="rule.label"
                      class="border-border rounded-md border px-3 py-2 text-sm"
                    >
                      <summary class="cursor-pointer font-medium">
                        {{ rule.label }} · {{ earnRate(card.product, rule.rate) }}
                      </summary>
                      <p class="text-muted-foreground mt-2">{{ rule.detail }}</p>
                      <p v-if="rule.cap" class="mt-1">
                        Bonus cap {{ formatAmountByCurrencyCode(rule.cap, 'USD') }} in eligible spend
                        {{ rule.quarter || rule.quarterlyCap ? 'per quarter' : 'per calendar year' }}.
                      </p>
                      <label v-if="rule.quarter" class="mt-2 flex flex-wrap items-center gap-2">
                        Activation date
                        <input
                          :class="controlClass"
                          type="date"
                          :value="card.pref?.activations?.[rule.quarter] ?? ''"
                          :min="`${rule.quarter}-01`"
                          @input="updateActivation(card.id, rule.quarter, $event)"
                        />
                      </label>
                    </details>
                  </div>
                  <div class="border-border space-y-2 border-t pt-4">
                    <h3 class="font-semibold">How to redeem</h3>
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
      </template>
    </main>
  </PageWrapper>
</template>
