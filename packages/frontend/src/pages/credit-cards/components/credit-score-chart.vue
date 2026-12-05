<script setup lang="ts">
import { FICO_SCORE_MAX, FICO_SCORE_MIN, type CreditScoreObservation } from '@bt/shared/types';
import { useElementSize } from '@vueuse/core';
import { extent, line, scaleLinear, scaleTime } from 'd3';
import { format, parseISO } from 'date-fns';
import { computed, ref } from 'vue';

const props = defineProps<{ observations: CreditScoreObservation[] }>();
const container = ref<HTMLElement>();
const { width } = useElementSize(container);
const height = 208;
const margin = { top: 12, right: 16, bottom: 28, left: 35 };
const chart = computed(() => {
  const chartWidth = Math.max(width.value, 260);
  const points = props.observations.map(({ date, score }) => ({ date: parseISO(date), score }));
  const [first, last] = extent(points, ({ date }) => date);
  if (!first || !last || first.getTime() === last.getTime()) return null;
  const scores = points.map(({ score }) => score);
  const low = Math.max(FICO_SCORE_MIN, Math.floor(Math.min(...scores) / 10) * 10 - 10);
  const high = Math.min(FICO_SCORE_MAX, Math.ceil(Math.max(...scores) / 10) * 10 + 10);
  const right = chartWidth - margin.right;
  const bottom = height - margin.bottom;
  const x = scaleTime().domain([first, last]).range([margin.left, right]);
  const y = scaleLinear().domain([low, high]).range([bottom, margin.top]);
  const path = line<(typeof points)[number]>()
    .x((point) => x(point.date))
    .y((point) => y(point.score))(points);
  return { chartWidth, right, bottom, points, x, y, path, first, last };
});
</script>

<template>
  <div ref="container" class="min-w-0">
    <svg
      v-if="chart"
      :viewBox="`0 0 ${chart.chartWidth} ${height}`"
      class="block w-full"
      role="img"
      aria-label="FICO score trend by observation date"
    >
      <g v-for="tick in chart.y.ticks(4)" :key="tick" class="text-muted-foreground">
        <line :x1="margin.left" :x2="chart.right" :y1="chart.y(tick)" :y2="chart.y(tick)" class="stroke-border" />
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
      <g v-if="chart.points.length <= 120" class="fill-primary">
        <circle
          v-for="point in chart.points"
          :key="point.date.toISOString()"
          :cx="chart.x(point.date)"
          :cy="chart.y(point.score)"
          r="3"
        >
          <title>{{ format(point.date, 'MMM d, yyyy') }} · {{ point.score }}</title>
        </circle>
      </g>
      <g class="fill-muted-foreground text-xs">
        <text :x="margin.left" :y="chart.bottom + 20">{{ format(chart.first, 'MMM d, yyyy') }}</text>
        <text :x="chart.right" :y="chart.bottom + 20" text-anchor="end">{{ format(chart.last, 'MMM d, yyyy') }}</text>
      </g>
    </svg>
  </div>
</template>
