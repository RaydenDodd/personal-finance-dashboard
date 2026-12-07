<script setup lang="ts">
import { computed, inject, type Ref } from 'vue';

const props = defineProps<{ to?: HTMLElement | null }>();
const defaultTarget = inject<Ref<HTMLElement | null> | null>('widget-header-controls', null);
const target = computed(() => props.to ?? defaultTarget?.value);
</script>
<template>
  <Teleport v-if="target" :to="target"><slot /></Teleport><slot v-else />
</template>
