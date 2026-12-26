<script lang="ts" setup>
import { useDateLocale } from '@/composable/use-date-locale';
import { type Period } from '@/composable/use-period-navigation';
import { CUSTOM_BREAKPOINTS, useWindowBreakpoints } from '@/composable/window-breakpoints';
import { cn } from '@/lib/utils';
import { createReusableTemplate } from '@vueuse/core';
import { isFirstDayOfMonth, isLastDayOfMonth, isSameDay, isSameMonth } from 'date-fns';
import { VisuallyHidden } from 'reka-ui';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import { Drawer, DrawerContent, DrawerDescription, DrawerTitle, DrawerTrigger } from '../drawer';
import Popover from '../popover/Popover.vue';
import PopoverContent from '../popover/PopoverContent.vue';
import PopoverTrigger from '../popover/PopoverTrigger.vue';
import DateSelectorContent from './date-selector-content.vue';
import { type DateSelectorFilterMode, type DateSelectorPreset } from './types';

const [UseTemplate, SlotContent] = createReusableTemplate();

const props = withDefaults(
  defineProps<{
    modelValue: Period;
    presets?: DateSelectorPreset[];
    earliestDate?: Date;
    label?: string;
    showPresetsOnDay?: boolean;
    popoverClassName?: string;
    allowedFilterModes?: DateSelectorFilterMode[];
  }>(),
  {
    presets: undefined,
    earliestDate: undefined,
    allowedFilterModes: undefined,
  },
);

const emit = defineEmits<{
  'update:modelValue': [value: Period, preset?: DateSelectorPreset];
}>();

const { t } = useI18n();
const { format } = useDateLocale();

const isOpen = ref(false);
const isMobile = useWindowBreakpoints(CUSTOM_BREAKPOINTS.uiMobile);

const triggerText = computed(() => {
  const from = props.modelValue.from;
  const to = props.modelValue.to;

  if (isSameDay(from, to)) return format(from, 'dd MMM yyyy');

  const fullMonth = isSameMonth(from, to) && isFirstDayOfMonth(from) && isLastDayOfMonth(to);
  if (
    isSameMonth(new Date(), to) &&
    isSameMonth(from, to) &&
    isFirstDayOfMonth(from) &&
    (fullMonth || isSameDay(to, new Date()))
  ) {
    return t('common.dateSelector.currentMonth');
  }

  if (
    from.getFullYear() === to.getFullYear() &&
    from.getMonth() === 0 &&
    from.getDate() === 1 &&
    to.getMonth() === 11 &&
    to.getDate() === 31
  ) {
    return `${from.getFullYear()}`;
  }

  if (fullMonth) {
    return format(from, 'MMM yyyy');
  }

  if (from.getFullYear() === to.getFullYear()) {
    return `${format(from, 'dd MMM')} – ${format(to, 'dd MMM yyyy')}`;
  }

  return `${format(from, 'dd MMM yyyy')} – ${format(to, 'dd MMM yyyy')}`;
});

function applyAndClose(value: Period, preset?: DateSelectorPreset) {
  if (preset) emit('update:modelValue', value, preset);
  else emit('update:modelValue', value);
  isOpen.value = false;
}

function handleCancel() {
  isOpen.value = false;
}
</script>

<template>
  <UseTemplate>
    <DateSelectorContent
      :period="modelValue"
      :presets="presets"
      :earliest-date="earliestDate"
      :label="label"
      :show-presets-on-day="showPresetsOnDay"
      :allowed-filter-modes="allowedFilterModes"
      @apply="applyAndClose"
      @cancel="handleCancel"
      @preset-apply="applyAndClose"
    />
  </UseTemplate>

  <!-- Mobile: Drawer -->
  <template v-if="isMobile">
    <Drawer v-model:open="isOpen">
      <DrawerTrigger as-child>
        <slot name="trigger" :trigger-text="triggerText" />
      </DrawerTrigger>
      <DrawerContent class="px-4 pb-4">
        <VisuallyHidden>
          <DrawerTitle>{{ label ?? t('common.dateSelector.currentMonth') }}</DrawerTitle>
          <DrawerDescription>{{ label ?? t('common.dateSelector.currentMonth') }}</DrawerDescription>
        </VisuallyHidden>
        <div class="min-h-0 flex-1 overflow-y-auto pt-4">
          <SlotContent />
        </div>
      </DrawerContent>
    </Drawer>
  </template>

  <!-- Desktop: Popover -->
  <template v-else>
    <Popover v-model:open="isOpen">
      <PopoverTrigger as-child>
        <slot name="trigger" :trigger-text="triggerText" />
      </PopoverTrigger>
      <PopoverContent
        :class="
          cn([
            'max-h-(--reka-popover-content-available-height) w-auto max-w-[calc(100vw-1rem)] overflow-y-auto px-4 pt-4 pb-0 md:min-w-150',
            popoverClassName,
          ])
        "
        align="center"
        side="top"
        :side-offset="8"
        :collision-padding="8"
      >
        <SlotContent />
      </PopoverContent>
    </Popover>
  </template>
</template>
