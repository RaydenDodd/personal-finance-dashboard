<script setup lang="ts">
import { randomUuid } from '@/common/utils/random-id';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import DateField from '@/components/fields/date-field.vue';
import InputField from '@/components/fields/input-field.vue';
import { Button } from '@/components/lib/ui/button';
import type { LenderScore } from '@bt/shared/types';
import { format, parseISO } from 'date-fns';
import { computed, ref } from 'vue';

const props = defineProps<{ entry?: LenderScore; saving: boolean; error: string }>();
const emit = defineEmits<{ save: [score: LenderScore]; close: [] }>();

const source: LenderScore['source'] = props.entry?.source ?? `lender-${randomUuid()}`;
const date = props.entry?.date ?? format(new Date(), 'yyyy-MM-dd');
const issuer = ref(props.entry?.issuer ?? '');
const score = ref<number | null>(props.entry?.score ?? null);
const model = ref(props.entry?.model ?? '');
const bureau = ref(props.entry?.bureau ?? '');
const scoreDate = ref(props.entry?.scoreDate ? parseISO(props.entry.scoreDate) : undefined);
const valid = computed(
  () =>
    issuer.value.trim() &&
    score.value !== null &&
    Number.isInteger(score.value) &&
    score.value > 0 &&
    score.value <= 999 &&
    (!scoreDate.value || scoreDate.value <= parseISO(date)),
);

function save() {
  if (!valid.value || props.saving || score.value === null) return;
  emit('save', {
    source,
    date,
    issuer: issuer.value.trim(),
    score: score.value,
    model: model.value.trim() || undefined,
    bureau: bureau.value.trim() || undefined,
    scoreDate: scoreDate.value ? format(scoreDate.value, 'yyyy-MM-dd') : undefined,
  });
}
</script>

<template>
  <ResponsiveDialog :open="true" @update:open="if (!$event) emit('close');">
    <template #title>{{ entry ? 'Edit lender score' : 'Add lender score' }}</template>
    <template #description>Enter the score from your lender’s notice. You can add missing details later.</template>
    <form class="grid gap-3" @submit.prevent="save">
      <InputField v-model="issuer" label="Lender or card" required maxlength="100" />
      <InputField
        v-model="score"
        label="Credit score"
        type="number"
        inputmode="numeric"
        min="1"
        max="999"
        step="1"
        required
      />
      <InputField v-model="model" label="Scoring model (optional)" maxlength="100" />
      <InputField v-model="bureau" label="Credit bureau (optional)" maxlength="100" />
      <DateField
        v-model="scoreDate"
        label="Score date (optional)"
        mode="date"
        clearable
        :calendar-options="{ maxDate: parseISO(date) }"
        @clear="scoreDate = undefined"
      />
      <p v-if="error" class="text-destructive-text text-sm" role="alert">{{ error }}</p>
      <div class="flex justify-end gap-2">
        <Button type="button" variant="ghost" @click="emit('close')">Cancel</Button>
        <Button type="submit" :disabled="saving || !valid">Save score</Button>
      </div>
    </form>
  </ResponsiveDialog>
</template>
