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
      <SettingRow :label="$t('settings.reports.recipient.label')" :description="recipientDescription">
        <InputField
          v-model="recipientDraft"
          type="email"
          :placeholder="$t('settings.reports.recipient.placeholder')"
          :disabled="isUpdating || isPatching"
          class="w-72 max-w-full"
          @blur="saveRecipient"
          @keydown.enter.prevent="saveRecipient"
        />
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
import InputField from '@/components/fields/input-field.vue';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { useUserStore } from '@/stores';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { storeToRefs } from 'pinia';

import SettingRow from '../general/rows/setting-row.vue';

const { t } = useI18n();
const { user } = storeToRefs(useUserStore());
const { data: settings, mutateAsync, patchAsync, isUpdating, isPatching } = useUserSettings();
const saved = ref(false);
const error = ref(false);
const recipientDraft = ref('');
const enabled = computed(() => settings.value?.weeklyTransactionEmail ?? true);
const description = computed(() => t('settings.reports.tuesday.description'));
const recipientDescription = computed(() =>
  t('settings.reports.recipient.description', { email: user.value?.email ?? '' }),
);

watch(
  settings,
  (value) => {
    recipientDraft.value = value?.weeklyTransactionEmailRecipient ?? '';
  },
  { immediate: true },
);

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

const saveRecipient = async () => {
  const recipient = recipientDraft.value.trim().toLowerCase();
  if (recipient === (settings.value?.weeklyTransactionEmailRecipient ?? '')) return;
  saved.value = false;
  error.value = false;
  try {
    await patchAsync({ weeklyTransactionEmailRecipient: recipient || null });
    recipientDraft.value = recipient;
    saved.value = true;
  } catch {
    error.value = true;
  }
};
</script>
