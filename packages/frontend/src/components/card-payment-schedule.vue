<script setup lang="ts">
import { isFundingAccount } from '@bt/shared/credit-cards/payment-schedule';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { useAccountsStore, useUserStore } from '@/stores';
import { paymentCycles } from '@bt/shared/credit-cards/payment-schedule';
import { isOwnedCreditCard, type CardPaymentSchedule } from '@bt/shared/credit-cards/rewards';
import { type AccountModel } from '@bt/shared/types';
import { CalendarDaysIcon } from '@lucide/vue';
import { useQueryClient } from '@tanstack/vue-query';
import { addMonths, format } from 'date-fns';
import { computed, ref, watch } from 'vue';

const props = defineProps<{ account: AccountModel }>();
const accounts = useAccountsStore();
const user = useUserStore();
const { data, patch, isPatching } = useUserSettings();
const client = useQueryClient();
const saved = computed(() => data.value?.creditCardPreferences?.[props.account.id]?.paymentSchedule);
const empty = (): CardPaymentSchedule => ({
  dueDay: null,
  closeDay: null,
  paymentDay: null,
  businessDay: 'next',
  fundingAccountId: null,
  paymentAmount: null,
  paymentDueDate: null,
});
const draft = ref(empty());
const message = ref('');
watch(
  [() => props.account.id, saved],
  () => {
    draft.value = { ...(saved.value ?? empty()) };
    message.value = '';
  },
  { immediate: true },
);
const sources = computed(() =>
  accounts.activeAccounts.filter(
    (a) => a.userId === props.account.userId && a.currencyCode === props.account.currencyCode && isFundingAccount(a),
  ),
);
const days = [
  { key: 'closeDay', label: 'Statement closes' },
  { key: 'dueDay', label: 'Payment due' },
  { key: 'paymentDay', label: 'Leaves bank' },
] as const;
const today = format(new Date(), 'yyyy-MM-dd');
const next = (schedule: CardPaymentSchedule) =>
  paymentCycles({ schedule, from: today, to: format(addMonths(new Date(), 2), 'yyyy-MM-dd') }).find(
    (c) => c.debitDate >= today,
  );
const cycle = computed(() => next(draft.value));
const current = computed(() => saved.value && next(saved.value));
const stale = computed(() => draft.value.paymentDueDate !== cycle.value?.dueDate);
const amount = computed({
  get: () => (stale.value ? null : draft.value.paymentAmount),
  set: (v: string | number | null) => {
    draft.value.paymentAmount = v === '' || v === null ? null : Number(v);
    draft.value.paymentDueDate = draft.value.paymentAmount === null ? null : (cycle.value?.dueDate ?? null);
  },
});
const save = (reset = false) => {
  const schedule = reset
    ? empty()
    : {
        ...draft.value,
        paymentAmount: amount.value === null ? null : Number(amount.value),
        paymentDueDate: amount.value === null ? null : (cycle.value?.dueDate ?? null),
      };
  patch(
    { creditCardPreferences: { [props.account.id]: { paymentSchedule: schedule } } },
    {
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.calendarBalanceForecast });
        void client.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.lowBalanceForecast });
        message.value = reset ? 'Schedule cleared' : 'Schedule saved';
      },
    },
  );
};
</script>

<template>
  <details v-if="isOwnedCreditCard({ account, userId: user.user?.id })" class="border-border rounded-lg border text-sm">
    <summary class="cursor-pointer px-3 py-2">
      <CalendarDaysIcon class="mr-1 inline size-4" /> Payment schedule
      <span class="text-muted-foreground ml-1 text-xs">{{
        current ? (saved?.dueDay ? 'Due ' + current.dueDate + ' · ' : '') + 'Debit ' + current.debitDate : 'Set dates'
      }}</span>
    </summary>
    <form class="grid gap-3 p-3 pt-1" @submit.prevent="save()" @input="message = ''">
      <div class="grid grid-cols-3 gap-2">
        <label v-for="field in days" :key="field.key" class="grid min-w-0 gap-1 text-xs"
          >{{ field.label }}
          <select v-model="draft[field.key]" class="bg-background border-border w-full rounded-md border p-2 text-sm">
            <option :value="null">{{ field.key === 'paymentDay' ? 'Due day' : 'Unset' }}</option>
            <option v-for="n in 31" :key="n" :value="n">{{ n }}</option>
          </select>
        </label>
      </div>
      <p class="text-muted-foreground text-xs">
        Use the usual day of the month. Short months use the last day. A debit day higher than the due day means the
        previous month.
      </p>
      <label class="grid gap-1"
        >On weekends and US bank holidays
        <select v-model="draft.businessDay" class="bg-background border-border w-full rounded-md border p-2">
          <option value="next">Next business day</option>
          <option value="previous">Previous business day</option>
          <option value="none">Keep the date</option>
        </select>
      </label>
      <label class="grid min-w-0 gap-1"
        >Pay from
        <select v-model="draft.fundingAccountId" class="bg-background border-border w-full rounded-md border p-2">
          <option :value="null">No balance projection</option>
          <option v-for="source in sources" :key="source.id" :value="source.id">{{ source.name }}</option>
        </select>
      </label>
      <template v-if="cycle">
        <p class="text-xs">
          <template v-if="draft.dueDay">Due {{ cycle.dueDate }} ·</template> Estimated debit {{ cycle.debitDate
          }}<span v-if="cycle.closeDate"> · Statement closes {{ cycle.closeDate }}</span>
        </p>
        <label v-if="draft.fundingAccountId" class="grid gap-1"
          >Override next payment ({{ account.currencyCode }})
          <input
            v-model="amount"
            type="number"
            min="0"
            max="1000000000"
            step="any"
            class="bg-background border-border rounded-md border p-2"
            :placeholder="draft.closeDay ? 'Estimate from statement cycle' : 'Estimate from current card balance'"
          />
        </label>
      </template>
      <p class="text-muted-foreground text-xs">
        Calendar estimates only. Choose a due or debit day and a funding account to project a debit. This never
        schedules a payment with your bank.
      </p>
      <div class="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          :disabled="isPatching || !data"
          class="bg-primary text-primary-foreground rounded-md px-3 py-1.5 font-medium disabled:opacity-50"
        >
          Save schedule
        </button>
        <button
          v-if="saved"
          type="button"
          :disabled="isPatching"
          class="text-muted-foreground underline"
          @click="save(true)"
        >
          Clear
        </button>
        <span role="status" class="text-success-text text-xs">{{ message }}</span>
      </div>
    </form>
  </details>
</template>
