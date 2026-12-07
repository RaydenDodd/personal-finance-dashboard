<script setup lang="ts">
import { Button } from '@/components/lib/ui/button';
import { type PurchaseCategory, purchaseCategories } from '../card-catalog';
import { categoryLabel, estimatePurchase } from '../rewards';
import { useCurrentCardRewards } from '../use-current-card-rewards';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

const { locale } = useI18n();
const percent = computed(() => new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 2 }));
const { modeledCards, loading, failed, usage, date, refetch } = useCurrentCardRewards();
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
  if (loading.value || failed.value || !modeledCards.value.length) return [];
  const otherCategories = (Object.keys(purchaseCategories) as PurchaseCategory[]).filter((id) => !common.includes(id));
  return [...common, ...otherCategories, 'other' as const].flatMap((category) => {
    const rates = modeledCards.value.map((card) => {
      const reward = estimatePurchase({
        card,
        category,
        amount: 1,
        date,
        usage: usage.value,
        foreign: false,
        prospective: true,
      });
      return {
        name: card.name,
        earned: reward.earned,
        potential: reward.potentialRate / 100,
        hasBonus: reward.bonusSpend > 0,
      };
    });
    if (category !== 'other' && !common.includes(category) && !rates.some(({ hasBonus }) => hasBonus)) return [];
    const best = rates.reduce((highest, rate) => (rate.earned > highest.earned ? rate : highest));
    const bestBeforeCap = rates.reduce((highest, rate) => (rate.potential > highest.potential ? rate : highest));
    return [{ category, ...best, beforeCap: bestBeforeCap.potential > best.earned ? bestBeforeCap : undefined }];
  });
});
</script>

<template>
  <p v-if="loading" class="text-muted-foreground text-sm" role="status">
    {{ $t('dashboard.widgets.cardRewards.loading') }}
  </p>
  <p v-else-if="failed" class="text-destructive-text text-sm" role="alert">
    {{ $t('dashboard.widgets.cardRewards.loadError') }}
    <Button v-if="modeledCards.length" variant="link" @click="refetch()">{{
      $t('dashboard.widgets.cardRewards.retry')
    }}</Button>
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
            <p v-if="entry.beforeCap" class="text-muted-foreground text-xs">
              {{ $t('dashboard.widgets.cardRewards.beforeCap', { rate: percent.format(entry.beforeCap.potential) }) }}
              <template v-if="entry.beforeCap.name !== entry.name"> · {{ entry.beforeCap.name }} </template>
            </p>
          </div>
          <span class="bg-muted text-success-text shrink-0 rounded-full px-2 py-0.5 font-medium tabular-nums">
            {{ percent.format(entry.earned) }}
          </span>
        </li>
      </ul>
    </template>
  </template>
</template>
