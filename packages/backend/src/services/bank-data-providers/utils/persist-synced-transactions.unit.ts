import { ACCOUNT_TYPES } from '@bt/shared/types';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type Accounts from '@models/accounts.model';
import { findOneTransaction, findTransactions } from '@models/transactions-query';
import { createTransaction } from '@services/transactions';

import type { SyncedTransactionRow } from '../types';

jest.mock('@models/transactions-query', () => ({ findOneTransaction: jest.fn(), findTransactions: jest.fn() }));
jest.mock('@models/users.model', () => ({ getUserDefaultCategory: jest.fn(async () => 'default') }));
jest.mock('@services/transactions', () => ({ createTransaction: jest.fn() }));
jest.mock('@services/transactions/planned-matching', () => ({ accountHasPlannedRows: jest.fn(async () => false) }));
jest.mock('./notify-planned-confirmations', () => ({ notifyPlannedConfirmations: jest.fn() }));

import { persistSyncedTransactions } from './persist-synced-transactions';

const row = {
  originalId: 'provider-1',
  time: new Date('2026-11-01T12:00:00Z'),
  amount: '-12.34',
  note: 'merchant',
  externalData: { mcc: '5814' },
};
const sync = (rows: SyncedTransactionRow[] = [row]) =>
  persistSyncedTransactions({
    account: { id: 'account-1' } as Accounts,
    userId: 1,
    accountType: ACCOUNT_TYPES.simplefin,
    rows,
    matchPlanned: false,
    checkpoint: async () => {},
  });
beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(findOneTransaction).mockResolvedValue(null);
  jest.mocked(findTransactions).mockResolvedValue([]);
});
describe('historical import protection during provider persistence', () => {
  it('enriches MCC without replacing a corrected category, amount or provenance', async () => {
    const update = jest.fn(async (_values: Record<string, unknown>) => {});
    jest.mocked(findOneTransaction).mockResolvedValueOnce({ externalData: { historicalSource: 'csv' }, update } as any);
    const result = await sync();
    expect(update).toHaveBeenCalledWith({ externalData: { historicalSource: 'csv', mcc: '5814' } });
    expect(createTransaction).not.toHaveBeenCalled();
    expect(result.createdTransactionIds).toEqual([]);
  });
  it('does not emit a reconciled historical record for recategorization', async () => {
    jest.mocked(findOneTransaction).mockResolvedValue(null);
    jest
      .mocked(createTransaction)
      .mockResolvedValue(Object.assign([{ id: 'existing-historical' }], { reconciledHistorical: true }) as any);
    const result = await sync();
    expect(createTransaction).toHaveBeenCalledTimes(1);
    expect(result.createdTransactionIds).toEqual([]);
    expect(result.mergedIntoPlannedCount).toBe(0);
  });
});

describe('late-posting SimpleFIN transactions', () => {
  it('imports by posting date, preserves purchase date, and skips it on repeated syncs', async () => {
    const created = new Map<string, any>();
    jest
      .mocked(findOneTransaction)
      .mockImplementation(async (query: any) => created.get(query.where?.originalId) ?? null);
    jest.mocked(createTransaction).mockImplementation(async (payload: any) => {
      const existing = { id: 'late-row', externalData: payload.externalData, update: jest.fn() };
      created.set(payload.originalId, existing);
      return [existing] as any;
    });
    const run = () =>
      persistSyncedTransactions({
        account: { id: 'account-1' } as Accounts,
        userId: 1,
        accountType: ACCOUNT_TYPES.simplefin,
        matchPlanned: false,
        checkpoint: async () => {},
        createFromDate: new Date('2026-11-19Z'),
        rows: [{ ...row, time: new Date('2026-11-10Z'), postedAt: new Date('2026-11-22Z') }],
      });
    expect((await run()).createdTransactionIds).toEqual(['late-row']);
    expect((await run()).createdTransactionIds).toEqual([]);
    expect(createTransaction).toHaveBeenCalledTimes(1);
    expect(jest.mocked(createTransaction).mock.calls[0]![0].time).toEqual(new Date('2026-11-10Z'));
  });
});

describe('SimpleFIN pending settlement', () => {
  it('upgrades a same-id pending row in place without replacing user fields', async () => {
    const update = jest.fn(async (_values: Record<string, unknown>) => {});
    jest.mocked(findOneTransaction).mockResolvedValueOnce({
      id: 'pending-row',
      originalId: 'simplefin-id',
      note: 'merchant',
      externalData: { settlementStatus: 'PDNG', syncNote: 'merchant', mcc: '5814' },
      deletedAt: null,
      update,
    } as any);

    const result = await sync([
      {
        ...row,
        originalId: 'simplefin-id',
        externalData: { settlementStatus: 'BOOK', syncNote: 'merchant' },
      },
    ]);

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        originalId: 'simplefin-id',
        time: row.time,
        transactionType: expect.any(String),
        externalData: expect.objectContaining({ settlementStatus: 'BOOK', mcc: '5814' }),
      }),
    );
    expect(update.mock.calls[0]![0]).not.toHaveProperty('categoryId');
    expect(update.mock.calls[0]![0]).not.toHaveProperty('tags');
    expect(createTransaction).not.toHaveBeenCalled();
    expect(result.createdTransactionIds).toEqual([]);
  });

  it('matches a changed booked id to the nearest pending row and preserves the pending id for stale echoes', async () => {
    const pendingId = 'pending-simplefin-id';
    const update = jest.fn(async () => {});
    const pending = {
      id: 'pending-row',
      originalId: pendingId,
      note: 'merchant',
      time: new Date('2026-11-01T12:00:00Z'),
      externalData: { settlementStatus: 'PDNG', syncNote: 'merchant' },
      deletedAt: null,
      update,
    };
    jest.mocked(findTransactions).mockResolvedValueOnce([pending] as any);

    const result = await persistSyncedTransactions({
      account: { id: 'account-1', currencyCode: 'USD' } as Accounts,
      userId: 1,
      accountType: ACCOUNT_TYPES.simplefin,
      rows: [
        {
          ...row,
          originalId: 'booked-simplefin-id',
          time: new Date('2026-11-02T12:00:00Z'),
          externalData: { settlementStatus: 'BOOK', syncNote: 'merchant' },
        },
      ],
      matchPlanned: false,
      checkpoint: async () => {},
    });

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        originalId: 'booked-simplefin-id',
        externalData: expect.objectContaining({ settlementStatus: 'BOOK', pendingHash: pendingId }),
      }),
    );
    expect(createTransaction).not.toHaveBeenCalled();
    expect(result.createdTransactionIds).toEqual([]);
  });
});
