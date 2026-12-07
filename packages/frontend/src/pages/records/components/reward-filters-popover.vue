<script setup lang="ts">
import { Button } from '@/components/lib/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/lib/ui/popover';
import { type RewardFilters } from '@/pages/credit-cards/transaction-reward-display';
import { FilterIcon } from '@lucide/vue';
import { computed, ref, watch } from 'vue';

const filters = defineModel<RewardFilters>({ required: true });
const open = ref(false);
const fields = ['amountMin', 'amountMax', 'rateMin', 'rateMax'] as const;
const draft = ref<Partial<Record<(typeof fields)[number], number | ''>>>({});
watch(open, (visible) => {
  if (visible) draft.value = { ...filters.value };
});
const active = computed(() => Object.keys(filters.value).length > 0);
const valid = computed(
  () =>
    (Number(draft.value.amountMin) || 0) <=
      (draft.value.amountMax === undefined || draft.value.amountMax === ''
        ? Infinity
        : Number(draft.value.amountMax)) &&
    (Number(draft.value.rateMin) || 0) <=
      (draft.value.rateMax === undefined || draft.value.rateMax === '' ? Infinity : Number(draft.value.rateMax)),
);

function apply() {
  if (!valid.value) return;
  const next: RewardFilters = {};
  for (const field of fields) {
    const value = draft.value[field];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) next[field] = value;
  }
  filters.value = next;
  open.value = false;
}
</script>

<template>
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
      <Button size="sm" :variant="active ? 'secondary' : 'outline'">
        <FilterIcon class="size-4" aria-hidden="true" />
        {{ $t('transactions.rewardFilters.title') }}
      </Button>
    </PopoverTrigger>
    <PopoverContent align="start" class="w-72 max-w-[calc(100vw-2rem)]">
      <form class="space-y-3" @submit.prevent="apply">
        <div class="grid grid-cols-2 gap-2">
          <label v-for="field in fields" :key="field" class="min-w-0 space-y-1 text-xs">
            <span class="block">{{ $t(`transactions.rewardFilters.${field}`) }}</span>
            <input
              v-model.number="draft[field]"
              type="number"
              min="0"
              step="0.01"
              inputmode="decimal"
              class="border-input bg-background w-full rounded-md border px-2 py-1.5 text-sm"
            />
          </label>
        </div>
        <p v-if="!valid" class="text-destructive-text text-xs" role="alert">
          {{ $t('transactions.rewardFilters.invalid') }}
        </p>
        <div class="flex justify-end gap-2">
          <Button
            size="sm"
            type="button"
            variant="ghost"
            @click="
              filters = {};
              open = false;
            "
            >{{ $t('transactions.filters.reset') }}</Button
          >
          <Button size="sm" type="submit" :disabled="!valid">{{ $t('transactions.rewardFilters.apply') }}</Button>
        </div>
      </form>
    </PopoverContent>
  </Popover>
</template>
