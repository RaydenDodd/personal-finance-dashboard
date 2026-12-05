<script setup lang="ts">
import { XIcon } from '@lucide/vue';

defineProps<{ count: number; label?: string }>();
defineEmits<{ clear: [] }>();
</script>

<template>
  <div class="inline-flex h-10 w-fit items-center gap-2 rounded-md border px-3 text-sm">
    <span>{{ label ?? 'Calendar activity' }} ({{ count }})</span>
    <button
      type="button"
      class="text-muted-foreground hover:text-foreground"
      :aria-label="label ? 'Clear reward purchases filter' : 'Clear calendar activity filter'"
      @click="$emit('clear')"
    >
      <XIcon class="size-4" aria-hidden="true" />
    </button>
  </div>
</template>
