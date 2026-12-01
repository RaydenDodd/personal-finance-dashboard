<template>
  <Card class="max-w-4xl">
    <CardHeader class="border-b">
      <h2 class="mb-2 text-2xl font-semibold">{{ $t('settings.reports.title') }}</h2>
      <p class="text-sm opacity-80">{{ $t('settings.reports.description') }}</p>
    </CardHeader>
    <CardContent class="mt-6">
      <SettingRow :label="$t('settings.reports.tuesday.label')" :description="description">
        <Switch :model-value="enabled" :disabled="isUpdating" @update:model-value="updateEnabled" />
      </SettingRow>
      <p v-if="error" class="text-destructive mt-4 text-sm" role="alert">{{ $t('settings.reports.error') }}</p>
      <p v-else-if="saved" class="text-muted-foreground mt-4 text-sm" role="status">
        {{ $t('settings.reports.saved') }}
      </p>
    </CardContent>
  </Card>
</template>

<script setup lang="ts">
import { Card, CardContent, CardHeader } from '@/components/lib/ui/card';
import { Switch } from '@/components/lib/ui/switch';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { useUserStore } from '@/stores';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { storeToRefs } from 'pinia';

import SettingRow from '../general/rows/setting-row.vue';

const { t } = useI18n();
const { user } = storeToRefs(useUserStore());
const { data: settings, mutateAsync, isUpdating } = useUserSettings();
const saved = ref(false);
const error = ref(false);
const enabled = computed(() => settings.value?.weeklyTransactionEmail ?? true);
const description = computed(() => t('settings.reports.tuesday.description', { email: user.value?.email ?? '' }));

const updateEnabled = async (value: boolean) => {
  saved.value = false;
  error.value = false;
  try {
    await mutateAsync({ ...settings.value, weeklyTransactionEmail: value });
    saved.value = true;
  } catch {
    error.value = true;
  }
};
</script>
