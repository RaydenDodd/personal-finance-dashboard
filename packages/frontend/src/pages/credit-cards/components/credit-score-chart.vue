<script setup lang="ts">
import { nearestChartPoint } from '@/composable/charts/chart-hit-testing';
import { useChartInteraction } from '@/composable/charts/use-chart-interaction';
import { FICO_SCORE_MAX, FICO_SCORE_MIN, type CreditScoreObservation } from '@bt/shared/types';
import { useElementSize } from '@vueuse/core';
import { extent, line, pointer, scaleLinear, scaleTime } from 'd3';
import { format, parseISO } from 'date-fns';
import { computed, ref } from 'vue';

const props = defineProps<{ observations: CreditScoreObservation[]; fill?: boolean }>();
const container = ref<HTMLElement | null>(null);
const { width, height: availableHeight } = useElementSize(container);
const height = computed(() => (props.fill ? Math.max(140, Math.round(availableHeight.value) - 24) : 214));
const selectedDate = ref<number>();
const pointerFocused = ref(false);
const { dismiss, isScrolling } = useChartInteraction({
  containerRef: container,
  clear: () => (selectedDate.value = undefined),
});
const selectedIndex = computed(() => {
  const index = chart.value?.points.findIndex(({ date }) => +date === selectedDate.value) ?? -1;
  return index >= 0 ? index : (chart.value?.points.length ?? 1) - 1;
});
const selectedPoint = computed(() => chart.value?.points[selectedIndex.value]);
const margin = { top: 12, right: 12, bottom: 28, left: 35 };
const chart = computed(() => {
  const chartWidth = Math.max(width.value, 180);
  const points = props.observations.map(({ date, score }) => ({ date: parseISO(date), score }));
  points.sort((a, b) => +a.date - +b.date);
  const [first, last] = extent(points, ({ date }) => date);
  if (!first || !last || first.getTime() === last.getTime()) return null;
  const scores = points.map(({ score }) => score);
  const low = Math.max(FICO_SCORE_MIN, Math.floor(Math.min(...scores) / 10) * 10 - 10);
  const high = Math.min(FICO_SCORE_MAX, Math.ceil(Math.max(...scores) / 10) * 10 + 10);
  const right = chartWidth - margin.right;
  const bottom = height.value - margin.bottom;
  const x = scaleTime().domain([first, last]).range([margin.left, right]);
  const y = scaleLinear().domain([low, high]).range([bottom, margin.top]);
  const path = line<(typeof points)[number]>()
    .x((point) => x(point.date))
    .y((point) => y(point.score))(points);
  return { chartWidth, right, bottom, points, x, y, path, first, last };
});

function selectPoint(event: PointerEvent) {
  if (!chart.value || isScrolling()) return;
  const { points, x } = chart.value;
  const [position] = pointer(event);
  const nearest = nearestChartPoint(points, +x.invert(position), (point) => +point.date);
  if (nearest) selectedDate.value = +nearest.date;
}

function moveSelection(step: number) {
  const points = chart.value?.points ?? [];
  const next = points[Math.min(Math.max(selectedIndex.value + step, 0), points.length - 1)];
  if (next) selectedDate.value = +next.date;
}
</script>

<template>
  <div ref="container" class="min-w-0" :class="fill && 'flex min-h-41 flex-1 flex-col'">
    <p v-if="selectedPoint" class="text-muted-foreground mb-1 flex justify-end gap-2 text-xs" aria-live="polite">
      <span>{{ format(selectedPoint.date, 'MMM d, yyyy') }}</span>
      <strong class="text-foreground tabular-nums">{{ selectedPoint.score }}</strong>
    </p>
    <svg
      v-if="chart"
      :viewBox="`0 0 ${chart.chartWidth} ${height}`"
      class="block w-full cursor-crosshair touch-pan-y rounded-sm outline-none"
      :class="[fill && 'min-h-0 flex-1', !pointerFocused && 'focus-visible:ring-primary focus-visible:ring-1']"
      role="img"
      aria-label="FICO score trend by observation date. Move across the chart, tap, or use the arrow keys."
      tabindex="0"
      @pointerdown="pointerFocused = true"
      @pointermove="selectPoint"
      @pointerup="selectPoint"
      @pointerleave="$event.pointerType !== 'touch' && dismiss()"
      @blur="pointerFocused = false"
      @keydown="pointerFocused = false"
      @keydown.left.prevent="moveSelection(-1)"
      @keydown.right.prevent="moveSelection(1)"
    >
      <rect
        :x="margin.left"
        :y="margin.top"
        :width="chart.right - margin.left"
        :height="chart.bottom - margin.top"
        fill="transparent"
      />
      <g v-for="tick in chart.y.ticks(4)" :key="tick" class="text-muted-foreground">
        <line
          :x1="margin.left"
          :x2="chart.right"
          :y1="chart.y(tick)"
          :y2="chart.y(tick)"
          class="stroke-border"
          stroke-dasharray="3 4"
        />
        <text
          :x="margin.left - 7"
          :y="chart.y(tick)"
          dominant-baseline="middle"
          text-anchor="end"
          class="fill-current text-xs tabular-nums"
        >
          {{ tick }}
        </text>
      </g>
      <path :d="chart.path ?? undefined" fill="none" class="stroke-primary stroke-2" />
      <line
        v-if="selectedPoint && selectedDate === +selectedPoint.date"
        :x1="chart.x(selectedPoint.date)"
        :x2="chart.x(selectedPoint.date)"
        :y1="margin.top"
        :y2="chart.bottom"
        class="stroke-muted-foreground pointer-events-none opacity-60"
        stroke-dasharray="3 3"
      />
      <g v-if="chart.points.length <= 120" class="fill-primary">
        <circle
          v-for="point in chart.points"
          :key="point.date.toISOString()"
          :cx="chart.x(point.date)"
          :cy="chart.y(point.score)"
          r="2.5"
        >
          <title>{{ format(point.date, 'MMM d, yyyy') }} · {{ point.score }}</title>
        </circle>
      </g>
      <circle
        v-if="selectedPoint"
        :cx="chart.x(selectedPoint.date)"
        :cy="chart.y(selectedPoint.score)"
        r="4.5"
        class="fill-primary stroke-card stroke-2"
      />
      <g class="fill-muted-foreground text-xs">
        <text :x="margin.left" :y="chart.bottom + 20">{{ format(chart.first, 'MMM d, yyyy') }}</text>
        <text :x="chart.right" :y="chart.bottom + 20" text-anchor="end">{{ format(chart.last, 'MMM d, yyyy') }}</text>
      </g>
    </svg>
  </div>
</template>
