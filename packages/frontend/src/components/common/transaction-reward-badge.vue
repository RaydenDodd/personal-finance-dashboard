<script setup lang="ts">
import { useFormatCurrency } from '@/composable/formatters';
import { transactionRewardsKey } from '@/pages/credit-cards/transaction-reward-display';
import type { RecordId } from '@bt/shared/types';
import { BadgeCheckIcon, CalculatorIcon } from '@lucide/vue';
import { computed, inject } from 'vue';

const props = defineProps<{ transactionId: RecordId; expanded?: boolean; valueOnly?: 'amount' | 'rate' }>();
const rewards = inject(transactionRewardsKey, null);
const reward = computed(() => rewards?.value.get(props.transactionId));
const { formatAmountByCurrencyCode } = useFormatCurrency();
const rate = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const displayAmount = computed(() => formatAmountByCurrencyCode(reward.value?.cashBack ?? 0, 'USD'));
const description = computed(() => {
  const item = reward.value;
  if (!item) return '';
  const basis = item.verified ? 'Issuer-verified cash back' : 'Estimated cash back';
  const overCap = item.overCapSpend
    ? `${formatAmountByCurrencyCode(item.overCapSpend, 'USD')} above the bonus cap`
    : '';
  const activity =
    item.issuerActivityPoints === undefined
      ? ''
      : `${rate.format(item.issuerActivityPoints)} points in issuer activity`;
  return [
    `${basis} ${displayAmount.value} (${rate.format(item.rate)}%)`,
    `Normal rate ${rate.format(item.potentialRate)}% before caps`,
    overCap,
    activity,
  ]
    .filter(Boolean)
    .join(' · ');
});
</script>

<template>
  <span v-if="valueOnly" :title="description || undefined" class="tabular-nums">
    <template v-if="reward">
      <span>{{ valueOnly === 'amount' ? displayAmount : `${rate.format(reward.rate)}%` }}</span>
      <span class="sr-only">{{ description }}</span>
    </template>
    <span v-else class="text-muted-foreground">—</span>
  </span>
  <div
    v-if="reward && expanded"
    class="border-border bg-muted/30 flex items-start gap-2 rounded-lg border px-3 py-2 text-sm"
  >
    <BadgeCheckIcon v-if="reward.verified" class="text-app-income-color mt-0.5 size-4 shrink-0" aria-hidden="true" />
    <CalculatorIcon v-else class="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
    <span>{{ description }}</span>
  </div>
  <div
    v-else-if="reward"
    class="text-muted-foreground flex items-center justify-end gap-1 text-[11px] leading-3.5 whitespace-nowrap tabular-nums"
    :title="description"
  >
    <span class="sr-only">{{ description }}</span>
    <BadgeCheckIcon v-if="reward.verified" class="text-app-income-color size-3 shrink-0" aria-hidden="true" />
    <CalculatorIcon v-else class="size-3 shrink-0" aria-hidden="true" />
    <span aria-hidden="true">{{ displayAmount }} · {{ rate.format(reward.rate) }}%</span>
    <span v-if="reward.overCapSpend" class="text-amber-500" aria-hidden="true">cap</span>
  </div>
</template>
