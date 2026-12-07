<script setup lang="ts">
import { type PurchaseCategory, purchaseCategories } from '@bt/shared/credit-cards/card-catalog';
import { categoryLabel, estimatePurchase } from '@bt/shared/credit-cards/rewards';
import { useCreditCardWallet } from '../use-credit-card-wallet';
import { format } from 'date-fns';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

const { locale } = useI18n();
const percent = computed(() => new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 2 }));
const { cards, isAccountsFetched, isAccountsError } = useCreditCardWallet();
const modeledCards = computed(() => cards.value.filter(({ rewardsModeled }) => rewardsModeled));
const date = format(new Date(), 'yyyy-MM-dd');
const usage = new Map<string, number>();
const common: readonly PurchaseCategory[] = [
  'groceries',
  'dining',
  'gas',
  'onlineRetail',
  'transit',
  'rideshare',
  'streaming',
  'pharmacy',
  'entertainment',
  'fitness',
  'airlines',
];

const covered = computed(() => {
  if (!modeledCards.value.length) return [];
  const otherCategories = (Object.keys(purchaseCategories) as PurchaseCategory[]).filter((id) => !common.includes(id));
  return [...common, ...otherCategories, 'other' as const].flatMap((category) => {
    const rates = modeledCards.value.map((card) => {
      const reward = estimatePurchase({
        card,
        category,
        amount: 1,
        date,
        usage,
        foreign: false,
      });
      return {
        name: card.name,
        rate: reward.potentialRate / 100,
        hasBonus: Boolean(reward.rule),
      };
    });
    if (category !== 'other' && !common.includes(category) && !rates.some(({ hasBonus }) => hasBonus)) return [];
    const best = rates.reduce((highest, card) => (card.rate > highest.rate ? card : highest));
    return [{ category, ...best }];
  });
});
</script>

<template>
  <p v-if="isAccountsError" class="text-destructive-text text-sm" role="alert">
    {{ $t('dashboard.widgets.cardRewards.loadError') }}
  </p>
  <p v-else-if="!isAccountsFetched" class="text-muted-foreground text-sm" role="status">
    {{ $t('dashboard.widgets.cardRewards.loading') }}
  </p>
  <template v-else>
    <p v-if="!covered.length" class="text-muted-foreground text-sm">
      {{ $t('dashboard.widgets.cardRewards.noCards') }}
    </p>
    <template v-else>
      <ul class="divide-border divide-y">
        <li v-for="entry in covered" :key="entry.category" class="flex items-center justify-between gap-2 py-2 text-sm">
          <div class="min-w-0">
            <p class="font-medium">
              {{
                entry.category === 'other'
                  ? $t('dashboard.widgets.cardRewards.everythingElse')
                  : categoryLabel({ category: entry.category })
              }}
            </p>
            <p class="text-muted-foreground text-xs">{{ entry.name }}</p>
          </div>
          <span class="bg-muted text-success-text shrink-0 rounded-full px-2 py-0.5 font-medium tabular-nums">
            {{ percent.format(entry.rate) }}
          </span>
        </li>
      </ul>
    </template>
  </template>
</template>
