import { expect, it, jest } from '@jest/globals';
import * as Transactions from '@models/transactions.model';

import { getTransactions } from './get-transactions';

jest.mock('@models/transactions.model', () => ({ findWithFilters: jest.fn(async () => []) }));
jest.mock('@models/tracker-transactions.model', () => ({}));
jest.mock('@models/trackers.model', () => ({}));
jest.mock('@models/users.model', () => ({}));
jest.mock('@services/account-visibility', () => ({
  getAccountVisibility: jest.fn(async () => ({ hiddenAccountIds: ['broker'] })),
}));
jest.mock('@services/sharing/auth/get-accessible-account-ids.service', () => ({
  getAccessibleAccountIdsForUser: jest.fn(async () => ['broker', 'checking', 'shared']),
}));
jest.mock('@services/sharing/auth/get-accessible-tracker-ids.service', () => ({
  getAccessibleTrackerIdsForUser: jest.fn(async () => ['tracker']),
}));
jest.mock('@services/transactions/payment-legs', () => ({ attachPaymentParts: jest.fn(async () => []) }));
jest.mock('@services/tx-refunds/attach-refunded-amounts', () => ({ attachRefundedAmounts: jest.fn() }));

it('applies the account filter before pagination, keeping other shares and client exclusions', async () => {
  await getTransactions({ userId: 1, from: 4, limit: 3, excludeAccountIds: ['shared'] });
  expect(Transactions.findWithFilters).toHaveBeenCalledWith(
    expect.objectContaining({
      accountIds: ['checking', 'shared'],
      excludeAccountIds: ['shared', 'broker'],
      completeness: { page: { offset: 4, limit: 3 } },
      excludePaymentLegsWithMainIn: ['checking', 'shared'],
    }),
  );
});
it('an explicit hidden selection cannot fall back to all accounts', async () => {
  jest.mocked(Transactions.findWithFilters).mockClear();
  expect(await getTransactions({ userId: 1, accountIds: ['broker'] })).toEqual([]);
  expect(Transactions.findWithFilters).not.toHaveBeenCalled();
});
it('tracker visibility never restores hidden rows', async () => {
  await getTransactions({ userId: 1, trackerIds: ['tracker'] });
  expect(Transactions.findWithFilters).toHaveBeenCalledWith(
    expect.objectContaining({ excludeAccountIds: ['broker'], trackerIds: ['tracker'] }),
  );
});
