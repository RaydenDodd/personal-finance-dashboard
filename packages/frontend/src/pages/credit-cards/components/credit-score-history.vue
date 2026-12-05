<script setup lang="ts">
import { addCreditScores, deleteCreditScore, loadCreditScores } from '@/api/credit-scores';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import SelectField from '@/components/fields/select-field.vue';
import TextareaField from '@/components/fields/textarea-field.vue';
import { Button } from '@/components/lib/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/lib/ui/card';
import { type CreditScoreObservation, type CreditScoreSource } from '@bt/shared/types';
import { ArrowUpRightIcon, ChartNoAxesCombinedIcon, PlusIcon, Trash2Icon } from '@lucide/vue';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { format, parseISO } from 'date-fns';
import { computed, ref } from 'vue';

import { parseCreditScores } from '../credit-score-import';
import CreditScoreChart from './credit-score-chart.vue';

const props = defineProps<{ userId: number }>();
const sources = [
  {
    value: 'creditwise',
    label: 'Capital One CreditWise',
    model: 'FICO Score 8',
    bureau: 'TransUnion',
    url: 'https://www.capitalone.com/creditwise/',
  },
  {
    value: 'amex',
    label: 'Amex MyCredit Guide',
    model: 'FICO Score 8',
    bureau: 'Experian',
    url: 'https://www.americanexpress.com/us/credit-cards/features-benefits/free-credit-score/',
  },
  {
    value: 'wells-fargo',
    label: 'Wells Fargo Credit Close-Up',
    model: 'FICO Score 9',
    bureau: 'Experian',
    url: 'https://www.wellsfargo.com/financial-education/credit-management/check-credit-score/',
  },
] satisfies { value: CreditScoreSource; label: string; model: string; bureau: string; url: string }[];

const client = useQueryClient();
const queryKey = ['credit-score-history', props.userId] as const;
const { data, isPending, isError, refetch } = useQuery({ queryKey, queryFn: loadCreditScores });
const selected = ref<CreditScoreSource>();
const activeSource = computed(
  () => sources.find(({ value }) => value === (selected.value ?? data.value?.at(-1)?.source)) ?? sources[0]!,
);
const history = computed(() => (data.value ?? []).filter(({ source }) => source === activeSource.value.value));
const latest = computed(() => history.value.at(-1));
const recent = computed(() => history.value.slice(-12).reverse());
const change = computed(() => {
  const previous = history.value.at(-2);
  return previous && latest.value ? latest.value.score - previous.score : undefined;
});
const dateLabel = (date: string) => format(parseISO(date), 'MMM d, yyyy');

const importOpen = ref(false);
const entry = ref('');
const entryError = ref('');
const target = ref<CreditScoreObservation>();
const add = useMutation({
  mutationFn: addCreditScores,
  onSuccess: async (updated) => {
    await client.cancelQueries({ queryKey });
    client.setQueryData(queryKey, updated);
    importOpen.value = false;
    entry.value = '';
  },
  onError: () => {
    entryError.value = 'Could not save your scores. Try again.';
  },
});
const remove = useMutation({
  mutationFn: deleteCreditScore,
  onSuccess: async (updated) => {
    await client.cancelQueries({ queryKey });
    client.setQueryData(queryKey, updated);
    target.value = undefined;
  },
});
const { isPending: isSaving } = add;
const { isPending: isRemoving, isError: removalError } = remove;

function save() {
  const result = parseCreditScores({ input: entry.value, today: format(new Date(), 'yyyy-MM-dd') });
  entryError.value = result.error ?? '';
  if (result.observations) {
    const source = activeSource.value.value;
    selected.value = source;
    add.mutate(result.observations.map((observation) => ({ ...observation, source })));
  }
}
</script>

<template>
  <Card class="@container/credit-score">
    <CardHeader class="flex flex-wrap items-start justify-between gap-4">
      <div class="space-y-1">
        <CardTitle class="flex items-center gap-2">
          <ChartNoAxesCombinedIcon class="text-primary-text size-5" aria-hidden="true" />
          FICO score history
        </CardTitle>
        <p class="text-muted-foreground text-sm">{{ activeSource.model }} · {{ activeSource.bureau }}</p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <SelectField
          :model-value="activeSource"
          :values="sources"
          placeholder="Select a score source"
          label="Source"
          size="sm"
          @update:model-value="selected = $event?.value"
        />
        <Button
          variant="outline"
          class="self-end"
          @click="
            entryError = '';
            importOpen = true;
          "
        >
          <PlusIcon class="size-4" aria-hidden="true" /> Add scores
        </Button>
      </div>
    </CardHeader>
    <CardContent class="space-y-4">
      <p v-if="isPending" class="text-muted-foreground text-sm" role="status">Loading score history…</p>
      <div v-else-if="isError" class="text-destructive-text text-sm">
        Could not load score history. <Button variant="link" @click="refetch()">Retry</Button>
      </div>
      <template v-else-if="latest">
        <div class="grid gap-4 @lg/credit-score:grid-cols-[auto_1fr]">
          <div class="space-y-1">
            <p class="text-muted-foreground text-sm">Latest saved score</p>
            <p class="text-4xl font-semibold tabular-nums">{{ latest.score }}</p>
            <p class="text-muted-foreground text-sm">As of {{ dateLabel(latest.date) }}</p>
            <p
              v-if="change !== undefined"
              :class="change > 0 ? 'text-success-text' : change < 0 ? 'text-destructive-text' : 'text-muted-foreground'"
              class="text-sm font-medium"
            >
              {{ change === 0 ? 'No change' : `${change > 0 ? '+' : ''}${change} pts` }} since the previous score
            </p>
          </div>
          <CreditScoreChart v-if="history.length > 1" :observations="history" />
          <p v-else class="text-muted-foreground self-center text-sm">Add another dated score to see the trend.</p>
        </div>
        <details class="border-border border-t pt-3 text-sm">
          <summary class="w-fit cursor-pointer font-medium">Recent scores</summary>
          <ul class="divide-border mt-2 divide-y">
            <li v-for="item in recent" :key="item.date" class="flex items-center gap-4 py-1.5">
              <time :datetime="item.date" class="text-muted-foreground mr-auto">{{ dateLabel(item.date) }}</time>
              <span class="font-medium tabular-nums">{{ item.score }}</span>
              <Button
                variant="ghost"
                size="icon"
                :aria-label="`Remove score from ${dateLabel(item.date)}`"
                @click="
                  remove.reset();
                  target = item;
                "
              >
                <Trash2Icon class="size-4" aria-hidden="true" />
              </Button>
            </li>
          </ul>
        </details>
      </template>
      <p v-else class="text-muted-foreground text-sm">
        No scores saved from {{ activeSource.label }}. Add a score or paste several dates to start your history.
      </p>
      <a
        :href="activeSource.url"
        class="text-primary inline-flex items-center gap-1 text-sm hover:underline"
        target="_blank"
        rel="noopener noreferrer"
      >
        Open {{ activeSource.label }} <ArrowUpRightIcon class="size-4" aria-hidden="true" />
      </a>
    </CardContent>
  </Card>

  <ResponsiveDialog v-model:open="importOpen">
    <template #title>Add FICO scores</template>
    <template #description>{{ activeSource.label }} · {{ activeSource.model }} · {{ activeSource.bureau }}</template>
    <form class="space-y-3" @submit.prevent="save">
      <p class="text-muted-foreground text-sm">
        Enter scores for this model and bureau, one per line as YYYY-MM-DD,score.
      </p>
      <TextareaField
        v-model="entry"
        label="Dated scores"
        placeholder="2026-01-15,720"
        :rows="5"
        :error-message="entryError"
        :disabled="isSaving"
      />
      <div class="flex justify-end gap-2">
        <Button type="button" variant="ghost" @click="importOpen = false">Cancel</Button>
        <Button type="submit" :disabled="!entry.trim() || isSaving">Save scores</Button>
      </div>
    </form>
  </ResponsiveDialog>

  <ResponsiveDialog :open="Boolean(target)" @update:open="if (!$event) target = undefined;">
    <template #title>Remove saved score?</template>
    <template #description v-if="target">{{ dateLabel(target.date) }} · {{ target.score }}</template>
    <div class="space-y-3">
      <p v-if="removalError" role="alert" class="text-destructive-text text-sm">
        Could not remove the score. Try again.
      </p>
      <div class="flex justify-end gap-2">
        <Button variant="ghost" @click="target = undefined">Cancel</Button>
        <Button variant="destructive" :disabled="isRemoving" @click="target && remove.mutate(target)"
          >Remove score</Button
        >
      </div>
    </div>
  </ResponsiveDialog>
</template>
