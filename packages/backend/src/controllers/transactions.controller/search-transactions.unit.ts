import { generateRandomRecordId } from '@common/lib/record-id-helpers';
import type { CustomRequest } from '@common/types';
import { describe, expect, it, jest } from '@jest/globals';
import * as transactionsService from '@services/transactions';
import { getTransactionsSummary } from '@services/transactions/matching-transactions';
import express from 'express';
import request from 'supertest';

import getTransactions, { searchTransactions } from './get-transaction';
import { searchTransactionsSummary } from './get-transactions-summary';

jest.mock('@services/transactions', () => ({ getTransactions: jest.fn().mockResolvedValue([]) }));
jest.mock('@services/transactions/matching-transactions', () => ({
  getTransactionsSummary: jest.fn().mockResolvedValue({ count: 0, income: 0, expense: 0, net: 0, transfers: 0 }),
}));
jest.mock('@root/serializers', () => ({ serializeTransactions: (transactions: unknown) => transactions }));
jest.mock('@services/background-jobs/background-jobs.service', () => ({ startBackgroundJob: jest.fn() }));
jest.mock('@services/balances/revalue-balance-history.service', () => ({
  runWithBalanceRevalueBatch: (handler: () => Promise<unknown>) => handler(),
}));

const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  (req as CustomRequest).user = { id: 42 } as CustomRequest['user'];
  next();
});
app.get('/transactions', getTransactions);
app.post('/transactions/search', searchTransactions);
app.post('/transactions/summary/search', searchTransactionsSummary);

describe('search transactions by body', () => {
  it('uses the same selection and pagination as the transaction query endpoint', async () => {
    const accountIds = [generateRandomRecordId()];
    const transactionIds = [generateRandomRecordId()];
    const filters = { accountIds, transactionIds, transactionType: 'expense', limit: 30, offset: 60, isPlanned: false };

    await request(app).get('/transactions').query(filters).expect(200);
    await request(app)
      .post('/transactions/search')
      .send({ ...filters, userId: 99 })
      .expect(200);

    const [get, post] = jest.mocked(transactionsService.getTransactions).mock.calls;
    expect(post).toEqual(get);
    expect(post?.[0]).toMatchObject({ accountIds, transactionIds, userId: 42, from: 60, limit: 30, isPlanned: false });
  });

  it('uses exact transaction IDs for a large summary request and preserves an empty selection', async () => {
    const transactionIds = Array.from({ length: 300 }, generateRandomRecordId);
    await request(app).post('/transactions/summary/search').send({ transactionIds }).expect(200);
    expect(getTransactionsSummary).toHaveBeenLastCalledWith(expect.objectContaining({ transactionIds, userId: 42 }));

    await request(app).post('/transactions/summary/search').send({ transactionIds: [] }).expect(200);
    expect(getTransactionsSummary).toHaveBeenLastCalledWith(
      expect.objectContaining({ transactionIds: [], userId: 42 }),
    );
    await request(app)
      .post('/transactions/summary/search')
      .send({ transactionIds: ['invalid'] })
      .expect(422);
  });
});
