import layout from '@/i18n/locales/chunks/en/layout.json';
import { mount } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';

import RewardTotalsDialog from './reward-totals-dialog.vue';

vi.mock('@/composable/formatters', () => ({
  useFormatCurrency: () => ({
    formatBaseCurrency: (amount: number) => '$' + amount.toFixed(2),
    formatAmountByCurrencyCode: ({ amount, currencyCode }: { amount: number; currencyCode: string }) =>
      currencyCode + ' ' + amount.toFixed(2),
  }),
}));

it('shows the sources of earned rewards and distinguishes credits posted during the period', () => {
  const wrapper = mount(RewardTotalsDialog, {
    props: {
      ready: true,
      reportRange: 'January',
      totals: {
        earned: 24.5,
        issuerCashCents: 925,
        issuerStatementPointsValue: 12,
        estimatedPurchaseCashBack: 3.25,
        posted: 20,
        merchantOfferCredits: 5,
      },
    },
    global: {
      plugins: [createI18n({ legacy: false, locale: 'en', messages: { en: layout } })],
      stubs: { ResponsiveDialog: { template: '<section><slot /></section>' } },
    },
  });
  const rows = wrapper
    .findAll('dt')
    .map((label) => [label.text(), label.element.nextElementSibling?.textContent?.trim()]);
  expect(rows).toEqual([
    ['Total rewards earned', 'USD 24.50'],
    ['Issuer-reported cash back', 'USD 9.25'],
    ['Cash value of statement points', 'USD 12.00'],
    ['Estimated purchase rewards', 'USD 3.25'],
    ['Rewards redeemed as card credits', 'USD 20.00'],
    ['Merchant offer credits', 'USD 5.00'],
  ]);
});
