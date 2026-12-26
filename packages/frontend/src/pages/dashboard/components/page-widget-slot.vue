<script lang="ts" setup>
import type { PageWidgetConfig } from '@/api/user-settings';
import { Button } from '@/components/lib/ui/button';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import WidgetLoadError from '@/components/widgets/components/widget-load-error.vue';
import WidgetSkeleton from '@/components/widgets/components/widget-skeleton.vue';
import type { WidgetConfigOption, WidgetSize, WidgetLayoutDefinition } from '@/components/widgets/widget-registry';
import { PAGE_WIDGET_REGISTRY } from '@/components/widgets/widget-registry';
import { cn } from '@/lib/utils';
import { GripVerticalIcon, XIcon, ArrowUpIcon, ArrowDownIcon } from '@lucide/vue';
import { useI18n } from 'vue-i18n';
import { computed, defineAsyncComponent, provide, ref, toRef } from 'vue';
import { useElementSize, useMediaQuery } from '@vueuse/core';

import type { Period } from '../types';

const props = defineProps<{
  widgetConfig: PageWidgetConfig;
  isEditMode: boolean;
  canRemove: boolean;
  currentPeriod?: Period;
  definition?: WidgetLayoutDefinition;
  naturalHeight?: boolean;
  columns?: 3 | 4;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
}>();

const emit = defineEmits<{
  remove: [widgetId: string];
  resize: [widgetId: string, colSpan: number, rowSpan: number];
  'config-change': [widgetId: string, key: string, value: unknown];
  move: [widgetId: string, direction: -1 | 1];
}>();

provide('dashboard-widget-stretch', true);
provide(
  'dashboard-period',
  computed(() => props.currentPeriod),
);
const fixedRows = useMediaQuery('(min-width: 768px)');
const editToolbar = ref<HTMLElement | null>(null);
const { height: toolbarHeight } = useElementSize(editToolbar);
const calendarTile = computed(() =>
  ['financial-activity-calendar', 'spending-calendar'].includes(props.widgetConfig.widgetId),
);
const reserveToolbar = computed(
  () => props.isEditMode && fixedRows.value && !props.naturalHeight && calendarTile.value,
);
provide(
  'dashboard-widget-bounded',
  computed(() => !props.naturalHeight && fixedRows.value),
);
provide('dashboard-widget-config', toRef(props, 'widgetConfig'));

const { t } = useI18n();
const def = computed(() => props.definition ?? PAGE_WIDGET_REGISTRY[props.widgetConfig.widgetId]);
const instanceKey = computed(() => props.widgetConfig.instanceId ?? props.widgetConfig.widgetId);
const title = computed(() => (def.value?.literalLabels ? def.value.name : t(def.value?.name ?? '')));

const componentCache = new Map<string, ReturnType<typeof defineAsyncComponent>>();
const asyncComponent = computed(() => {
  const builtin = PAGE_WIDGET_REGISTRY[props.widgetConfig.widgetId];
  if (!builtin) return null;
  const id = props.widgetConfig.widgetId;
  if (!componentCache.has(id)) {
    componentCache.set(
      id,
      defineAsyncComponent({
        loader: builtin.component,
        loadingComponent: WidgetSkeleton,
        errorComponent: WidgetLoadError,
        timeout: 30000,
        onError: (_error, retry, fail, attempts) => (attempts < 2 ? retry() : fail()),
      }),
    );
  }
  return componentCache.get(id)!;
});

const COL_SPAN_CLASSES: Record<number, string> = {
  1: 'md:col-span-1 xl:col-span-1',
  2: 'md:col-span-2 xl:col-span-2',
  3: 'md:col-span-2 xl:col-span-3',
};

const ROW_SPAN_CLASSES: Record<number, string> = {
  1: '',
  2: 'md:row-span-2',
};

const colSpanClass = computed(() =>
  props.columns === 4
    ? ({ 1: 'md:col-span-1 xl:col-span-1', 2: 'md:col-span-1 xl:col-span-2', 3: 'md:col-span-2 xl:col-span-4' }[
        props.widgetConfig.colSpan
      ] ?? '')
    : (COL_SPAN_CLASSES[props.widgetConfig.colSpan] ?? COL_SPAN_CLASSES[1]),
);
const rowSpanClass = computed(() => ROW_SPAN_CLASSES[props.widgetConfig.rowSpan ?? 1] ?? '');

const componentProps = computed(() => {
  const builtin = PAGE_WIDGET_REGISTRY[props.widgetConfig.widgetId];
  return builtin?.needsPeriod ? { selectedPeriod: props.currentPeriod } : {};
});

const isSizeActive = (size: WidgetSize) =>
  props.widgetConfig.colSpan === size.colSpan && (props.widgetConfig.rowSpan ?? 1) === size.rowSpan;

const isConfigChoiceActive = ({ option, value }: { option: WidgetConfigOption; value: string }) =>
  (props.widgetConfig.config?.[option.key] ?? option.defaultValue ?? '') === value;
</script>

<template>
  <div
    v-if="def"
    :data-widget-id="widgetConfig.widgetId"
    :data-widget-instance="instanceKey"
    :class="['relative min-h-0 min-w-0', !naturalHeight && 'md:h-full', colSpanClass, rowSpanClass]"
  >
    <!-- Edit-mode only: always-on isolation would trap widgets' fixed z-50 panels
         (spike-transactions-panel, balance-trend tooltip) under the header. -->
    <div
      :class="
        cn(
          naturalHeight ? 'min-w-0' : 'min-w-0 md:h-full',
          isEditMode && 'relative isolate',
          isEditMode && 'max-md:pb-24',
          naturalHeight && isEditMode && 'md:pb-24',
        )
      "
      :style="reserveToolbar ? { paddingBottom: Math.max(40, toolbarHeight) + 'px' } : undefined"
      :inert="isEditMode"
    >
      <slot><component :is="asyncComponent" v-if="asyncComponent" v-bind="componentProps" /></slot>
    </div>

    <!-- Edit overlay -->
    <div
      v-if="isEditMode"
      class="border-primary/50 pointer-events-none absolute inset-0 z-(--z-over-default) rounded-lg border-2 border-dashed"
    >
      <!-- Bottom toolbar -->
      <div
        ref="editToolbar"
        class="bg-background/80 pointer-events-auto absolute right-0 bottom-0 left-0 flex flex-wrap items-center justify-between gap-1 rounded-b-lg border-t px-2 py-1.5 backdrop-blur-sm"
      >
        <!-- Drag handle -->
        <button
          type="button"
          class="drag-handle cursor-grab touch-none p-1 active:cursor-grabbing"
          :aria-label="`Drag ${title} to reorder`"
          @keydown.up.prevent="canMoveUp && emit('move', instanceKey, -1)"
          @keydown.down.prevent="canMoveDown && emit('move', instanceKey, 1)"
        >
          <GripVerticalIcon class="text-muted-foreground size-6" />
        </button>

        <div class="flex flex-wrap items-center gap-1">
          <div class="flex gap-0.5">
            <Button
              variant="ghost"
              size="icon-sm"
              :disabled="!canMoveUp"
              :aria-label="`Move ${title} up`"
              @click="emit('move', instanceKey, -1)"
              ><ArrowUpIcon class="size-3.5" /></Button
            ><Button
              variant="ghost"
              size="icon-sm"
              :disabled="!canMoveDown"
              :aria-label="`Move ${title} down`"
              @click="emit('move', instanceKey, 1)"
              ><ArrowDownIcon class="size-3.5"
            /></Button>
          </div>
          <!-- Size buttons -->
          <div v-if="def.allowedSizes.length > 1" class="flex items-center gap-0.5 rounded-md border p-0.5">
            <button
              v-for="size in def.allowedSizes"
              :key="`${size.colSpan}x${size.rowSpan}`"
              :class="[
                'rounded px-2 py-0.5 text-xs transition-colors',
                isSizeActive(size) ? 'bg-primary text-primary-foreground' : 'hover:bg-hover text-muted-foreground',
              ]"
              :aria-pressed="isSizeActive(size)"
              @click="emit('resize', instanceKey, size.colSpan, size.rowSpan)"
            >
              {{ size.label }}
            </button>
          </div>

          <!-- Config option buttons -->
          <div
            v-for="option in def.configOptions ?? []"
            :key="option.key"
            role="group"
            :aria-label="def.literalLabels ? option.label : $t(option.label)"
            class="flex items-center gap-0.5 rounded-md border p-0.5"
          >
            <button
              v-for="choice in option.choices"
              :key="choice.value"
              :class="[
                'rounded px-2 py-0.5 text-xs transition-colors',
                isConfigChoiceActive({ option, value: choice.value })
                  ? 'bg-primary text-primary-foreground'
                  : 'hover:bg-hover text-muted-foreground',
              ]"
              :aria-pressed="isConfigChoiceActive({ option, value: choice.value })"
              @click="emit('config-change', instanceKey, option.key, choice.value)"
            >
              {{ def.literalLabels ? choice.label : $t(choice.label) }}
            </button>
          </div>
        </div>

        <DesktopOnlyTooltip :content="$t('dashboard.editMode.removeWidget')">
          <Button
            variant="destructive"
            size="icon-sm"
            :disabled="!canRemove"
            :aria-label="$t('dashboard.editMode.removeWidget')"
            @click="emit('remove', instanceKey)"
          >
            <XIcon class="size-3.5" />
          </Button>
        </DesktopOnlyTooltip>
      </div>
    </div>
  </div>
</template>
