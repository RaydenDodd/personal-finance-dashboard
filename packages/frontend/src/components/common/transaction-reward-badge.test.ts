import { transactionRewardsKey } from '@/pages/credit-cards/transaction-reward-display';
import type { RecordId } from '@bt/shared/types';
import { mount } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';
import { ref } from 'vue';

import TransactionRewardBadge from './transaction-reward-badge.vue';

vi.mock('@/composable/formatters', () => ({
  useFormatCurrency: () => ({
    formatAmountByCurrencyCode: ({ amount }: { amount: number }) => `$${amount.toFixed(2)}`,
  }),
}));

const transactionId = 'purchase' as RecordId;
const reward = {
  cashBack: 0.13,
  rate: 5.2,
  issuerRate: 5,
  potentialRate: 5,
  overCapSpend: 0,
  verified: true,
  issuerActivityPoints: undefined,
};

function render(props: { valueOnly?: 'amount' | 'rate'; expanded?: boolean }) {
  return mount(TransactionRewardBadge, {
    props: { transactionId, ...props },
    global: {
      provide: { [transactionRewardsKey]: ref(new Map([[transactionId, reward]])) },
      mocks: { $t: (key: string) => key },
    },
  });
}

it('renders the amount and rate in their own cells without a second rewards badge', () => {
  const amount = render({ valueOnly: 'amount' });
  const rate = render({ valueOnly: 'rate' });

  expect(amount.element.firstElementChild?.tagName).toBe('svg');
  expect(amount.find('div').exists()).toBe(false);
  expect(amount.text()).toContain('$0.13');
  expect(amount.text()).not.toContain('5.2%');
  expect(rate.text()).toBe('5%');
  expect(rate.find('svg').exists()).toBe(false);
  amount.unmount();
  rate.unmount();
});

it('keeps the effective rate alongside the displayed issuer rate', () => {
  const wrapper = render({ expanded: true });
  const [amount, rate, effectiveRate] = wrapper.get('dl').findAll('dd');
  expect(amount!.get('span:not(.sr-only)').text()).toBe('$0.13');
  expect(amount!.get('.sr-only').text()).toBe('dialogs.manageTransaction.rewards.verified');
  expect(rate!.text()).toBe('5%');
  expect(effectiveRate!.text()).toBe('5.2%');
  wrapper.unmount();
});
