<template>
  <Card
    :class="[
      cn('flex flex-col', $attrs.class as string),
      isDashboard ? (bounded ? 'h-full' : 'h-auto') : { 'max-h-87.5': !higher, 'max-h-181': higher },
    ]"
  >
    <CardHeader :class="cn(isDashboard && 'sm:py-3', stackActions && '@container/widget-header')">
      <slot name="header">
        <div
          class="grid grid-cols-[minmax(0,1fr)_max-content] items-start justify-between gap-1"
          :class="stackActions && '@max-md/widget-header:grid-cols-1'"
        >
          <div class="min-w-0">
            <div
              class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1"
              :class="[
                compactHeader ? 'max-sm:contents' : '',
                mobileStackHeader ? 'max-sm:w-full max-sm:flex-none max-sm:items-start' : '',
              ]"
            >
              <h3
                class="min-w-0 font-semibold tracking-tight"
                :class="
                  mobileStackHeader
                    ? 'max-sm:break-words max-sm:whitespace-normal'
                    : compactHeader
                      ? 'max-sm:truncate'
                      : ''
                "
              >
                <slot name="title" />
              </h3>
              <div ref="headerControls" class="flex min-w-0 flex-wrap items-center gap-1" data-widget-header-controls />
              <Loader2Icon v-if="isFetching" class="text-muted-foreground size-4 shrink-0 animate-spin" />
            </div>
            <div v-if="$slots['header-bottom']" class="mt-1 flex min-w-0 flex-wrap items-center gap-2">
              <slot name="header-bottom" />
            </div>
          </div>

          <div
            class="relative z-10 flex shrink-0 items-center gap-1"
            :class="[
              mobileStackHeader && 'max-sm:justify-end',
              stackActions && '@max-md/widget-header:flex-wrap @max-md/widget-header:justify-end',
            ]"
            :data-chart-controls="compactHeader ? '' : undefined"
          >
            <slot name="action" />
          </div>
        </div>
      </slot>
    </CardHeader>

    <CardContent
      :class="
        cn(
          isDashboard
            ? 'flex min-h-0 flex-1 touch-pan-y flex-col overflow-y-auto overscroll-y-auto'
            : 'h-full overflow-y-auto',
          contentClass,
        )
      "
    >
      <slot />
    </CardContent>
  </Card>
</template>

<script setup lang="ts">
import { Card, CardContent, CardHeader } from '@/components/lib/ui/card';
import { cn } from '@/lib/utils';
import { Loader2Icon } from '@lucide/vue';
import { inject, provide, ref } from 'vue';
import { useModuleLayout } from '../composables/use-module-layout';
const { bounded } = useModuleLayout();
const headerControls = ref<HTMLElement | null>(null);
provide('widget-header-controls', headerControls);

withDefaults(
  defineProps<{
    higher?: boolean;
    compactHeader?: boolean;
    mobileStackHeader?: boolean;
    stackActions?: boolean;
    contentClass?: string;
    isFetching?: boolean;
  }>(),
  {
    isFetching: false,
    mobileStackHeader: false,
  },
);

const isDashboard = inject<boolean>('dashboard-widget-stretch', false);
</script>
