<script setup lang="ts">
import InputField from '@/components/fields/input-field.vue';
import SelectField from '@/components/fields/select-field.vue';
import { Button } from '@/components/lib/ui/button';
import { computed, ref, watch } from 'vue';

import { type BonusCategory, purchaseCategories } from '../card-catalog';
import { type DiscoverCalendarOverrides, discoverCalendar, discoverQuarterMonths } from '../discover-calendar';

const props = defineProps<{ year: string; overrides?: DiscoverCalendarOverrides }>();
const emit = defineEmits<{ save: [overrides: DiscoverCalendarOverrides] }>();

const quarterOptions = discoverQuarterMonths.map((value, index) => ({ value, label: `Q${index + 1}` }));
const year = ref<string | number | null>(props.year);
const quarter = ref<(typeof quarterOptions)[number] | null>(quarterOptions[0]!);
const categories = ref<BonusCategory[]>([]);
const options = Object.keys(purchaseCategories) as BonusCategory[];
const defaults: Readonly<Record<string, readonly BonusCategory[]>> = discoverCalendar;
const selected = computed(() =>
  /^20\d{2}$/.test(String(year.value)) && quarter.value ? `${year.value}-${quarter.value.value}` : '',
);
const existing = computed(() => props.overrides?.[selected.value]);

watch(
  [selected, existing],
  ([key, override]) => {
    categories.value = [...(override ?? defaults[key] ?? [])];
  },
  { immediate: true },
);

function toggle(category: BonusCategory) {
  categories.value = categories.value.includes(category)
    ? categories.value.filter((value) => value !== category)
    : [...categories.value, category];
}

function save() {
  if (!selected.value || !categories.value.length) return;
  emit('save', { ...props.overrides, [selected.value]: categories.value });
}

function reset() {
  const overrides = { ...props.overrides };
  delete overrides[selected.value];
  emit('save', overrides);
}
</script>

<template>
  <details class="border-border rounded-md border px-3 py-2 text-sm">
    <summary class="cursor-pointer font-medium">{{ $t('discoverCalendar.edit') }}</summary>
    <div class="mt-3 space-y-3">
      <p class="text-muted-foreground">{{ $t('discoverCalendar.instructions') }}</p>
      <div class="grid grid-cols-2 gap-2">
        <InputField
          v-model="year"
          type="number"
          size="sm"
          :label="$t('discoverCalendar.year')"
          :placeholder="props.year"
        />
        <SelectField
          v-model="quarter"
          :values="quarterOptions"
          size="sm"
          :label="$t('discoverCalendar.quarter')"
          :placeholder="$t('discoverCalendar.quarter')"
        />
      </div>
      <div v-if="selected" class="flex flex-wrap gap-1">
        <Button
          v-for="category in options"
          :key="category"
          :variant="categories.includes(category) ? 'soft-primary' : 'outline'"
          size="xs"
          type="button"
          :aria-pressed="categories.includes(category)"
          @click="toggle(category)"
        >
          {{ purchaseCategories[category].label }}
        </Button>
      </div>
      <div class="flex flex-wrap gap-2">
        <Button type="button" size="xs" :disabled="!selected || !categories.length" @click="save">
          {{ $t('discoverCalendar.save') }}
        </Button>
        <Button v-if="existing" type="button" variant="ghost" size="xs" @click="reset">
          {{ $t('discoverCalendar.clear') }}
        </Button>
      </div>
    </div>
  </details>
</template>
