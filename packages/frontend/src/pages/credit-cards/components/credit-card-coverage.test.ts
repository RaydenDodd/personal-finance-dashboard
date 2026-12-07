import { cardProducts } from '@bt/shared/credit-cards/card-catalog';
import { mount } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { createI18n } from 'vue-i18n';

import CreditCardCoverage from './credit-card-coverage.vue';

vi.mock('../use-credit-card-wallet', () => ({
  useCreditCardWallet: () => ({
    isAccountsFetched: ref(true),
    isAccountsError: ref(false),
    cards: ref([
      { id: 'discover', name: cardProducts.discover.name, product: cardProducts.discover, rewardsModeled: true },
      {
        id: 'amex',
        name: cardProducts.blueCash.name,
        product: cardProducts.blueCash,
        rewardsModeled: true,
        onlineRetailCapConfirmedOn: { '2026': '2026-12-01' },
      },
    ]),
  }),
}));

it('shows one uncapped rate and its card even after the annual cap is confirmed', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 6));
  const wrapper = mount(CreditCardCoverage, {
    global: {
      plugins: [createI18n({ legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false })],
    },
  });
  try {
    const onlineRetail = wrapper.findAll('li').find((row) => row.get('p').text() === 'Online retail')!;
    expect(onlineRetail.findAll('p').map((label) => label.text())).toEqual([
      'Online retail',
      cardProducts.blueCash.name,
    ]);
    expect(onlineRetail.get('span').text()).toBe('3%');
  } finally {
    wrapper.unmount();
    vi.useRealTimers();
  }
});
