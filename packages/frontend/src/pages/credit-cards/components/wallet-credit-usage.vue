<script setup lang="ts">
import type { creditUsage, summarizeCreditUsage } from '@/common/utils/credit-utilization';
import AccountLogo from '@/components/common/account-logo.vue';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/lib/ui/card';
import { useFormatCurrency } from '@/composable/formatters';
import { ROUTES_NAMES } from '@/routes/constants';
import type { AccountModel } from '@bt/shared/types';
import { CreditCardIcon } from '@lucide/vue';
import { computed } from 'vue';

const props = defineProps<{
  cards: { id: string; name: string; account: AccountModel; debt: number; usage?: ReturnType<typeof creditUsage> }[];
  totals: ReturnType<typeof summarizeCreditUsage>;
}>();
const { formatBaseCurrency, formatAmountByCurrencyCode } = useFormatCurrency();
const ranked = computed(() =>
  [...props.cards].sort((a, b) => (b.usage?.utilization ?? -1) - (a.usage?.utilization ?? -1)),
);
</script>

<template>
  <Card id="credit-utilization" class="@container/usage">
    <CardHeader class="flex-row flex-wrap items-center justify-between gap-2 space-y-0 px-4 py-3 sm:py-3">
      <CardTitle class="flex items-center gap-2 text-base">
        <CreditCardIcon class="text-primary-text size-4 shrink-0" aria-hidden="true" />
        {{ $t('dashboard.widgets.creditUtilization.title') }}
      </CardTitle>
      <span class="text-muted-foreground text-xs">Current balances</span>
    </CardHeader>
    <CardContent class="space-y-3 px-4 pb-3">
      <div v-if="totals.usage" class="space-y-2">
        <div class="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 tabular-nums">
          <span :class="totals.usage.colors.text" class="text-2xl font-bold tracking-tight"
            >{{ totals.usage.label }}<span class="sr-only"> used</span></span
          >
          <span class="text-sm font-medium"
            >{{ formatBaseCurrency(totals.used) }}
            <span class="text-muted-foreground">of {{ formatBaseCurrency(totals.limit) }}</span></span
          >
        </div>
        <div class="bg-muted h-2 overflow-hidden rounded-full" aria-hidden="true">
          <div class="h-full rounded-full" :class="totals.usage.colors.bg" :style="{ width: totals.usage.width }" />
        </div>
      </div>
      <p v-if="totals.missing" class="text-muted-foreground text-xs">
        Cards without a limit are excluded from total utilization.
      </p>
      <ul class="divide-border divide-y">
        <li v-for="card in ranked" :key="card.id">
          <RouterLink
            :to="{ name: ROUTES_NAMES.account, params: { id: card.id } }"
            class="hover:bg-hover focus-visible:ring-ring -mx-2 grid gap-1.5 rounded-md px-2 py-2.5 text-sm focus-visible:ring-2"
          >
            <div
              class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 @lg/usage:grid-cols-[minmax(0,1fr)_auto_auto]"
            >
              <span class="flex min-w-0 items-center gap-2 font-medium">
                <AccountLogo :account="card.account" class="size-5 shrink-0" />
                <span class="wrap-anywhere"
                  >{{ card.name
                  }}<span
                    v-if="card.name !== card.account.name && card.account.name.match(/\(\d{4}\)$/)"
                    class="text-muted-foreground ml-1"
                  >
                    {{ card.account.name.slice(-6) }}</span
                  ></span
                >
              </span>
              <span class="text-muted-foreground col-span-2 text-xs tabular-nums @lg/usage:col-span-1">
                {{ formatAmountByCurrencyCode({ amount: card.debt, currencyCode: card.account.currencyCode }) }}
                <template v-if="card.usage">
                  of
                  {{
                    formatAmountByCurrencyCode({
                      amount: card.account.creditLimit,
                      currencyCode: card.account.currencyCode,
                    })
                  }}</template
                >
                <template v-else> used</template>
              </span>
              <span
                class="col-start-2 row-start-1 text-right font-semibold tabular-nums @lg/usage:col-start-3"
                :class="card.usage?.colors.text ?? 'text-muted-foreground text-xs'"
                >{{ card.usage?.label ?? 'Limit unknown' }}</span
              >
            </div>
            <div v-if="card.usage" class="bg-muted h-1.5 overflow-hidden rounded-full" aria-hidden="true">
              <div class="h-full rounded-full" :class="card.usage.colors.bg" :style="{ width: card.usage.width }" />
            </div>
          </RouterLink>
        </li>
      </ul>
    </CardContent>
  </Card>
</template>
