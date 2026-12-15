<script setup lang="ts">
import { addCreditScores, deleteCreditScore } from '@/api/credit-scores';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import SelectField from '@/components/fields/select-field.vue';
import TextareaField from '@/components/fields/textarea-field.vue';
import { Button } from '@/components/lib/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/lib/ui/card';
import { type CreditScoreEntry, type LenderScore } from '@bt/shared/types';
import { ArrowUpRightIcon, FileTextIcon, GaugeIcon, PlusIcon, Trash2Icon } from '@lucide/vue';
import { useMutation, useQueryClient } from '@tanstack/vue-query';
import { format, parseISO } from 'date-fns';
import { computed, ref } from 'vue';

import { creditScoreSources, useCreditScoreHistory } from '../use-credit-score-history';
import { parseCreditScores } from '../credit-score-import';
import LenderScoreDialog from './lender-score-dialog.vue';
import CreditScoreGauge from './credit-score-gauge.vue';
import CreditScoreChart from './credit-score-chart.vue';

const props = defineProps<{ userId: number }>();
const { queryKey, isPending, isError, refetch, selected, activeSource, history, lenderScores, latest, change } =
  useCreditScoreHistory({ userId: () => props.userId });
const client = useQueryClient();
const recent = computed(() => history.value.slice(-12).reverse());
const dateLabel = (date: string) => format(parseISO(date), 'MMM d, yyyy');
const importSource = computed({
  get: () => activeSource.value.value,
  set: (value) => {
    selected.value = value;
  },
});

const importOpen = ref(false);
const entry = ref('');
const entryError = ref('');
const target = ref<CreditScoreEntry>();
const noticeOpen = ref(false);
const notice = ref<LenderScore>();
function editNotice(item?: LenderScore) {
  notice.value = item;
  entryError.value = '';
  noticeOpen.value = true;
}
const add = useMutation({
  mutationFn: addCreditScores,
  onSuccess: async (updated) => {
    await client.cancelQueries({ queryKey: queryKey.value });
    client.setQueryData(queryKey.value, updated);
    if (noticeOpen.value) {
      noticeOpen.value = false;
    } else {
      importOpen.value = false;
      entry.value = '';
    }
  },
  onError: () => {
    entryError.value = 'Could not save your scores. Try again.';
  },
});
const remove = useMutation({
  mutationFn: deleteCreditScore,
  onSuccess: async (updated) => {
    await client.cancelQueries({ queryKey: queryKey.value });
    client.setQueryData(queryKey.value, updated);
    target.value = undefined;
  },
});
const { isPending: isSaving } = add;
const { isPending: isRemoving, isError: removalError } = remove;

async function readFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  input.value = '';
  try {
    entry.value = await file.text();
    const result = parseCreditScores({ input: entry.value, today: format(new Date(), 'yyyy-MM-dd') });
    if (result.source) selected.value = result.source;
    entryError.value = result.error ?? '';
  } catch {
    entryError.value = 'Could not read the selected CSV file.';
  }
}

function save() {
  const result = parseCreditScores({ input: entry.value, today: format(new Date(), 'yyyy-MM-dd') });
  entryError.value = result.error ?? '';
  if (result.observations) {
    const source = result.source ?? activeSource.value.value;
    selected.value = source;
    add.mutate(result.observations.map((observation) => ({ ...observation, source })));
  }
}
</script>

<template>
  <Card id="fico-score" class="@container/credit-score scroll-mt-4">
    <CardHeader
      class="gap-4 @md/credit-score:flex-row @md/credit-score:items-center @md/credit-score:justify-between @md/credit-score:space-y-0"
    >
      <div class="space-y-1">
        <CardTitle class="flex items-center gap-2">
          <GaugeIcon class="text-primary-text size-5" aria-hidden="true" />
          FICO score
        </CardTitle>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <SelectField
          :model-value="activeSource"
          :values="creditScoreSources"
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
        <CreditScoreGauge :observation="latest" :source="activeSource" :change="change" />
        <section class="border-border space-y-3 border-t pt-4">
          <h3 class="font-semibold">{{ $t('dashboard.widgets.fico.historyTitle') }}</h3>
          <CreditScoreChart v-if="history.length > 1" :observations="history" />
          <p v-else class="text-muted-foreground text-sm">{{ $t('dashboard.widgets.fico.needsMore') }}</p>
        </section>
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
    </CardContent>
  </Card>

  <Card v-if="!isPending && !isError" id="lender-scores" class="@container/lender scroll-mt-4">
    <CardHeader class="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
      <CardTitle class="flex items-center gap-2">
        <FileTextIcon class="text-primary-text size-5" aria-hidden="true" />
        Lender scores
      </CardTitle>
      <Button variant="outline" @click="editNotice()">
        <PlusIcon class="size-4" aria-hidden="true" /> Add lender score
      </Button>
    </CardHeader>
    <CardContent>
      <p v-if="!lenderScores.length" class="text-muted-foreground text-sm">
        Save a score from a credit decision, even if you don’t know the model yet.
      </p>
      <ul v-else class="divide-border divide-y">
        <li
          v-for="item in lenderScores"
          :key="item.source"
          class="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 py-2 first:pt-0 last:pb-0 @md/lender:grid-cols-[auto_1fr_auto]"
        >
          <span class="text-3xl font-semibold tabular-nums">{{ item.score }}</span>
          <div class="col-span-2 min-w-0 space-y-0.5 text-sm wrap-anywhere @md/lender:col-span-1">
            <p class="text-base font-medium">{{ item.issuer }}</p>
            <p>{{ item.model || 'Model unknown' }} · {{ item.bureau || 'Bureau unknown' }}</p>
            <p class="text-muted-foreground">
              {{ item.scoreDate ? 'As of ' + dateLabel(item.scoreDate) : 'Score date unknown' }} · Recorded
              {{ dateLabel(item.date) }}
            </p>
          </div>
          <div class="col-start-2 row-start-1 flex items-center @md/lender:col-start-3">
            <Button variant="ghost" size="sm" :aria-label="`Edit score from ${item.issuer}`" @click="editNotice(item)"
              >Edit</Button
            >
            <Button
              variant="ghost"
              size="icon"
              :aria-label="`Remove score from ${item.issuer}`"
              @click="
                remove.reset();
                target = item;
              "
            >
              <Trash2Icon class="size-4" aria-hidden="true" />
            </Button>
          </div>
        </li>
      </ul>
    </CardContent>
  </Card>
  <LenderScoreDialog
    v-if="noticeOpen"
    :entry="notice"
    :saving="isSaving"
    :error="entryError"
    @close="noticeOpen = false"
    @save="add.mutate([$event])"
  />

  <ResponsiveDialog v-model:open="importOpen">
    <template #title>Add FICO scores</template>
    <template #description>{{ activeSource.label }} · {{ activeSource.model }} · {{ activeSource.bureau }}</template>
    <form class="space-y-3" @submit.prevent="save">
      <label class="grid gap-1.5 text-sm">
        Source
        <select
          v-model="importSource"
          class="border-input bg-background w-full min-w-0 rounded-md border px-2 py-1.5 text-base sm:text-sm"
        >
          <option v-for="provider in creditScoreSources" :key="provider.value" :value="provider.value">
            {{ provider.label }}
          </option>
        </select>
      </label>
      <a
        :href="activeSource.url"
        class="text-primary-text inline-flex items-center gap-1 text-sm hover:underline"
        target="_blank"
        rel="noopener noreferrer"
      >
        Open {{ activeSource.label }} <ArrowUpRightIcon class="size-4" aria-hidden="true" />
      </a>
      <label class="grid gap-1.5 text-sm">
        Credit score CSV
        <input
          type="file"
          accept=".csv,text/csv"
          class="border-input file:bg-muted w-full min-w-0 rounded-md border p-1 text-sm file:mr-2 file:rounded-sm file:px-2 file:py-1"
          :disabled="isSaving"
          @change="readFile"
        />
      </label>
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
    <template #description v-if="target"
      >{{ 'issuer' in target ? target.issuer + ' / ' : '' }}{{ dateLabel(target.date) }} · {{ target.score }}</template
    >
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
