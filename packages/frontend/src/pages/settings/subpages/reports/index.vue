<template>
  <Card class="max-w-4xl">
    <CardHeader class="border-b">
      <h2 class="mb-2 text-2xl font-semibold">{{ $t('settings.reports.title') }}</h2>
      <p class="text-sm opacity-80">{{ $t('settings.reports.description') }}</p>
    </CardHeader>
    <CardContent class="mt-6 space-y-6">
      <SettingRow
        :label="$t('settings.reports.tuesday.label')"
        :description="$t('settings.reports.tuesday.description')"
      >
        <Switch :model-value="enabled" :disabled="busy || !settings" @update:model-value="updateEnabled" />
      </SettingRow>
      <SettingRow :label="$t('settings.reports.recipient.label')" :description="recipientDescription">
        <div class="flex max-w-full flex-wrap items-center gap-2">
          <InputField
            v-model="recipientDraft"
            type="email"
            :placeholder="$t('settings.reports.recipient.placeholder')"
            :disabled="busy || !settings"
            class="w-72 max-w-full"
            @keydown.enter.prevent="saveRecipient"
          />
          <Button variant="outline" :disabled="busy || !settings || addressSaved" @click="saveRecipient">
            {{ $t('settings.reports.verification.saveAddress') }}
          </Button>
        </div>
      </SettingRow>
      <section v-if="enabled && settings" class="border-border space-y-3 rounded-lg border p-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0">
            <h3 class="text-sm font-medium">{{ $t('settings.reports.verification.label') }}</h3>
            <p class="text-muted-foreground mt-1 text-xs">
              {{ $t('settings.reports.verification.description') }}
            </p>
          </div>
          <span v-if="verification?.verified && addressSaved" class="text-sm font-medium" role="status">
            ✓ {{ $t('settings.reports.verification.verified') }}
          </span>
        </div>
        <p v-if="!addressSaved" class="text-muted-foreground text-sm">
          {{ $t('settings.reports.verification.saveFirst') }}
        </p>
        <p v-else-if="loadingStatus" class="text-muted-foreground text-sm" role="status">
          {{ $t('settings.reports.verification.loading') }}
        </p>
        <template v-else-if="verification && verification.error !== 'unavailable'">
          <p v-if="verification.recipient" class="text-sm break-all">{{ verification.recipient }}</p>
          <template v-if="!verification.verified">
            <p class="text-muted-foreground text-sm">{{ $t('settings.reports.verification.unverified') }}</p>
            <Button variant="outline" :disabled="busy || !verification.recipient" @click="sendCode">
              {{
                verification.pending
                  ? $t('settings.reports.verification.resend')
                  : $t('settings.reports.verification.send')
              }}
            </Button>
            <form v-if="verification.pending" class="flex flex-wrap items-end gap-2" @submit.prevent="confirmCode">
              <label class="space-y-1">
                <span class="text-sm">{{ $t('settings.reports.verification.code') }}</span>
                <input
                  v-model="code"
                  type="text"
                  inputmode="numeric"
                  autocomplete="one-time-code"
                  maxlength="8"
                  class="border-input bg-input-background focus-visible:ring-ring block w-40 rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-hidden"
                  :disabled="busy"
                />
              </label>
              <Button type="submit" :disabled="busy || !validCode">
                {{ $t('settings.reports.verification.confirm') }}
              </Button>
            </form>
          </template>
        </template>
        <template v-else>
          <p class="text-muted-foreground text-sm">{{ $t('settings.reports.verification.unavailable') }}</p>
          <Button variant="outline" :disabled="busy" @click="refreshVerification">
            {{ $t('settings.reports.verification.retry') }}
          </Button>
        </template>
        <p v-if="verificationMessage" class="text-sm" :class="{ 'text-destructive': verificationError }" role="status">
          {{ verificationMessage }}
        </p>
      </section>
      <p v-if="error" class="text-destructive text-sm" role="alert">{{ $t('settings.reports.error') }}</p>
      <p v-else-if="saved" class="text-muted-foreground text-sm" role="status">
        {{ $t('settings.reports.saved') }}
      </p>
    </CardContent>
  </Card>
</template>

<script setup lang="ts">
import {
  confirmReportVerification,
  getReportVerification,
  sendReportVerification,
  type ReportVerificationStatus,
} from '@/api/report-verification';
import InputField from '@/components/fields/input-field.vue';
import { Button } from '@/components/lib/ui/button';
import { Card, CardContent, CardHeader } from '@/components/lib/ui/card';
import { Switch } from '@/components/lib/ui/switch';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { useUserStore } from '@/stores';
import { storeToRefs } from 'pinia';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import SettingRow from '../../components/setting-row.vue';

const { t } = useI18n();
const { user } = storeToRefs(useUserStore());
const { data: settings, patchAsync, isUpdating, isPatching } = useUserSettings();
const saved = ref(false);
const error = ref(false);
const recipientDraft = ref('');
const enabled = computed(() => settings.value?.weeklyTransactionEmail ?? true);
const configuredRecipient = computed(() => settings.value?.weeklyTransactionEmailRecipient ?? '');
const addressSaved = computed(() => recipientDraft.value.trim().toLowerCase() === configuredRecipient.value);
const recipientDescription = computed(() =>
  t('settings.reports.recipient.description', { email: user.value?.email ?? '' }),
);
const verification = ref<ReportVerificationStatus | null>(null);
const loadingStatus = ref(false);
const working = ref(false);
const busy = computed(() => isUpdating.value || isPatching.value || working.value || loadingStatus.value);
const code = ref('');
const validCode = computed(() => /^[0-9]{8}$/.test(code.value.trim()));
const verificationMessage = ref('');
const verificationError = ref(false);
let generation = 0;

const refreshVerification = async () => {
  const request = ++generation;
  code.value = '';
  verificationMessage.value = '';
  verificationError.value = false;
  verification.value = null;
  if (!enabled.value || !settings.value) {
    loadingStatus.value = false;
    return;
  }
  loadingStatus.value = true;
  try {
    const result = await getReportVerification();
    if (request === generation) verification.value = result;
  } catch {
    // An unavailable bridge must never be displayed as verified.
  } finally {
    if (request === generation) loadingStatus.value = false;
  }
};

watch(
  configuredRecipient,
  (value) => {
    recipientDraft.value = value;
  },
  { immediate: true },
);
watch([configuredRecipient, enabled, () => user.value?.email, () => !!settings.value], refreshVerification, {
  immediate: true,
});

const updateEnabled = async (value: boolean) => {
  saved.value = false;
  error.value = false;
  try {
    await patchAsync({ weeklyTransactionEmail: value });
    saved.value = true;
  } catch {
    error.value = true;
  }
};

const saveRecipient = async () => {
  if (busy.value || addressSaved.value) return;
  const recipient = recipientDraft.value.trim().toLowerCase();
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

const showResult = (result: ReportVerificationStatus, action: 'send' | 'confirm') => {
  verification.value = result;
  verificationError.value = !!result.error;
  switch (result.error) {
    case 'rateLimited':
      verificationMessage.value = t('settings.reports.verification.rateLimited', { seconds: result.retryAfter });
      break;
    case 'invalidCode':
      verificationMessage.value = t('settings.reports.verification.invalidCode');
      break;
    case 'expired':
      verificationMessage.value = t('settings.reports.verification.expired');
      break;
    case 'sendFailed':
      verificationMessage.value = t('settings.reports.verification.sendFailed');
      break;
    case 'notEnabled':
      verificationMessage.value = t('settings.reports.verification.notEnabled');
      break;
    case 'unavailable':
      verificationMessage.value = t('settings.reports.verification.unavailable');
      break;
    default:
      verificationMessage.value = result.verified
        ? t('settings.reports.verification.confirmed')
        : action === 'send'
          ? t('settings.reports.verification.sent')
          : '';
  }
};

const runVerification = async (action: 'send' | 'confirm') => {
  if (busy.value || !addressSaved.value || !enabled.value) return;
  const request = generation;
  working.value = true;
  verificationMessage.value = '';
  verificationError.value = false;
  try {
    const result =
      action === 'send' ? await sendReportVerification() : await confirmReportVerification(code.value.trim());
    if (request === generation) {
      showResult(result, action);
      if (result.verified || action === 'send') code.value = '';
    }
  } catch {
    if (request === generation) {
      verificationError.value = true;
      verificationMessage.value = t('settings.reports.verification.unavailable');
    }
  } finally {
    working.value = false;
  }
};
const sendCode = () => runVerification('send');
const confirmCode = () => {
  if (validCode.value) return runVerification('confirm');
};
</script>
