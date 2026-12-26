<script setup lang="ts">
import Button from '@/components/lib/ui/button/Button.vue';
import { type Period, usePeriodNavigation } from '@/composable/use-period-navigation';
import { cn } from '@/lib/utils';
import { CalendarIcon, ChevronLeft, ChevronRight } from '@lucide/vue';
import { isAfter } from 'date-fns';
import { computed } from 'vue';

import DateSelector from './date-selector.vue';
import type { DateSelectorPreset } from './types';

const props = withDefaults(
  defineProps<{
    modelValue: Period;
    presets?: DateSelectorPreset[];
    earliestDate?: Date;
    variant?: 'ghost' | 'solid';
    payday?: number;
    fluid?: boolean;
    label?: string;
    showPresetsOnDay?: boolean;
    triggerLabel?: string;
    navigation?: { previous: Period | null; next: Period | null };
  }>(),
  { variant: 'ghost', payday: 1 },
);

const emit = defineEmits<{
  'update:modelValue': [value: Period, preset?: DateSelectorPreset];
  navigate: [direction: -1 | 1, value: Period];
}>();

const { prevPeriod, nextPeriod } = usePeriodNavigation({
  period: () => props.modelValue,
  payday: () => props.payday,
});
const previous = computed(() => (props.navigation ? props.navigation.previous : prevPeriod.value));
const next = computed(() =>
  props.navigation ? props.navigation.next : isAfter(nextPeriod.value.from, new Date()) ? null : nextPeriod.value,
);

function navigate(direction: -1 | 1) {
  const value = direction === -1 ? previous.value : next.value;
  if (!value) return;
  if (props.navigation) emit('navigate', direction, value);
  else emit('update:modelValue', value);
}
</script>

<template>
  <div
    :class="
      cn(
        'flex items-center justify-center gap-0.5 max-md:max-w-full max-md:min-w-0',
        fluid && 'min-w-0',
        variant === 'solid' && 'border-input bg-input-background h-9 rounded-md border px-0.5',
      )
    "
  >
    <Button size="icon-sm" variant="ghost" class="shrink-0" :disabled="!previous" @click="navigate(-1)">
      <ChevronLeft :size="16" />
    </Button>
    <DateSelector
      :model-value="modelValue"
      :presets="presets"
      :earliest-date="earliestDate"
      :label="label"
      :show-presets-on-day="showPresetsOnDay"
      @update:model-value="(value, preset) => emit('update:modelValue', value, preset)"
    >
      <template #trigger="{ triggerText }">
        <Button
          variant="ghost"
          :size="variant === 'solid' ? 'xs' : 'sm'"
          :aria-label="triggerLabel"
          :title="$slots['trigger-label'] ? triggerText : undefined"
          :class="cn('font-medium', fluid ? 'min-w-0 flex-1' : 'min-w-55 max-md:min-w-0 max-md:flex-1')"
        >
          <CalendarIcon class="size-3.5 shrink-0" />
          <span class="truncate"
            ><slot name="trigger-label" :trigger-text="triggerText">{{ triggerText }}</slot></span
          >
        </Button>
      </template>
    </DateSelector>
    <Button size="icon-sm" variant="ghost" class="shrink-0" :disabled="!next" @click="navigate(1)">
      <ChevronRight :size="16" />
    </Button>
  </div>
</template>
