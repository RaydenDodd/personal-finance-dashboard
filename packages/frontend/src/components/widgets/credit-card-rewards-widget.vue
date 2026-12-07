<script setup lang="ts">
import { Button } from '@/components/lib/ui/button';
import CreditCardCoverage from '@/pages/credit-cards/components/credit-card-coverage.vue';
import { ROUTES_NAMES } from '@/routes/constants';
import { ArrowUpRightIcon, SparklesIcon } from '@lucide/vue';

import WidgetWrapper from './components/widget-wrapper.vue';
</script>

<template>
  <WidgetWrapper styled-scroll>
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
    <CreditCardCoverage />
  </WidgetWrapper>
</template>
