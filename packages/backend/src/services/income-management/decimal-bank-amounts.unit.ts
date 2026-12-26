import { expect, it, jest } from '@jest/globals';

import { getBankHistoryContext } from '../personal-finance/bank-history';
import { getBankIncome } from './index';

const mockQuery = jest.fn<() => Promise<unknown[]>>();
jest.mock('@models/index', () => ({
  connection: { sequelize: { query: () => mockQuery() } },
}));
jest.mock('@models/users-currencies.model', () => ({ getBaseCurrency: async () => ({ currencyCode: 'USD' }) }));
jest.mock('@services/account-visibility', () => ({
  getAccountVisibility: async () => ({ hiddenAccountIds: ['private'], hiddenFinanceAccountIds: [] }),
}));
jest.mock('./payroll', () => ({}));
jest.mock('../personal-finance/index', () => ({
  getFinanceDashboard: async () => ({
    snapshots: [{ date: '2026-12-01', accountId: 'manual', source: 'manual', verified: true, balance: 125.25 }],
    history: [],
  }),
}));

it('keeps DECIMAL bank income in dollars for payroll matching and respects account visibility', async () => {
  mockQuery.mockResolvedValueOnce([
    { accountId: 'checking', amount: '125.250000000000000000' },
    { accountId: 'private', amount: '800.000000000000000000' },
  ]);
  expect(await getBankIncome(1)).toEqual([{ accountId: 'checking', amount: 125.25 }]);
});

it('converts DECIMAL balances to USD cents once when comparing with a manual balance', async () => {
  mockQuery.mockResolvedValueOnce([
    { bankHistoryMappings: [{ nativeAccountIds: ['checking'], sourceAccountIds: ['manual'] }] },
  ]);
  mockQuery.mockResolvedValueOnce([{ accountId: 'checking', amount: '120.050000000000000000' }]);
  const context = await getBankHistoryContext(1);
  expect(context?.manualAdjustments).toEqual({ '2026-12-01': 520 });
});
