<script setup lang="ts">
defineProps<{ art: string }>();
</script>

<template>
  <!-- The issuer supplies AAA vertically and Attune with a narrow white border. -->
  <img
    :src="`/card-art/${art}`"
    alt=""
    class="pointer-events-none absolute object-cover"
    :class="[
      art === 'aaa-travel.webp'
        ? 'top-[62.95cqi] left-0 h-[100cqi] w-[62.95cqi] origin-top-left -rotate-90'
        : 'inset-x-0 top-0 aspect-[1.586] w-full',
      art === 'attune.jpg' && 'scale-105',
    ]"
  />
</template>
