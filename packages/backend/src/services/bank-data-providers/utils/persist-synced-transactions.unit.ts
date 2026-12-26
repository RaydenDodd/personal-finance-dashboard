import { ACCOUNT_TYPES } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type Accounts from '@models/accounts.model';
import { findOneTransaction, findTransactions } from '@models/transactions-query';
import { calculateRefAmount } from '@services/calculate-ref-amount.service';
import { createTransaction } from '@services/transactions';
import { Op } from 'sequelize';

import type { SyncedTransactionRow } from '../types';

jest.mock('@models/transactions-query', () => ({ findOneTransaction: jest.fn(), findTransactions: jest.fn() }));
jest.mock('@models/users.model', () => ({ getUserDefaultCategory: jest.fn(async () => 'default') }));
jest.mock('@services/transactions', () => ({ createTransaction: jest.fn() }));
jest.mock('@services/calculate-ref-amount.service', () => ({ calculateRefAmount: jest.fn() }));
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
  it('queries the exact pending amount without rounding fractional units to cents', async () => {
    jest.mocked(createTransaction).mockResolvedValue([{ id: 'booked' }] as any);
    await sync([{ ...row, amount: '-12.345', externalData: { settlementStatus: 'BOOK', syncNote: 'Merchant' } }]);
    expect(jest.mocked(findTransactions).mock.calls[0]![0].where).toMatchObject({ amount: '12.345' });
  });

  it('preserves eight equal fares through partial settlement, ID changes, replay and stale echoes', async () => {
    const fares = Array.from({ length: 8 }, (_, i) => ({
      ...row,
      originalId: `hold-${i}`,
      amount: '-3.00',
      note: 'Transit * Metro',
      externalData: { settlementStatus: 'PDNG', syncNote: 'Transit * Metro' },
    }));
    const booked = fares.map((fare, i) => ({
      ...fare,
      originalId: i === 7 ? fare.originalId : `posted-${i}`,
      externalData: { settlementStatus: 'BOOK', syncNote: 'TRANSIT METRO' },
    }));
    // Simulate the decimal column and all three provider-ID lookups, including pendingHash.
    const ledger: any[] = [];
    jest.mocked(findOneTransaction).mockImplementation(async ({ where }: any) => {
      if (where.originalId) return ledger.find((tx) => tx.originalId === where.originalId) ?? null;
      const expr = where[Op.and][1];
      return (
        ledger.find((tx) => expr.attribute.val.includes('pendingHash') && tx.externalData.pendingHash === expr.logic) ??
        null
      );
    });
    jest
      .mocked(findTransactions)
      .mockImplementation(async ({ where }: any) =>
        ledger.filter((tx) => tx.amount.toString() === where.amount && tx.externalData.settlementStatus === 'PDNG'),
      );
    jest.mocked(createTransaction).mockImplementation(async (values) => {
      const tx = { ...values, id: String(ledger.length), update: async (patch: object) => Object.assign(tx, patch) };
      ledger.push(tx);
      return [tx] as any;
    });

    expect((await sync(fares)).createdTransactionIds).toHaveLength(8);
    expect((await sync(fares)).createdTransactionIds).toEqual([]);
    // Still pending IDs occur later in the response and must be reserved.
    const partial = [...booked.slice(4), ...fares.slice(0, 4)];
    const partialResult = await sync(partial);
    expect(partialResult.createdTransactionIds).toEqual([]);
    expect(partialResult.settledTransactionIds.toSorted()).toEqual(['4', '5', '6', '7']);
    expect(ledger.slice(0, 4).map((tx) => tx.originalId)).toEqual(fares.slice(0, 4).map((tx) => tx.originalId));
    expect(ledger[7].originalId).toBe('hold-7');
    const rest = await sync(booked);
    expect(rest.createdTransactionIds).toEqual([]);
    expect(rest.settledTransactionIds.toSorted()).toEqual(['0', '1', '2', '3']);
    for (const batch of [booked, fares]) {
      expect(await sync(batch)).toMatchObject({ createdTransactionIds: [], settledTransactionIds: [] });
    }
    expect(ledger).toHaveLength(8);
    expect(new Set(ledger.map((tx) => tx.originalId))).toEqual(new Set(booked.map((tx) => tx.originalId)));
    expect(ledger.every((tx) => tx.externalData.settlementStatus === 'BOOK')).toBe(true);
    expect(Money.sum(ledger.map((tx) => tx.amount)).toCents()).toBe(2400);
  });

  it('keeps same-price purchases apart with conflicting merchants, absent text or different purchase days', async () => {
    const update = jest.fn();
    jest.mocked(findTransactions).mockResolvedValue([
      {
        id: 'other-hold',
        originalId: 'old',
        time: row.time,
        update,
        externalData: { settlementStatus: 'PDNG', syncNote: 'Coffee shop', transactedAt: 1770000000 },
      },
    ] as any);
    jest.mocked(createTransaction).mockResolvedValue([{ id: 'new' }] as any);
    for (const syncNote of ['Metro', '', 'Coffee shop']) {
      const transactedAt = syncNote === 'Coffee shop' ? 1770086400 : 1770000000;
      await sync([{ ...row, externalData: { settlementStatus: 'BOOK', syncNote, transactedAt } }]);
    }
    expect(update).not.toHaveBeenCalled();
    expect(createTransaction).toHaveBeenCalledTimes(3);
    expect(jest.mocked(findTransactions).mock.calls[0]![0].where).toMatchObject({ amount: '12.34' });
  });

  it('recalculates a changed settlement amount in the base currency without replacing an edited note', async () => {
    const update = jest.fn();
    jest.mocked(findOneTransaction).mockResolvedValueOnce({
      originalId: row.originalId,
      amount: Money.fromDecimal(10),
      time: row.time,
      userId: 1,
      currencyCode: 'EUR',
      refCurrencyCode: 'USD',
      note: 'My note',
      update,
      externalData: { settlementStatus: 'PDNG', syncNote: 'Bank note' },
    } as any);
    jest.mocked(calculateRefAmount).mockResolvedValueOnce(Money.fromDecimal(14));
    await sync([{ ...row, externalData: { settlementStatus: 'BOOK' } }]);
    expect(calculateRefAmount).toHaveBeenCalledWith({
      amount: Money.fromDecimal(12.34),
      userId: 1,
      definitionOwnerUserId: 1,
      baseCode: 'EUR',
      quoteCode: 'USD',
      date: row.time,
    });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ refAmount: Money.fromDecimal(14) }));
    expect(update.mock.calls[0]![0]).not.toHaveProperty('note');
  });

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
    expect(result.settledTransactionIds).toEqual(['pending-row']);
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
    expect(result.settledTransactionIds).toEqual(['pending-row']);
  });
});
