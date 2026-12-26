<script setup lang="ts">
import { type RewardFilters, type RewardSort } from '@/pages/credit-cards/transaction-reward-display';
import { ChevronDownIcon, CoinsIcon } from '@lucide/vue';
import { computed, ref, watch } from 'vue';

const filters = defineModel<RewardFilters>({ required: true });
const sort = defineModel<RewardSort>('sort', { required: true });
const fields = ['amountMin', 'amountMax', 'rateMin', 'rateMax'] as const;
const active = computed(() => !!sort.value || Object.keys(filters.value).length > 0);
const open = ref(active.value);
const draft = ref<RewardFilters>({ ...filters.value });
watch(filters, (next) => {
  draft.value = { ...next };
});
const valid = computed(
  () =>
    (draft.value.amountMin ?? 0) <= (draft.value.amountMax ?? Infinity) &&
    (draft.value.rateMin ?? 0) <= (draft.value.rateMax ?? Infinity) &&
    Object.values(draft.value).every((value) => value >= 0 && Number.isFinite(value)),
);

function updateField(field: (typeof fields)[number], event: Event) {
  const input = event.target as HTMLInputElement;
  if (input.validity.badInput) return;
  if (input.value === '') delete draft.value[field];
  else draft.value[field] = input.valueAsNumber;
  if (valid.value) filters.value = { ...draft.value };
}
</script>

<template>
  <div class="min-w-0">
    <button
      type="button"
      :aria-expanded="open"
      class="hover:bg-hover flex min-h-9 w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm"
      @click="open = !open"
    >
      <CoinsIcon class="text-muted-foreground size-4" />
      {{ $t('transactions.table.columns.cashBackAmount') }}
      <span v-if="active" class="bg-primary size-2 rounded-full" />
      <ChevronDownIcon class="ml-auto size-4" :class="open && 'rotate-180'" />
    </button>
    <div v-if="open" class="grid grid-cols-2 gap-2 p-2">
      <div class="relative col-span-2">
        <select
          v-model="sort"
          aria-label="Transaction order"
          class="border-input bg-card text-foreground min-h-11 w-full appearance-none rounded-md border pr-8 pl-2 text-sm dark:scheme-dark"
        >
          <option value="">Transaction order</option>
          <option value="cashBack">Highest cash back</option>
          <option value="cashBackAscending">Lowest cash back</option>
          <option value="rate">Highest reward rate</option>
          <option value="rateAscending">Lowest reward rate</option>
        </select>
        <ChevronDownIcon
          class="text-muted-foreground pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2"
        />
      </div>
      <label v-for="field in fields" :key="field" class="min-w-0 space-y-1 text-xs">
        <span class="block">{{ $t(`transactions.rewardFilters.${field}`) }}</span>
        <input
          :value="draft[field]"
          type="number"
          min="0"
          step="0.01"
          inputmode="decimal"
          class="border-input bg-card min-h-11 w-full rounded-md border px-2 py-1.5 text-sm dark:scheme-dark"
          @input="updateField(field, $event)"
        />
      </label>
      <p v-if="!valid" class="text-destructive-text col-span-2 text-xs" role="alert">
        {{ $t('transactions.rewardFilters.invalid') }}
      </p>
    </div>
  </div>
</template>
