import { TRANSACTION_TYPES as Type, TRANSACTION_TRANSFER_NATURE as Nature } from '@bt/shared/types';
import { expect, it, jest } from '@jest/globals';
import Accounts from '@models/accounts.model';
import { findTransactions } from '@models/transactions-query';

import { getFundingCalendar } from './funding-calendar';

jest.mock('@models/accounts.model', () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock('@models/index', () => ({ connection: { sequelize: { query: jest.fn(async () => []) } } }));
jest.mock('@models/transactions-query', () => ({ findTransactions: jest.fn() }));
jest.mock('@services/account-visibility', () => ({
  visibleFundingRows: jest.fn(async (_owner: number, rows: unknown[]) => rows),
  getAccountVisibility: jest.fn(async () => ({
    hiddenAccountIds: ['broker', 'retirement'],
    hiddenFinanceAccountIds: ['r'],
  })),
}));
jest.mock('@services/personal-finance', () => ({ getFinanceAccounts: jest.fn(async () => []) }));
jest.mock('@services/bank-data-providers/enablebanking/utils/transaction-metadata', () => ({
  hasSettledStatus: () => true,
}));

it('filters both hidden investment mirrors before daily activity, reinvestments and drill-through', async () => {
  const accounts = ['broker', 'retirement', 'checking'].map((id) => ({
    id,
    name: id,
    accountCategory: id === 'checking' ? 'current-account' : 'investment',
  }));
  const tx = (id: string, accountId: string, amount: number, type: Type = Type.income) => ({
    id,
    accountId,
    time: new Date('2026-12-16T18:00:00Z'),
    currencyCode: 'USD',
    transactionType: type,
    transferNature: Nature.not_transfer,
    amount: { toNumber: () => amount },
    note: id,
  });
  jest.mocked(Accounts.findAll).mockResolvedValueOnce(accounts as never);
  jest
    .mocked(findTransactions)
    .mockResolvedValueOnce([
      tx('distribution', 'broker', 100),
      tx('buy', 'broker', 100, Type.expense),
      tx('dividend', 'retirement', 300),
      tx('pay', 'checking', 200),
    ] as never);
  const result = await getFundingCalendar({ userId: 1, from: '2026-12-01', to: '2026-12-31' });
  expect(result.entries).toEqual([expect.objectContaining({ id: 'pay', amount: 200, group: 'Income' })]);
  expect(Accounts.findAll).toHaveBeenCalledWith(
    expect.objectContaining({ where: { userId: 1, excludeFromStats: false } }),
  );
});
