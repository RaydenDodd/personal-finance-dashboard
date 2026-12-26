<script setup lang="ts">
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { useFormatCurrency } from '@/composable/formatters';
import { ArrowDownLeftIcon, SparklesIcon } from '@lucide/vue';

const props = defineProps<{
  ready: boolean;
  reportRange: string;
  totals?: {
    earned: number;
    issuerCashCents: number;
    issuerStatementPointsValue: number;
    estimatedPurchaseCashBack: number;
    posted: number;
    merchantOfferCredits: number;
  };
}>();

const { formatAmountByCurrencyCode } = useFormatCurrency();
const formatReward = (amount: number) =>
  props.ready ? formatAmountByCurrencyCode({ amount: amount, currencyCode: 'USD' }) : '—';
</script>

<template>
  <ResponsiveDialog dialog-content-class="sm:max-w-lg">
    <template #trigger>
      <slot name="trigger" />
    </template>
    <template #title>{{ $t('creditCardRewardTotals.breakdown') }}</template>
    <template #description>{{ reportRange }}</template>

    <dl class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-2 text-sm">
      <div class="col-span-full grid grid-cols-subgrid items-baseline">
        <dt class="flex items-center gap-2 text-sm font-medium">
          <SparklesIcon class="text-warning-text size-4 shrink-0" aria-hidden="true" />
          {{ $t('creditCardRewardTotals.earned') }}
        </dt>
        <dd class="text-right text-lg font-semibold tabular-nums">
          {{ formatReward(totals?.earned ?? 0) }}
        </dd>
      </div>

      <div class="col-span-full grid grid-cols-subgrid items-baseline">
        <dt>{{ $t('creditCardRewardTotals.issuerCash') }}</dt>
        <dd class="text-right tabular-nums">{{ formatReward((totals?.issuerCashCents ?? 0) / 100) }}</dd>
      </div>
      <div
        v-if="ready && totals?.issuerStatementPointsValue"
        class="col-span-full grid grid-cols-subgrid items-baseline"
      >
        <dt>{{ $t('creditCardRewardTotals.statementPoints') }}</dt>
        <dd class="text-right tabular-nums">{{ formatReward(totals.issuerStatementPointsValue) }}</dd>
      </div>
      <div class="col-span-full grid grid-cols-subgrid items-baseline">
        <dt>{{ $t('creditCardRewardTotals.estimatedPurchases') }}</dt>
        <dd class="text-right tabular-nums">{{ formatReward(totals?.estimatedPurchaseCashBack ?? 0) }}</dd>
        <dd class="text-muted-foreground col-span-full mt-1 text-xs">
          {{ $t('creditCardRewardTotals.estimatedPurchasesDescription') }}
        </dd>
      </div>

      <div class="border-border col-span-full mt-1 grid grid-cols-subgrid items-baseline border-t pt-3">
        <dt class="flex items-center gap-2 text-sm font-medium">
          <ArrowDownLeftIcon class="text-primary-text size-4 shrink-0" aria-hidden="true" />
          {{ $t('creditCardRewardTotals.posted') }}
        </dt>
        <dd class="text-right text-lg font-semibold tabular-nums">
          {{ formatReward(totals?.posted ?? 0) }}
        </dd>
        <dd class="text-muted-foreground col-span-full mt-1 text-xs">
          {{ $t('creditCardRewardTotals.postedDescription') }}
        </dd>
      </div>
      <div v-if="ready && totals?.merchantOfferCredits" class="col-span-full grid grid-cols-subgrid items-baseline">
        <dt>{{ $t('creditCardRewardTotals.merchantOffers') }}</dt>
        <dd class="text-right tabular-nums">{{ formatReward(totals.merchantOfferCredits) }}</dd>
      </div>
    </dl>

    <template #footer="{ close }">
      <Button variant="secondary" @click="close">{{ $t('common.ui.close') }}</Button>
    </template>
  </ResponsiveDialog>
</template>
