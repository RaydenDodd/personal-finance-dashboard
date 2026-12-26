<script setup lang="ts">
import SelectField from '@/components/fields/select-field.vue';
import { Button } from '@/components/lib/ui/button';
import CreditScoreChart from '@/pages/credit-cards/components/credit-score-chart.vue';
import CreditScoreGauge from '@/pages/credit-cards/components/credit-score-gauge.vue';
import { scoreViews, useCreditScoreHistory } from '@/pages/credit-cards/use-credit-score-history';
import { ROUTES_NAMES } from '@/routes/constants';
import { useUserStore } from '@/stores';
import { ArrowUpRightIcon, ChartNoAxesCombinedIcon, GaugeIcon } from '@lucide/vue';
import { format, parseISO } from 'date-fns';

import WidgetWrapper from './components/widget-wrapper.vue';

defineProps<{ chart?: boolean }>();
const userStore = useUserStore();
const { isPending, isError, refetch, view, showingReports, lenderScores, activeSource, history, latest, change } =
  useCreditScoreHistory({
    userId: () => (userStore.isDemo ? undefined : userStore.user?.id),
  });
</script>

<template>
  <WidgetWrapper :is-fetching="!userStore.isDemo && isPending" styled-scroll content-class="gap-2">
    <template #title>
      <span class="flex items-center gap-2">
        <component
          :is="chart ? ChartNoAxesCombinedIcon : GaugeIcon"
          class="text-primary-text size-4 shrink-0"
          aria-hidden="true"
        />
        {{
          showingReports
            ? 'Official reports'
            : $t(chart ? 'dashboard.widgets.fico.historyTitle' : 'dashboard.widgets.fico.title')
        }}
      </span>
    </template>
    <template #controls>
      <SelectField
        v-if="!userStore.isDemo && !isPending && !isError"
        v-model="view"
        :values="scoreViews"
        :trigger-label="$t('dashboard.widgets.fico.source')"
        size="sm"
        class="max-w-full min-w-0"
      />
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
      <template v-if="showingReports">
        <p v-if="!lenderScores.length" class="text-muted-foreground text-sm">No lender reports saved.</p>
        <ul v-else class="divide-border divide-y">
          <li v-for="item in lenderScores" :key="item.source" class="flex items-center justify-between gap-2 py-2">
            <div class="min-w-0 text-sm wrap-anywhere">
              <p class="font-medium">{{ item.issuer }}</p>
              <p class="text-muted-foreground text-xs">{{ [item.bureau, item.model].filter(Boolean).join(' · ') }}</p>
              <p class="text-muted-foreground text-xs">
                {{ item.scoreDate ? 'As of' : 'Recorded' }}
                {{ format(parseISO(item.scoreDate ?? item.date), 'MMM d, yyyy') }}
              </p>
            </div>
            <strong class="text-xl tabular-nums">{{ item.score }}</strong>
          </li>
        </ul>
      </template>
      <p v-else-if="!latest" class="text-muted-foreground text-sm">{{ $t('dashboard.widgets.fico.noScores') }}</p>
      <template v-else-if="chart">
        <p class="text-muted-foreground text-right text-xs">{{ activeSource.model }} · {{ activeSource.bureau }}</p>
        <CreditScoreChart v-if="history.length > 1" :observations="history" fill />
        <p v-else class="text-muted-foreground text-sm">{{ $t('dashboard.widgets.fico.needsMore') }}</p>
      </template>
      <CreditScoreGauge v-else centered :observation="latest" :source="activeSource" :change="change" />
    </template>
  </WidgetWrapper>
</template>
