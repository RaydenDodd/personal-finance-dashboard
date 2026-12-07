<script setup lang="ts">
import type { CreditCardPointReport } from '@bt/shared/types';
import { format, parseISO } from 'date-fns';
import { computed, ref } from 'vue';

const props = defineProps<{ report: CreditCardPointReport; from: string; to: string }>();
const selectedThrough = ref('');
const statements = computed(() =>
  props.report.statements
    .filter(({ through }) => through >= props.from && through <= props.to)
    .sort((a, b) => b.through.localeCompare(a.through)),
);
const selected = computed(
  () => statements.value.find(({ through }) => through === selectedThrough.value) ?? statements.value[0],
);
const statementTotal = computed(() => statements.value.reduce((sum, row) => sum + row.earnedPoints, 0));
const formatDay = (value: string) => format(parseISO(value), 'MMM d, yyyy');
</script>

<template>
  <section class="border-border space-y-3 border-t pt-4">
    <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h3 class="font-semibold">Issuer-reported points</h3>
      <span v-if="report.portal" class="text-muted-foreground text-xs">
        As of {{ formatDay(report.portal.asOf) }}
      </span>
    </div>

    <dl v-if="report.portal" class="grid grid-cols-2 gap-2 text-xs">
      <div class="bg-muted/50 rounded-lg p-2.5">
        <dt class="text-muted-foreground">Available</dt>
        <dd class="text-success-text text-base font-semibold tabular-nums">
          {{ report.portal.availablePoints.toLocaleString() }}
        </dd>
      </div>
      <div class="bg-muted/50 rounded-lg p-2.5">
        <dt class="text-muted-foreground">Pending</dt>
        <dd class="text-warning-text text-base font-semibold tabular-nums">
          {{ report.portal.pendingPoints.toLocaleString() }}
        </dd>
      </div>
      <div class="bg-muted/50 rounded-lg p-2.5">
        <dt class="text-muted-foreground">Earned in {{ report.portal.asOf.slice(0, 4) }}</dt>
        <dd class="text-base font-semibold tabular-nums">{{ report.portal.earnedYearToDate.toLocaleString() }}</dd>
      </div>
      <div class="bg-muted/50 rounded-lg p-2.5">
        <dt class="text-muted-foreground">Last statement</dt>
        <dd class="text-base font-semibold tabular-nums">{{ report.portal.earnedLastStatement.toLocaleString() }}</dd>
      </div>
    </dl>

    <details v-if="selected" class="text-sm">
      <summary class="w-fit cursor-pointer font-medium">
        {{ statementTotal.toLocaleString() }} points on statements closing in this range
      </summary>
      <label class="my-2 flex flex-wrap items-center gap-2 text-xs">
        Statement ending
        <select
          class="border-input bg-background min-h-9 rounded-md border px-2"
          :value="selected.through"
          @change="selectedThrough = ($event.target as HTMLSelectElement).value"
        >
          <option v-for="statement in statements" :key="statement.through" :value="statement.through">
            {{ formatDay(statement.through) }}
          </option>
        </select>
      </label>
      <dl class="divide-border divide-y text-xs">
        <div v-for="row in selected.breakdown" :key="row.label" class="flex justify-between gap-3 py-1.5">
          <dt>{{ row.label }}</dt>
          <dd class="tabular-nums">{{ row.points.toLocaleString() }}</dd>
        </div>
        <div class="flex justify-between gap-3 py-1.5 font-semibold">
          <dt>Earned on this statement</dt>
          <dd class="tabular-nums">{{ selected.earnedPoints.toLocaleString() }}</dd>
        </div>
      </dl>
    </details>
  </section>
</template>
