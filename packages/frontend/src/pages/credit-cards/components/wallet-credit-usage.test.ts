import { creditUsage, summarizeCreditUsage } from '@/common/utils/credit-utilization';
import { mount } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';

import WalletCreditUsage from './wallet-credit-usage.vue';

vi.mock('@/composable/formatters', () => ({
  useFormatCurrency: () => ({
    formatBaseCurrency: (n: number) => `USD ${n}`,
    formatAmountByCurrencyCode: ({ amount, currencyCode }: { amount: number; currencyCode: string }) =>
      `${currencyCode} ${amount}`,
  }),
}));
vi.mock('@/components/common/account-logo.vue', () => ({ default: { template: '<span />' } }));

it('uses a limit-weighted ratio and only counts debt with a known limit in utilization', () => {
  const totals = summarizeCreditUsage([
    { refUsed: 90, refLimit: 100 },
    { refUsed: 10, refLimit: 900 },
    { refUsed: 200, refLimit: 0 },
  ]);
  expect(totals).toMatchObject({
    debt: 300,
    used: 100,
    limit: 1000,
    available: 900,
    missing: 1,
    usage: { label: '10%' },
  });
  expect(summarizeCreditUsage([{ refUsed: 20, refLimit: 0 }]).usage).toBeUndefined();
});

it('reports over-limit usage while capping the bar and preserving other cards’ available credit', () => {
  const totals = summarizeCreditUsage([
    { refUsed: 240, refLimit: 100 },
    { refUsed: 0, refLimit: 100 },
  ]);
  expect(totals.available).toBe(100);
  expect(totals.usage).toMatchObject({ label: '120%', width: '100%', colors: { text: 'text-app-expense-color' } });
  expect(creditUsage({ used: 40, limit: 100 })?.colors.text).toBe('text-warning-text');
  expect(creditUsage({ used: 0.01, limit: 10000 })?.label).toBe('<0.1%');
  expect(creditUsage({ used: 0, limit: 100 })?.label).toBe('0%');
});

it('shows each account in native currency, ranked by usage, alongside current base currency totals', () => {
  const card = (name: string, debt: number, limit: number, currencyCode: string) => ({
    id: name,
    name,
    account: { name: name + ' (1234)', creditLimit: limit, currencyCode } as never,
    debt,
    usage: creditUsage({ used: debt, limit }),
  });
  const cards = [card('Unset', 10, 0, 'USD'), card('Low', 12, 600, 'USD'), card('High', 40, 80, 'EUR')];
  const totals = summarizeCreditUsage([
    { refUsed: 10, refLimit: 0 },
    { refUsed: 12, refLimit: 600 },
    { refUsed: 50, refLimit: 100 },
  ]);
  const wrapper = mount(WalletCreditUsage, {
    props: { cards, totals },
    global: { stubs: { RouterLink: { template: '<a><slot/></a>' } }, mocks: { $t: (k: string) => k } },
  });
  expect(wrapper.text()).toContain('8.9%');
  expect(wrapper.text()).toContain('USD 62 of USD 700');
  const rows = wrapper.findAll('li').map((row) => row.text().replace(/\s+/g, ' '));
  expect(rows[0]).toMatch(/High.*1234.*EUR 40 of EUR 80.*50%/);
  expect(rows[1]).toMatch(/Low.*USD 12 of USD 600.*2%/);
  expect(rows[2]).toMatch(/Unset.*USD 10.*Limit unknown/);
  expect(cards[0]?.name).toBe('Unset');
  wrapper.unmount();
});
