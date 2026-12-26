<script setup lang="ts">
import { Button } from '@/components/lib/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/lib/ui/card';
import { useFormatCurrency } from '@/composable/formatters';
import { useI18n } from 'vue-i18n';
import { GlobeIcon, SparklesIcon, ZapIcon } from '@lucide/vue';
import { computed, ref } from 'vue';

import { purchaseCategories, type PurchaseCategory } from '@bt/shared/credit-cards/card-catalog';
import { estimatePurchase } from '@bt/shared/credit-cards/rewards';
import { useCurrentCardRewards } from '../use-current-card-rewards';

defineProps<{ embedded?: boolean }>();
const { t } = useI18n();
const { formatAmountByCurrencyCode } = useFormatCurrency();
const category = ref<PurchaseCategory>('other');
const purchaseAmount = ref<number>();
const foreign = ref(false);
const validAmount = computed(() => Number.isFinite(purchaseAmount.value) && Number(purchaseAmount.value) >= 0.01);
const { modeledCards, loading, failed, usage, date, refetch } = useCurrentCardRewards({
  enabled: () => validAmount.value,
});
const comparisons = computed(() => {
  if (!validAmount.value || loading.value || failed.value) return [];
  const amount = Number(purchaseAmount.value);
  return modeledCards.value
    .map((card) => {
      const available = card.account.creditLimit > 0 ? Math.max(0, card.account.creditLimit - card.debt) : undefined;
      const reward = estimatePurchase({
        card,
        category: category.value,
        amount,
        date,
        foreign: foreign.value,
        usage: usage.value,
        prospective: true,
      });
      const fee = foreign.value ? (amount * (card.product?.foreignFee ?? 0)) / 100 : 0;
      return {
        id: card.id,
        name: card.name,
        fee,
        net: reward.earned - fee,
        overLimit: available !== undefined && amount + fee > available,
      };
    })
    .sort((a, b) => Number(a.overLimit) - Number(b.overLimit) || b.net - a.net);
});
const controlClass = 'border-input bg-background min-h-10 w-full min-w-0 rounded-md border px-3 py-1.5 text-sm';
</script>

<template>
  <component :is="embedded ? 'div' : Card" class="@container/purchase-picker min-w-0">
    <CardHeader v-if="!embedded" class="px-4 pt-4 pb-3">
      <CardTitle class="flex items-center gap-2 text-base">
        <ZapIcon class="text-warning-text size-4" aria-hidden="true" />
        {{ t('dashboard.widgets.cardRewards.pickerTitle') }}
      </CardTitle>
    </CardHeader>
    <component :is="embedded ? 'div' : CardContent" class="space-y-3" :class="embedded ? '' : 'px-4 pb-4'">
      <div class="grid min-w-0 gap-3 @sm/purchase-picker:grid-cols-2">
        <label class="grid min-w-0 gap-1.5 text-sm">
          {{ t('dashboard.widgets.cardRewards.purchaseCategory') }}
          <select v-model="category" :class="controlClass">
            <option value="other">{{ t('dashboard.widgets.cardRewards.other') }}</option>
            <option v-for="(item, key) in purchaseCategories" :key="key" :value="key">{{ item.label }}</option>
          </select>
        </label>
        <label class="grid min-w-0 gap-1.5 text-sm">
          {{ t('dashboard.widgets.cardRewards.amount') }}
          <input
            v-model.number="purchaseAmount"
            type="number"
            inputmode="decimal"
            min="0.01"
            step="0.01"
            placeholder="0.00"
            :class="controlClass"
          />
        </label>
      </div>
      <label class="text-muted-foreground flex min-h-8 w-fit items-center gap-2 text-sm">
        <input v-model="foreign" type="checkbox" class="accent-primary size-4" />
        <GlobeIcon class="size-3.5" aria-hidden="true" />
        {{ t('dashboard.widgets.cardRewards.foreign') }}
      </label>
      <p v-if="failed" class="text-destructive-text text-sm" role="alert">
        {{ t('dashboard.widgets.cardRewards.loadError') }}
        <Button v-if="modeledCards.length" variant="link" @click="refetch()">{{
          t('dashboard.widgets.cardRewards.retry')
        }}</Button>
      </p>
      <p v-else-if="loading" class="text-muted-foreground text-sm" role="status">
        {{ t('dashboard.widgets.cardRewards.loading') }}
      </p>
      <p v-else-if="!modeledCards.length" class="text-muted-foreground text-sm">
        {{ t('dashboard.widgets.cardRewards.noCards') }}
      </p>
      <template v-else-if="comparisons.length">
        <p class="text-muted-foreground text-xs">{{ t('dashboard.widgets.cardRewards.netRewards') }}</p>
        <ul class="divide-border divide-y" aria-live="polite">
          <li
            v-for="(item, index) in comparisons"
            :key="item.id"
            class="flex items-baseline justify-between gap-3 py-2 text-sm"
          >
            <span class="min-w-0">
              <span class="font-medium">{{ item.name }}</span>
              <span v-if="item.overLimit" class="text-destructive-text block text-xs">
                {{ t('dashboard.widgets.cardRewards.overLimit') }}
              </span>
              <span v-else-if="index === 0" class="text-success-text mt-0.5 flex items-center gap-1 text-xs">
                <SparklesIcon class="size-3" aria-hidden="true" /> {{ t('dashboard.widgets.cardRewards.topPick') }}
              </span>
            </span>
            <span class="shrink-0 text-right tabular-nums">
              {{ formatAmountByCurrencyCode({ amount: item.net, currencyCode: 'USD' }) }}
              <span v-if="item.fee" class="text-muted-foreground block text-xs">
                {{
                  t('dashboard.widgets.cardRewards.fee', {
                    amount: formatAmountByCurrencyCode({ amount: item.fee, currencyCode: 'USD' }),
                  })
                }}
              </span>
            </span>
          </li>
        </ul>
      </template>
    </component>
  </component>
</template>
