<script setup lang="ts">
import { Button } from '@/components/lib/ui/button';
import type { DateSelectorPreset } from '@/components/lib/ui/date-selector';
import PeriodSelector from '@/components/lib/ui/date-selector/period-selector.vue';
import WidgetHeaderControls from '@/components/widgets/components/widget-header-controls.vue';
import type { Period } from '@/composable/use-period-navigation';
import {
  payrollRange,
  payrollToday,
  shiftPayrollRange,
  type PayrollRange,
  type PayrollRangePreset,
} from '@/pages/income-management/payroll/date-range';
import LegacyDateRange from '@/pages/income-management/payroll/date-range.vue';
import { endOfDay, format, min, parseISO } from 'date-fns';
import { computed, inject, type Ref } from 'vue';

const model = defineModel<PayrollRange>({ required: true });
const props = defineProps<{ earliest: string; compact?: boolean; widget?: boolean }>();
const fullPage = inject('investment-full-page', false);
const shortcutsTarget = inject<Ref<HTMLElement | null> | null>('investment-period-shortcuts', null);
const calendarOptions = [
  ['1d', '1D'],
  ['1w', '1W'],
  ['1m', '1M'],
  ['3m', '3M'],
  ['6m', '6M'],
  ['ytd', 'YTD'],
  ['1y', '1Y'],
  ['2y', '2Y'],
  ['5y', '5Y'],
  ['all', 'MAX'],
] as const;
const shortcutIds = new Set<PayrollRangePreset>(['1d', '1w', '1m', 'ytd', 'all']);
const shortcuts = calendarOptions.filter(([id]) => shortcutIds.has(id));

const toPeriod = ({ from, through }: PayrollRange): Period => ({
  from: parseISO(from),
  to: endOfDay(parseISO(through)),
});
const period = computed(() => toPeriod(model.value));
const earliestDate = computed(() => parseISO(props.earliest));
const presets = computed<DateSelectorPreset[]>(() =>
  calendarOptions.map(([id, label]) => ({
    id,
    label,
    getValue: () => toPeriod(payrollRange(id, undefined, props.earliest)),
  })),
);
const shifted = computed(() => ({
  previous: shiftPayrollRange(model.value, -1),
  next: shiftPayrollRange(model.value, 1),
}));
const navigation = computed(() => ({
  previous: shifted.value.previous === model.value ? null : toPeriod(shifted.value.previous),
  next: shifted.value.next === model.value ? null : toPeriod(shifted.value.next),
}));
function choose(id: PayrollRangePreset) {
  model.value = payrollRange(id, undefined, props.earliest);
}
function setPeriod(value: Period, preset?: DateSelectorPreset) {
  const id = calendarOptions.find(([id]) => id === preset?.id)?.[0];
  if (id) {
    choose(id);
    return;
  }
  const from = format(value.from, 'yyyy-MM-dd');
  const through = format(min([value.to, parseISO(payrollToday())]), 'yyyy-MM-dd');
  if (from <= through) model.value = { preset: 'custom', from, through };
}
</script>

<template>
  <component :is="widget ? WidgetHeaderControls : 'div'" v-if="fullPage">
    <div class="flex min-w-0 flex-wrap items-center gap-1.5" data-chart-controls data-testid="investment-date-range">
      <PeriodSelector
        class="w-64 max-w-full @md/widget-header:w-72"
        :model-value="period"
        :earliest-date="earliestDate"
        :presets="presets"
        :navigation="navigation"
        label="Date range"
        trigger-label="Choose investment date range"
        show-presets-on-day
        fluid
        @update:model-value="setPeriod"
        @navigate="model = $event === -1 ? shifted.previous : shifted.next"
      />
      <slot name="actions" />
    </div>
    <Teleport v-if="widget && shortcutsTarget" :to="shortcutsTarget">
      <div
        class="bg-muted/60 inline-flex shrink-0 gap-0.5 rounded-lg p-0.5"
        role="group"
        aria-label="Investment period shortcuts"
        data-chart-controls
      >
        <Button
          v-for="[id, label] in shortcuts"
          :key="id"
          size="sm"
          class="px-2 text-xs"
          :variant="model.preset === id ? 'secondary' : 'ghost'"
          :aria-pressed="model.preset === id"
          @click="choose(id)"
          >{{ label }}</Button
        >
      </div>
    </Teleport>
  </component>
  <LegacyDateRange v-else v-model="model" :earliest="earliest" :compact="compact" subject="investment">
    <template #actions><slot name="actions" /></template>
  </LegacyDateRange>
</template>
