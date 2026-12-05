<script setup lang="ts">
import { Button } from '@/components/lib/ui/button';
import { purchaseCategories } from '@/pages/credit-cards/card-catalog';
import { estimatePurchase } from '@/pages/credit-cards/rewards';
import { useCurrentCardRewards } from '@/pages/credit-cards/use-current-card-rewards';
import { ROUTES_NAMES } from '@/routes/constants';
import { ArrowUpRightIcon, SparklesIcon } from '@lucide/vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import WidgetWrapper from './components/widget-wrapper.vue';

const { locale } = useI18n();
const percent = computed(() => new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 2 }));
const { modeledCards, loading, failed, usage, date, refetch } = useCurrentCardRewards();
const covered = computed(() => {
  if (loading.value || failed.value) return [];
  return Object.entries(purchaseCategories).flatMap(([id, category]) => {
    const bonusCards = modeledCards.value.flatMap((card) => {
      // A one-dollar purchase expresses the currently available bonus in cash terms.
      const reward = estimatePurchase({
        card,
        category: id as keyof typeof purchaseCategories,
        amount: 1,
        date,
        usage: usage.value,
        foreign: false,
        prospective: true,
      });
      return reward.bonusSpend > 0 ? [{ name: card.name, earned: reward.earned }] : [];
    });
    const best = bonusCards.sort((a, b) => b.earned - a.earned)[0];
    return best ? [{ id, category: category.label, ...best }] : [];
  });
});
</script>

<template>
  <WidgetWrapper :is-fetching="loading && !failed" content-class="gap-3">
    <template #title>
      <span class="flex items-center gap-2">
        <SparklesIcon class="text-warning-text size-4 shrink-0" aria-hidden="true" />
        {{ $t('dashboard.widgets.cardRewards.coverageTitle') }}
      </span>
    </template>
    <template #action>
      <Button as-child variant="ghost" size="icon-sm">
        <RouterLink
          :to="{ name: ROUTES_NAMES.creditCards }"
          :aria-label="$t('dashboard.widgets.cardRewards.openWallet')"
        >
          <ArrowUpRightIcon class="size-4" aria-hidden="true" />
        </RouterLink>
      </Button>
    </template>
    <p v-if="failed" class="text-destructive-text text-sm" role="alert">
      {{ $t('dashboard.widgets.cardRewards.loadError') }}
      <Button v-if="modeledCards.length" variant="link" @click="refetch()">{{
        $t('dashboard.widgets.cardRewards.retry')
      }}</Button>
    </p>
    <template v-else-if="!loading">
      <p v-if="!covered.length" class="text-muted-foreground text-sm">
        {{
          $t(modeledCards.length ? 'dashboard.widgets.cardRewards.noBonuses' : 'dashboard.widgets.cardRewards.noCards')
        }}
      </p>
      <template v-else>
        <p class="text-muted-foreground text-xs">{{ $t('dashboard.widgets.cardRewards.coverageHint') }}</p>
        <ul class="divide-border divide-y">
          <li v-for="entry in covered" :key="entry.id" class="flex items-center justify-between gap-2 py-2 text-sm">
            <div class="min-w-0">
              <p class="font-medium">{{ entry.category }}</p>
              <p class="text-muted-foreground text-xs">{{ entry.name }}</p>
            </div>
            <span class="bg-muted text-success-text shrink-0 rounded-full px-2 py-0.5 font-medium tabular-nums">
              {{ percent.format(entry.earned) }}
            </span>
          </li>
        </ul>
      </template>
    </template>
  </WidgetWrapper>
</template>
