<template>
  <Card
    :class="[
      cn('@container/widget flex min-w-0 flex-col', $attrs.class as string),
      isDashboard ? (bounded ? 'h-full' : 'h-auto') : { 'max-h-87.5': !higher, 'max-h-181': higher },
    ]"
  >
    <CardHeader
      :class="
        cn(
          isDashboard && 'sm:py-3',
          headerClass,
          isDraggable && 'widget-drag-handle cursor-grab active:cursor-grabbing',
        )
      "
    >
      <slot name="header">
        <div class="grid grid-cols-[minmax(0,1fr)_max-content] items-start justify-between gap-1">
          <div class="min-w-0">
            <div
              class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1"
              :class="[compactHeader ? '@max-sm/widget:contents' : '']"
            >
              <h3
                class="min-w-0 font-semibold tracking-tight"
                :class="
                  mobileStackHeader
                    ? '@max-sm/widget:break-words @max-sm/widget:whitespace-normal'
                    : compactHeader
                      ? '@max-sm/widget:truncate'
                      : ''
                "
              >
                <slot name="title" />
              </h3>
              <div
                ref="headerControls"
                class="flex max-w-full min-w-0 flex-wrap items-center gap-1 empty:hidden"
                :class="[
                  mobileStackHeader && '@max-sm/widget:basis-full',
                  alignControlsRight && '@sm/widget:ml-auto @sm/widget:justify-end',
                  controlsClass,
                ]"
                data-widget-header-controls
              >
                <slot name="controls" />
              </div>
              <Loader2Icon v-if="isFetching" class="text-muted-foreground size-4 shrink-0 animate-spin" />
            </div>
            <div v-if="$slots['header-bottom']" class="mt-1 flex min-w-0 flex-wrap items-center gap-2">
              <slot name="header-bottom" />
            </div>
          </div>

          <div
            class="relative z-10 flex shrink-0 items-center justify-end gap-1 empty:hidden"
            :data-chart-controls="compactHeader ? '' : undefined"
          >
            <slot name="action" />
            <WidgetSettingsPopover v-if="showFallbackSettings" fallback />
          </div>
        </div>
      </slot>
    </CardHeader>

    <CardContent
      :class="
        cn(
          styledScroll
            ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
            : isDashboard
              ? 'flex min-h-0 flex-1 touch-manipulation flex-col overflow-y-auto overscroll-y-auto'
              : 'h-full overflow-y-auto',
          !styledScroll && contentClass,
        )
      "
    >
      <ScrollArea
        v-if="styledScroll"
        class="min-h-0 min-w-0 flex-1"
        viewport-class="md:overscroll-contain-if-scrollable [&>div]:!flex [&>div]:min-h-full"
      >
        <div :class="cn('flex min-w-0 flex-1 flex-col', contentClass)"><slot /></div>
      </ScrollArea>
      <slot v-else />
    </CardContent>
  </Card>
</template>

<script setup lang="ts">
import { Card, CardContent, CardHeader } from '@/components/lib/ui/card';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { cn } from '@/lib/utils';
import { Loader2Icon } from '@lucide/vue';
import { computed, inject, provide, ref } from 'vue';

import {
  useDashboardWidgetContext,
  WIDGET_SETTINGS_REGISTRY,
  type WidgetSettingsRegistry,
} from '../dashboard-widget-context';
import WidgetSettingsPopover from './widget-settings-popover.vue';
import { useModuleLayout } from '../composables/use-module-layout';
const { bounded } = useModuleLayout();
const headerControls = ref<HTMLElement | null>(null);
provide('widget-header-controls', headerControls);

withDefaults(
  defineProps<{
    higher?: boolean;
    compactHeader?: boolean;
    mobileStackHeader?: boolean;
    alignControlsRight?: boolean;
    controlsClass?: string;
    headerClass?: string;
    styledScroll?: boolean;
    contentClass?: string;
    isFetching?: boolean;
  }>(),
  {
    isFetching: false,
    mobileStackHeader: false,
  },
);

const isDashboard = inject<boolean>('dashboard-widget-stretch', false);
const { isDraggable } = useDashboardWidgetContext();

const settingsMenuCount = ref(0);
provide<WidgetSettingsRegistry>(WIDGET_SETTINGS_REGISTRY, {
  register: () => {
    settingsMenuCount.value++;
    return () => settingsMenuCount.value--;
  },
});

// Remove widget lives in the settings menu, so a dashboard widget without one gets this.
const showFallbackSettings = computed(() => isDashboard && settingsMenuCount.value === 0);
</script>
