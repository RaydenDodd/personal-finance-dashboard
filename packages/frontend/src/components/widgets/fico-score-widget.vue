<script setup lang="ts">
import SelectField from '@/components/fields/select-field.vue';
import { Button } from '@/components/lib/ui/button';
import CreditScoreChart from '@/pages/credit-cards/components/credit-score-chart.vue';
import CreditScoreGauge from '@/pages/credit-cards/components/credit-score-gauge.vue';
import { creditScoreSources, useCreditScoreHistory } from '@/pages/credit-cards/use-credit-score-history';
import { ROUTES_NAMES } from '@/routes/constants';
import { useUserStore } from '@/stores';
import { ArrowUpRightIcon, ChartNoAxesCombinedIcon, GaugeIcon } from '@lucide/vue';

import WidgetWrapper from './components/widget-wrapper.vue';

defineProps<{ chart?: boolean }>();
const userStore = useUserStore();
const { isPending, isError, refetch, selected, activeSource, history, latest, change } = useCreditScoreHistory({
  userId: () => (userStore.isDemo ? undefined : userStore.user?.id),
});
</script>

<template>
  <WidgetWrapper :is-fetching="!userStore.isDemo && isPending" content-class="gap-3">
    <template #title>
      <span class="flex items-center gap-2">
        <component
          :is="chart ? ChartNoAxesCombinedIcon : GaugeIcon"
          class="text-primary-text size-4 shrink-0"
          aria-hidden="true"
        />
        {{ $t(chart ? 'dashboard.widgets.fico.historyTitle' : 'dashboard.widgets.fico.title') }}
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
    <p v-if="userStore.isDemo" class="text-muted-foreground text-sm">{{ $t('dashboard.widgets.fico.noScores') }}</p>
    <p v-else-if="isError" class="text-destructive-text text-sm" role="alert">
      {{ $t('dashboard.widgets.fico.loadError') }}
      <Button variant="link" @click="refetch()">{{ $t('dashboard.widgets.cardRewards.retry') }}</Button>
    </p>
    <template v-else-if="!isPending">
      <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <SelectField
          :model-value="activeSource"
          :values="creditScoreSources"
          :label="$t('dashboard.widgets.fico.source')"
          size="sm"
          class="max-w-full"
          @update:model-value="selected = $event?.value"
        />
        <p v-if="chart && latest" class="text-muted-foreground text-xs">
          {{ activeSource.model }} · {{ activeSource.bureau }}
        </p>
      </div>
      <p v-if="!latest" class="text-muted-foreground text-sm">{{ $t('dashboard.widgets.fico.noScores') }}</p>
      <template v-else-if="chart">
        <CreditScoreChart v-if="history.length > 1" :observations="history" />
        <p v-else class="text-muted-foreground text-sm">{{ $t('dashboard.widgets.fico.needsMore') }}</p>
      </template>
      <CreditScoreGauge v-else :observation="latest" :source="activeSource" :change="change" />
    </template>
  </WidgetWrapper>
</template>
