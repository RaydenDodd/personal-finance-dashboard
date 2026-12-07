<script setup lang="ts">
import { cn } from '@/lib/utils';
import { FICO_SCORE_MAX, FICO_SCORE_MIN, type CreditScoreObservation } from '@bt/shared/types';
import { arc, pointRadial, scaleLinear, type DefaultArcObject } from 'd3';
import { format, parseISO } from 'date-fns';
import { computed } from 'vue';

const props = defineProps<{
  observation: CreditScoreObservation;
  source: { model: string; bureau: string };
  change?: number;
  centered?: boolean;
}>();

// myFICO's base score bands use these cutoffs on the 300–850 scale.
const bands = [
  { from: FICO_SCORE_MIN, to: 580, label: 'poor', color: 'text-destructive-text' },
  { from: 580, to: 670, label: 'fair', color: 'text-warning-text' },
  { from: 670, to: 740, label: 'good', color: 'text-success-text opacity-55' },
  { from: 740, to: 800, label: 'veryGood', color: 'text-success-text opacity-80' },
  { from: 800, to: FICO_SCORE_MAX, label: 'exceptional', color: 'text-success-text' },
] as const;
const angle = scaleLinear()
  .domain([FICO_SCORE_MIN, FICO_SCORE_MAX])
  .range([-Math.PI / 2, Math.PI / 2])
  .clamp(true);
const bandPath = arc<DefaultArcObject>().innerRadius(76).outerRadius(88).padAngle(0.037);
const segments = bands.map(({ from, to, color }) => ({
  from,
  color,
  path: bandPath({
    startAngle: angle(from),
    endAngle: angle(to),
    innerRadius: 76,
    outerRadius: 88,
  }),
}));
const currentBand = computed(
  () => [...bands].reverse().find(({ from }) => props.observation.score >= from) ?? bands[0],
);
const needle = computed(() => pointRadial(angle(props.observation.score), 69));
const date = computed(() => format(parseISO(props.observation.date), 'MMM d, yyyy'));
</script>

<template>
  <div class="@container/gauge min-w-0" :class="centered && 'flex flex-1 items-center py-2'">
    <div
      class="flex w-full flex-wrap items-center gap-x-3.5 gap-y-2 @sm/gauge:gap-x-5"
      :class="centered && 'justify-center text-center @sm/gauge:text-left'"
    >
      <svg
        viewBox="0 0 192 117"
        class="w-full shrink-0"
        :class="
          centered
            ? 'max-w-[min(48cqw,15rem)] @max-xs/gauge:max-w-36'
            : 'max-w-28 @xs/gauge:max-w-38 @sm/gauge:max-w-48'
        "
        aria-hidden="true"
      >
        <g transform="translate(96 92)">
          <path
            v-for="segment in segments"
            :key="segment.from"
            :d="segment.path ?? undefined"
            class="fill-current"
            :class="segment.color"
          />
          <line :x2="needle[0]" :y2="needle[1]" class="stroke-foreground" stroke-width="2.5" stroke-linecap="round" />
          <circle r="4.5" class="fill-foreground" />
        </g>
        <g class="fill-muted-foreground text-[11px] tabular-nums">
          <text x="8" y="110">{{ FICO_SCORE_MIN }}</text>
          <text x="184" y="110" text-anchor="end">{{ FICO_SCORE_MAX }}</text>
        </g>
      </svg>
      <div class="min-w-0 space-y-1">
        <p class="text-4xl leading-none font-semibold tabular-nums @sm/gauge:text-5xl">{{ observation.score }}</p>
        <p
          class="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold"
          :class="centered && 'justify-center @sm/gauge:justify-start'"
        >
          <span :class="currentBand.color.split(' ')[0]">{{
            $t('dashboard.widgets.fico.bands.' + currentBand.label)
          }}</span>
          <span
            v-if="change !== undefined"
            :class="
              cn(change > 0 ? 'text-success-text' : change < 0 ? 'text-destructive-text' : 'text-muted-foreground')
            "
          >
            {{ $t('dashboard.widgets.fico.pointsChange', { change: change > 0 ? '+' + change : change }) }}
          </span>
        </p>
        <p class="text-muted-foreground text-xs">{{ source.model }} · {{ source.bureau }}</p>
        <time class="text-muted-foreground block text-xs" :datetime="observation.date">
          {{ $t('dashboard.widgets.fico.asOf', { date }) }}
        </time>
      </div>
    </div>
  </div>
</template>
