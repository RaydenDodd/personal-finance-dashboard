<template>
  <PeriodSelector
    v-model="period"
    :presets="presets ?? quickPresets"
    :earliest-date="earliestDate"
    :variant="variant"
    :payday="payday"
    :fluid="fluid"
  >
    <template v-if="$slots['trigger-label']" #trigger-label="slotProps">
      <slot name="trigger-label" v-bind="slotProps" />
    </template>
  </PeriodSelector>
</template>

<script lang="ts" setup>
import type { DateSelectorPreset } from '@/components/lib/ui/date-selector';
import PeriodSelector from '@/components/lib/ui/date-selector/period-selector.vue';
import { useEarliestTransactionDate } from '@/composable/data-queries/earliest-transaction-date';
import { type Period, getPayPeriod } from '@/composable/use-period-navigation';
import { endOfYear, startOfYear, subMonths, subYears } from 'date-fns';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

const { t } = useI18n();

const props = withDefaults(
  defineProps<{
    modelValue: Period;
    presets?: DateSelectorPreset[];
    variant?: 'ghost' | 'solid';
    payday?: number;
    /** Shrinks with its container and truncates the label instead of holding a fixed minimum width. */
    fluid?: boolean;
  }>(),
  { variant: 'ghost', payday: 1 },
);

const emit = defineEmits<{
  'update:modelValue': [value: Period];
}>();

const period = computed({
  get: () => props.modelValue,
  set: (value: Period) => emit('update:modelValue', value),
});

const { earliestDate } = useEarliestTransactionDate();

const lastPayPeriods = (count: number) => (): Period => {
  const current = getPayPeriod({ date: new Date(), payday: props.payday });
  return { from: subMonths(current.from, count - 1), to: current.to };
};

const quickPresets = computed<DateSelectorPreset[]>(() => [
  ...(props.payday !== 1
    ? [{ label: t('analytics.cashFlow.periods.currentPayPeriod'), getValue: lastPayPeriods(1) }]
    : []),
  {
    label: t('analytics.cashFlow.periods.last3Months'),
    getValue: lastPayPeriods(3),
  },
  {
    label: t('analytics.cashFlow.periods.last6Months'),
    getValue: lastPayPeriods(6),
  },
  {
    label: t('analytics.cashFlow.periods.last12Months'),
    getValue: lastPayPeriods(12),
  },
  {
    label: t('analytics.cashFlow.periods.thisYear'),
    getValue: () => ({
      from: startOfYear(new Date()),
      to: new Date(),
    }),
  },
  {
    label: t('analytics.cashFlow.periods.previousYear'),
    getValue: () => {
      const prevYear = subYears(new Date(), 1);
      return {
        from: startOfYear(prevYear),
        to: endOfYear(prevYear),
      };
    },
  },
  {
    label: t('analytics.cashFlow.periods.allTime'),
    // Fallback start covers the case where the earliest-date query hasn't resolved:
    // far enough back to include any realistic personal-finance history.
    getValue: () => ({
      from: earliestDate.value ?? new Date(2000, 0, 1),
      to: new Date(),
    }),
  },
]);
</script>
