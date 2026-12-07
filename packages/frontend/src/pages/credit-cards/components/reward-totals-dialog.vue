<script setup lang="ts">
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { useFormatCurrency } from '@/composable/formatters';
import { ArrowDownLeftIcon, BadgeCheckIcon, SparklesIcon } from '@lucide/vue';
import { computed } from 'vue';

const props = defineProps<{
  ready: boolean;
  reportRange: string;
  totals?: {
    earned: number;
    issuerCashCents: number;
    issuerCashPurchases: number;
    issuerBonusCents: number;
    posted: number;
  };
}>();

const { formatBaseCurrency, formatAmountByCurrencyCode } = useFormatCurrency();
const hasIssuerEvidence = computed(() => {
  const total = props.totals;
  return Boolean(total && (total.issuerCashCents || total.issuerCashPurchases || total.issuerBonusCents));
});
</script>

<template>
  <ResponsiveDialog dialog-content-class="sm:max-w-lg">
    <template #trigger>
      <slot name="trigger" />
    </template>
    <template #title>{{ $t('creditCardRewardTotals.breakdown') }}</template>
    <template #description>{{ reportRange }}</template>

    <dl class="divide-border divide-y">
      <div class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 pb-3">
        <dt class="flex items-center gap-2 text-sm font-medium">
          <SparklesIcon class="text-warning-text size-4 shrink-0" aria-hidden="true" />
          {{ $t('creditCardRewardTotals.estimated') }}
        </dt>
        <dd class="text-lg font-semibold tabular-nums">
          {{ ready ? formatBaseCurrency(totals?.earned ?? 0) : '—' }}
        </dd>
        <dd class="text-muted-foreground col-span-full mt-1 text-sm">
          {{ $t('creditCardRewardTotals.estimatedDescription') }}
        </dd>
        <dd class="col-span-full mt-1 text-sm">{{ $t('creditCardRewardTotals.estimatedExample') }}</dd>
      </div>

      <div class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 py-3">
        <dt class="flex items-center gap-2 text-sm font-medium">
          <BadgeCheckIcon class="text-success-text size-4 shrink-0" aria-hidden="true" />
          {{ $t('creditCardRewardTotals.issuer') }}
        </dt>
        <dd class="text-lg font-semibold tabular-nums">
          {{
            ready && hasIssuerEvidence ? formatAmountByCurrencyCode((totals?.issuerCashCents ?? 0) / 100, 'USD') : '—'
          }}
        </dd>
        <dd class="text-muted-foreground col-span-full mt-1 text-sm">
          {{ $t('creditCardRewardTotals.issuerDescription') }}
        </dd>
        <dd v-if="ready && !hasIssuerEvidence" class="text-muted-foreground col-span-full mt-1 text-sm">
          {{ $t('creditCardRewardTotals.noIssuerEvidence') }}
        </dd>
        <dd v-else-if="ready && totals?.issuerCashPurchases" class="text-muted-foreground col-span-full mt-1 text-sm">
          {{ $t('creditCardRewardTotals.issuerPurchaseCount', { count: totals.issuerCashPurchases.toLocaleString() }) }}
        </dd>
        <dd class="col-span-full mt-1 text-sm">{{ $t('creditCardRewardTotals.issuerExample') }}</dd>
      </div>

      <div class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 pt-3">
        <dt class="flex items-center gap-2 text-sm font-medium">
          <ArrowDownLeftIcon class="text-primary-text size-4 shrink-0" aria-hidden="true" />
          {{ $t('creditCardRewardTotals.posted') }}
        </dt>
        <dd class="text-lg font-semibold tabular-nums">
          {{ ready ? formatBaseCurrency(totals?.posted ?? 0) : '—' }}
        </dd>
        <dd class="text-muted-foreground col-span-full mt-1 text-sm">
          {{ $t('creditCardRewardTotals.postedDescription') }}
        </dd>
        <dd class="col-span-full mt-1 text-sm">{{ $t('creditCardRewardTotals.postedExample') }}</dd>
      </div>
    </dl>

    <template #footer="{ close }">
      <Button variant="secondary" @click="close">{{ $t('common.ui.close') }}</Button>
    </template>
  </ResponsiveDialog>
</template>
