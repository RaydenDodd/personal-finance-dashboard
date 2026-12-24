import { TRANSACTION_TRANSFER_NATURE as Nature, TRANSACTION_TYPES as Type } from '@bt/shared/types';

import { deriveFundingCalendar, type FundingTransaction, type FundingAccount } from './funding-calendar-model';

const accounts: FundingAccount[] = [
  { id: 'bank', name: 'Checking', role: 'spendable' },
  { id: 'broker', name: 'M1', role: 'Investments' },
  { id: 'saving', name: 'Savings', role: 'Savings' },
];
const tx = (id: string, patch: Partial<FundingTransaction> = {}): FundingTransaction => ({
  id,
  accountId: 'bank',
  date: '2026-11-21',
  amount: 200,
  currency: 'USD',
  type: Type.expense,
  nature: Nature.not_transfer,
  transferId: null,
  note: '',
  eligible: true,
  ...patch,
});
const run = (transactions: FundingTransaction[]) =>
  deriveFundingCalendar({
    transactions,
    accounts,
    rules: [],
    ruleDestinations: [],
    from: '2026-11-01',
    to: '2026-11-30',
  });
describe('transaction-based funding calendar', () => {
  it('shows a matched Vanguard distribution and repurchase once, outside income and new contributions', () => {
    const investment = { accountId: 'broker', note: 'VANGUARD WINDSOR II INVESTOR CL', amount: 18.25 };
    const entries = deriveFundingCalendar({
      transactions: [
        tx('buy', investment),
        tx('receipt', { ...investment, type: Type.income }),
        tx('salary', { type: Type.income }),
      ],
      accounts,
      rules: [],
      ruleDestinations: [],
      from: '2026-11-01',
      to: '2026-11-30',
      reinvestments: new Map([['receipt', 'buy']]),
    });
    expect(entries).toMatchObject([
      {
        id: 'receipt',
        pairedTransactionId: 'buy',
        group: 'Investments',
        amount: 18.25,
        note: 'Likely reinvestment · M1',
        activityOnly: true,
      },
      { id: 'salary', group: 'Income', amount: 200 },
    ]);
  });
  it('counts an outgoing M1 payment even without a native portfolio transfer', () => {
    expect(run([tx('a', { note: 'M1' }), tx('b', { note: 'M1' })])).toMatchObject([
      { id: 'a', group: 'Investments', amount: 200 },
      { id: 'b', group: 'Investments', amount: 200 },
    ]);
  });
  it('surfaces posted purchases from an investment account as investment activity', () => {
    expect(run([tx('anthropic', { accountId: 'broker', amount: 83, note: 'Anthropic' })])).toMatchObject([
      {
        id: 'anthropic',
        group: 'Investments',
        label: 'Anthropic',
        amount: 83,
        note: 'Investment account activity · M1',
        activityOnly: true,
      },
    ]);
  });
  it('counts linked legs once on the outgoing date, even when the deposit posts next month', () => {
    expect(
      run([
        tx('a', { transferId: 'pair', nature: Nature.common_transfer, date: '2026-11-30', note: 'M1' }),
        tx('b', {
          accountId: 'broker',
          transferId: 'pair',
          nature: Nature.common_transfer,
          type: Type.income,
          date: '2026-12-02',
        }),
      ]),
    ).toMatchObject([{ id: 'a', group: 'Investments', date: '2026-11-30', amount: 200 }]);
  });
  it('keeps bank income, dividends, and savings transfers in their own groups', () => {
    expect(
      run([
        tx('salary', { type: Type.income, amount: 2300 }),
        tx('div', { accountId: 'broker', type: Type.income, amount: 0.85, note: 'CCL dividend' }),
        tx('interest', { accountId: 'saving', type: Type.income, amount: 0.12, note: 'Interest' }),
        tx('pending', { note: 'M1', eligible: false }),
        tx('save', { transferId: 's', nature: Nature.common_transfer }),
        tx('receive', { transferId: 's', nature: Nature.common_transfer, accountId: 'saving', type: Type.income }),
      ]),
    ).toMatchObject([
      { id: 'div', group: 'Income', label: 'CCL dividend', amount: 0.85 },
      { id: 'interest', group: 'Income', label: 'Interest', amount: 0.12 },
      { id: 'salary', group: 'Income', amount: 2300 },
      { id: 'save', group: 'Savings', amount: 200 },
    ]);
  });
  it('shows reinvestment activity without treating it as a contribution', () => {
    expect(
      run([
        tx('div', { accountId: 'broker', type: Type.income, amount: 0.85, note: 'Dividend' }),
        tx('reinvest', { accountId: 'broker', amount: 0.85, note: 'Dividend reinvestment' }),
      ]),
    ).toMatchObject([
      { id: 'div', group: 'Income', amount: 0.85 },
      { id: 'reinvest', group: 'Investments', amount: 0.85, activityOnly: true },
    ]);
  });
  it('uses confirmed destination rules without reading principal amounts', () => {
    const rows = deriveFundingCalendar({
      transactions: [tx('a', { note: 'ACH Savings', amount: 100 })],
      accounts,
      ruleDestinations: [{ id: 'target', name: 'Emergency Fund', role: 'Savings' }],
      rules: [
        {
          id: 'rule',
          sourceNativeAccountId: 'bank',
          destinationAccountId: 'target',
          exactDescription: 'ACH Savings',
          effectiveFrom: '2026-01-01',
          isEnabled: true,
        },
      ],
      from: '2026-11-01',
      to: '2026-11-30',
    });
    expect(rows).toMatchObject([{ group: 'Savings', label: 'Emergency Fund', amount: 100 }]);
  });
});
