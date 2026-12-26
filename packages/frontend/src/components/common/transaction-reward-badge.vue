<script setup lang="ts">
import { useFormatCurrency } from '@/composable/formatters';
import { displayedRewardRate } from '@bt/shared/credit-cards/rewards';
import { transactionRewardsKey } from '@/pages/credit-cards/transaction-reward-display';
import type { RecordId } from '@bt/shared/types';
import { BadgeCheckIcon, CalculatorIcon } from '@lucide/vue';
import { computed, inject } from 'vue';

const props = defineProps<{ transactionId: RecordId; expanded?: boolean; valueOnly?: 'amount' | 'rate' }>();
const rewards = inject(transactionRewardsKey, null);
const reward = computed(() => rewards?.value.get(props.transactionId));
const { formatAmountByCurrencyCode } = useFormatCurrency();
const rate = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const displayAmount = computed(() =>
  formatAmountByCurrencyCode({ amount: reward.value?.cashBack ?? 0, currencyCode: 'USD' }),
);
const displayRate = computed(() => (reward.value ? `${rate.format(displayedRewardRate(reward.value))}%` : ''));
const displayEffectiveRate = computed(() => (reward.value ? `${rate.format(reward.value.rate)}%` : ''));
const displayPotentialRate = computed(() => (reward.value ? `${rate.format(reward.value.potentialRate)}%` : ''));
const description = computed(() => {
  const item = reward.value;
  if (!item) return '';
  const basis = item.verified ? 'Issuer-verified cash back' : 'Estimated cash back';
  const overCap = item.overCapSpend
    ? `${formatAmountByCurrencyCode({ amount: item.overCapSpend, currencyCode: 'USD' })} above the bonus cap`
    : '';
  const activity =
    item.issuerActivityPoints === undefined
      ? ''
      : `${rate.format(item.issuerActivityPoints)} points in issuer activity`;
  return [
    `${basis} ${displayAmount.value} (${displayRate.value})`,
    displayEffectiveRate.value !== displayRate.value ? `Effective rate ${displayEffectiveRate.value}` : '',
    `Normal rate ${rate.format(item.potentialRate)}% before caps`,
    overCap,
    activity,
  ]
    .filter(Boolean)
    .join(' · ');
});
</script>

<template>
  <span v-if="valueOnly" class="inline-flex items-center gap-1 tabular-nums">
    <template v-if="reward">
      <BadgeCheckIcon
        v-if="valueOnly === 'amount' && reward.verified"
        class="text-app-income-color size-3 shrink-0"
        aria-hidden="true"
      />
      <span>{{ valueOnly === 'amount' ? displayAmount : displayRate }}</span>
      <span v-if="valueOnly === 'amount'" class="sr-only">
        {{
          $t(
            reward.verified
              ? 'dialogs.manageTransaction.rewards.verified'
              : 'dialogs.manageTransaction.rewards.estimated',
          )
        }}
      </span>
    </template>
    <span v-else class="text-muted-foreground">—</span>
  </span>
  <dl v-else-if="reward && expanded" class="mb-4 grid grid-cols-2 gap-x-3 gap-y-2 text-sm tabular-nums">
    <div>
      <dt class="text-muted-foreground">{{ $t('transactions.table.columns.cashBackAmount') }}</dt>
      <dd class="flex flex-wrap items-center gap-1 font-medium">
        <BadgeCheckIcon v-if="reward.verified" class="text-app-income-color size-3.5 shrink-0" aria-hidden="true" />
        <span>{{ displayAmount }}</span>
        <span v-if="reward.verified" class="sr-only">{{ $t('dialogs.manageTransaction.rewards.verified') }}</span>
        <span v-else class="text-muted-foreground text-xs font-normal">{{
          $t('dialogs.manageTransaction.rewards.estimated')
        }}</span>
      </dd>
    </div>
    <div>
      <dt class="text-muted-foreground">{{ $t('transactions.table.columns.cashBackRate') }}</dt>
      <dd class="font-medium">{{ displayRate }}</dd>
    </div>
    <div v-if="displayEffectiveRate !== displayRate">
      <dt class="text-muted-foreground">{{ $t('dialogs.manageTransaction.rewards.effectiveRate') }}</dt>
      <dd class="font-medium">{{ displayEffectiveRate }}</dd>
    </div>
    <div v-if="displayPotentialRate !== displayRate">
      <dt class="text-muted-foreground">{{ $t('dialogs.manageTransaction.rewards.rateBeforeCaps') }}</dt>
      <dd class="font-medium">{{ displayPotentialRate }}</dd>
    </div>
    <div v-if="reward.overCapSpend">
      <dt class="text-muted-foreground">{{ $t('dialogs.manageTransaction.rewards.spendAboveCap') }}</dt>
      <dd class="font-medium">
        {{ formatAmountByCurrencyCode({ amount: reward.overCapSpend, currencyCode: 'USD' }) }}
      </dd>
    </div>
    <div v-if="reward.issuerActivityPoints !== undefined">
      <dt class="text-muted-foreground">{{ $t('dialogs.manageTransaction.rewards.issuerPoints') }}</dt>
      <dd class="font-medium">{{ rate.format(reward.issuerActivityPoints) }}</dd>
    </div>
  </dl>
  <div
    v-else-if="reward"
    class="text-muted-foreground flex items-center justify-end gap-1 text-[11px] leading-3.5 whitespace-nowrap tabular-nums"
    :title="description"
  >
    <span class="sr-only">{{ description }}</span>
    <BadgeCheckIcon v-if="reward.verified" class="text-app-income-color size-3 shrink-0" aria-hidden="true" />
    <CalculatorIcon v-else class="size-3 shrink-0" aria-hidden="true" />
    <span aria-hidden="true">{{ displayAmount }} · {{ displayRate }}</span>
    <span v-if="reward.overCapSpend" class="text-amber-500" aria-hidden="true">cap</span>
  </div>
</template>
