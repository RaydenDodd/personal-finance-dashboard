import { ACCOUNT_TYPES, TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type Transactions from '@models/transactions.model';
import { Op, Sequelize, type WhereOptions } from 'sequelize';

// The module under test only needs the boundary and the models as call targets; stubbing them
// keeps this run free of the database connection their real import graph opens.
jest.mock('@services/account-visibility', () => ({
  getAccountVisibility: jest.fn(async () => ({ hiddenAccountIds: [] })),
}));
jest.mock('@models/accounts.model', () => ({ __esModule: true, default: { name: 'Accounts' } }));
jest.mock('@models/transactions.model', () => ({ __esModule: true, default: { name: 'Transactions' } }));
jest.mock('@models/transactions-query', () => ({ __esModule: true, findTransactions: jest.fn() }));
jest.mock('./category-allocation', () => ({ __esModule: true, resolveRefundPairs: jest.fn() }));
jest.mock('@services/loans/principal-spending', () => {
  const actual = jest.requireActual('@services/loans/principal-spending') as Record<string, unknown>;
  return { ...actual, applyLoanPrincipalSpending: jest.fn() };
});

/* eslint-disable import/first */
import { findTransactions } from '@models/transactions-query';
import { getAccountVisibility } from '@services/account-visibility';

import { resolveRefundPairs } from './category-allocation';
import { matchReinvestments } from './investment-reinvestments';
import { excludeFromStatsWhere, statsTransactions } from './stats-transactions';
/* eslint-enable import/first */

const findTransactionsMock = jest.mocked(findTransactions);
const resolveRefundPairsMock = jest.mocked(resolveRefundPairs);

type TimeBounds = { [Op.gte]?: Date; [Op.lte]?: Date };

const lastWhere = () =>
  findTransactionsMock.mock.calls.at(-1)![0]!.where as unknown as { [Op.and]: unknown[] } | undefined;

const readWindow = async ({ from, to }: { from?: string | Date; to?: string | Date }): Promise<TimeBounds> => {
  await statsTransactions({
    access: { creator: 7 },
    planned: 'exclude',
    refunds: 'ignore',
    loanPrincipal: 'gross',
    window: { from, to },
  });

  return (lastWhere()![Op.and][0] as { time: TimeBounds }).time;
};

beforeEach(() => {
  jest.clearAllMocks();
  findTransactionsMock.mockResolvedValue([]);
});

describe('household spending scope', () => {
  it('hides mirror accounts from both the household query and its matching candidates', async () => {
    jest
      .mocked(getAccountVisibility)
      .mockResolvedValueOnce({ hiddenAccountIds: ['hidden'], hiddenFinanceAccountIds: [], hiddenPortfolioIds: [] });
    await statsTransactions({
      access: { accessibleTo: 7 },
      planned: 'exclude',
      refunds: 'ignore',
      loanPrincipal: 'gross',
      window: {},
      householdSpending: true,
    });
    expect(getAccountVisibility).toHaveBeenCalledWith(7);
    expect(findTransactionsMock.mock.calls[0]![0]).toMatchObject({ where: { accountId: { [Op.notIn]: ['hidden'] } } });
    expect(lastWhere()![Op.and]).toContainEqual({ accountId: { [Op.notIn]: ['hidden'] } });
  });
  const receipt = {
    id: 'credit',
    accountId: 'broker',
    accountType: ACCOUNT_TYPES.simplefin,
    time: new Date('2026-12-16T12:00:00Z'),
    amount: Money.fromDecimal(35),
    currencyCode: 'USD',
    transactionType: TRANSACTION_TYPES.income,
    transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
    transferId: '',
    refundLinked: false,
    paymentParentId: null,
    excludeFromStats: false,
    externalData: { payee: 'Vanguard', settlementStatus: 'BOOK', syncNote: 'VANGUARD WINDSOR II INVESTOR CL' },
  };
  const purchase = { ...receipt, id: 'debit', transactionType: TRANSACTION_TYPES.expense };

  it('excludes only reinvested receipts from household cash flow, even with a category filter', async () => {
    const rows = [purchase, receipt, { ...receipt, id: 'cash-dividend', amount: Money.fromDecimal(4) }];
    findTransactionsMock.mockResolvedValueOnce(rows as unknown as Transactions[]);
    await statsTransactions({
      access: { accessibleTo: 7 },
      planned: 'exclude',
      refunds: 'ignore',
      loanPrincipal: 'gross',
      householdSpending: true,
      window: { from: '2026-12-01', to: '2026-12-31' },
      where: { categoryId: 'income' },
    });
    expect(findTransactionsMock.mock.calls[0]![0]).toMatchObject({
      access: { accessibleTo: 7 },
      planned: 'exclude',
      transfers: 'exclude',
      include: [{ where: { accountCategory: 'investment', excludeFromStats: false } }],
      where: { accountType: 'simplefin' },
    });
    const candidateWhere = findTransactionsMock.mock.calls[0]![0].where as { [Op.and]: unknown[] };
    expect(candidateWhere[Op.and][0]).toMatchObject({ time: { [Op.gte]: new Date('2026-12-01') } });
    expect(lastWhere()![Op.and]).toContainEqual({ id: { [Op.notIn]: ['credit'] } });
    expect(lastWhere()![Op.and]).toContainEqual({ categoryId: 'income' });
  });

  it('keeps unrelated, ambiguous and unsettled entries separate', () => {
    for (const patch of [
      { accountId: 'other' },
      { currencyCode: 'CAD' },
      { amount: Money.fromDecimal(34.99) },
      { time: new Date('2026-12-17T12:00:00Z') },
      { transferId: 'transfer' },
      { refundLinked: true },
      { paymentParentId: 'parent' },
      { excludeFromStats: true },
      { externalData: { ...receipt.externalData, settlementStatus: 'PDNG' } },
      { externalData: { ...receipt.externalData, settlementStatus: 'REVERSED' } },
      { externalData: { ...receipt.externalData, memo: 'Reversal of purchase' } },
      { externalData: { ...receipt.externalData, syncNote: 'VANGUARD WINDSOR II ADMIRAL CL' } },
    ]) {
      expect(matchReinvestments([receipt, { ...purchase, ...patch }]).size).toBe(0);
    }
    expect(matchReinvestments([receipt, purchase, { ...purchase, id: 'extra' }]).size).toBe(0);
    const unrelated = { ...receipt.externalData, syncNote: 'ACME' };
    expect(
      matchReinvestments([
        { ...receipt, externalData: unrelated },
        { ...purchase, externalData: unrelated },
      ]).size,
    ).toBe(0);
  });

  it('matches each fund class and amount independently and regardless of row order', () => {
    const rows = Array.from({ length: 6 }, (_, index) => {
      const isAdmiral = index >= 3;
      const fund = isAdmiral ? 'VANGUARD WINDSOR II ADMIRAL CL' : 'VANGUARD WINDSOR II INVESTOR CL';
      const common = {
        accountId: isAdmiral ? 'second' : 'first',
        amount: Money.fromDecimal(1 + (index % 3)),
        externalData: { ...receipt.externalData, syncNote: fund },
      };
      return [
        { ...receipt, ...common, id: 'in-' + index },
        { ...purchase, ...common, id: 'out-' + index },
      ];
    });
    const pairs = matchReinvestments(rows.flat().toReversed());
    expect(pairs.size).toBe(6);
    for (let i = 0; i < 6; i++) expect(pairs.get('in-' + i)).toBe('out-' + i);
  });

  it('generates a PostgreSQL NOT IN list, not the invalid NOT IN ARRAY syntax', async () => {
    await statsTransactions({
      access: { creator: 7 },
      planned: 'exclude',
      refunds: 'ignore',
      loanPrincipal: 'gross',
      window: {},
      householdSpending: true,
    });
    const include = findTransactionsMock.mock.calls.at(-1)![0]!.include as { where: WhereOptions }[];
    // Query generation is local; no database connection is opened.
    const sequelize = new Sequelize('postgres://test:test@localhost/test', { logging: false });
    try {
      const generator = (
        sequelize.getQueryInterface() as unknown as {
          queryGenerator: { whereItemsQuery: (where: WhereOptions) => string };
        }
      ).queryGenerator;
      const sql = generator.whereItemsQuery(include[0]!.where);
      expect(sql).toMatch(/NOT IN\s*\(\s*'m1',\s*'m1 finance'/i);
      expect(sql).not.toMatch(/NOT IN\s+ARRAY/i);
    } finally {
      await sequelize.close();
    }
  });

  it('filters asset expenses only when explicitly requested', async () => {
    await statsTransactions({
      access: { creator: 7 },
      planned: 'exclude',
      refunds: 'ignore',
      loanPrincipal: 'gross',
      window: {},
      householdSpending: true,
    });
    const include = findTransactionsMock.mock.calls.at(-1)![0]!.include as { where: Record<symbol, unknown[]> }[];
    expect(include[0]!.where[Op.or]).toHaveLength(3);
    expect(include[0]!.where[Op.and]).toHaveLength(1);
    expect(include[0]!.where[Op.or]![0]).toEqual({
      accountCategory: { [Op.notIn]: ['investment', 'crypto', 'saving'] },
    });
    await statsTransactions({
      access: { creator: 7 },
      planned: 'exclude',
      refunds: 'ignore',
      loanPrincipal: 'gross',
      window: {},
    });
    const ordinary = findTransactionsMock.mock.calls.at(-1)![0]!.include as { where: Record<symbol, unknown[]> }[];
    expect(ordinary[0]!.where[Op.or]).toBeUndefined();
  });
});

describe('statsTransactions window bounds', () => {
  it('covers the whole of the closing day when both ends are day strings', async () => {
    const bounds = await readWindow({ from: '2026-01-01', to: '2026-01-31' });

    expect(bounds[Op.gte]).toEqual(new Date('2026-01-01T00:00:00.000Z'));
    expect(bounds[Op.lte]).toEqual(new Date('2026-01-31T23:59:59.999Z'));
  });

  it('stops at midnight for a day string that closes nothing', async () => {
    // An open-start window keeps the bare midnight bound, so the closing day contributes only a
    // transaction stamped exactly midnight — the semantics every stats report was built against.
    const bounds = await readWindow({ to: '2026-01-31' });

    expect(bounds[Op.lte]).toEqual(new Date('2026-01-31T00:00:00.000Z'));
    expect(bounds[Op.gte]).toBeUndefined();
  });

  it('leaves an exact Date bound alone whether or not it closes a range', async () => {
    const to = new Date('2026-01-31T09:30:00.000Z');

    expect((await readWindow({ from: new Date('2026-01-01T08:00:00.000Z'), to }))[Op.lte]).toEqual(to);
    expect((await readWindow({ to }))[Op.lte]).toEqual(to);
  });

  it('opens the end when only a start is given', async () => {
    const bounds = await readWindow({ from: '2026-01-01' });

    expect(bounds[Op.gte]).toEqual(new Date('2026-01-01T00:00:00.000Z'));
    expect(bounds[Op.lte]).toBeUndefined();
  });

  it('states the money-movement clause and the reporting opt-out for an unbounded window', async () => {
    await statsTransactions({
      access: { creator: 7 },
      planned: 'exclude',
      refunds: 'ignore',
      loanPrincipal: 'gross',
      window: {},
    });

    const fragments = lastWhere()![Op.and];
    expect(fragments).toHaveLength(2);
    expect(Object.getOwnPropertySymbols(fragments[0]!)).toContain(Op.or);
    expect(fragments).toContain(excludeFromStatsWhere);
  });
});

describe('statsTransactions refund pairs', () => {
  it('leaves the pairs empty when refunds are not netted', async () => {
    findTransactionsMock.mockResolvedValue([{ id: 'tx-1' }] as never);

    const result = await statsTransactions({
      access: { creator: 7 },
      planned: 'exclude',
      refunds: 'ignore',
      loanPrincipal: 'gross',
      window: {},
    });

    expect(result.refundPairs).toEqual([]);
    expect(resolveRefundPairsMock).not.toHaveBeenCalled();
  });

  it('forwards includeRefundTags to resolveRefundPairs and defaults to true when omitted', async () => {
    findTransactionsMock.mockResolvedValue([{ id: 'tx-1' }] as never);
    resolveRefundPairsMock.mockResolvedValue([]);

    await statsTransactions({
      access: { creator: 7 },
      planned: 'exclude',
      refunds: 'net',
      includeRefundTags: false,
      decimals: 2,
      loanPrincipal: 'gross',
      window: {},
    });

    expect(resolveRefundPairsMock).toHaveBeenLastCalledWith({
      transactions: [{ id: 'tx-1' }],
      decimals: 2,
      includeTags: false,
    });

    await statsTransactions({
      access: { creator: 7 },
      planned: 'exclude',
      refunds: 'net',
      decimals: 2,
      loanPrincipal: 'gross',
      window: {},
    });

    expect(resolveRefundPairsMock).toHaveBeenLastCalledWith({
      transactions: [{ id: 'tx-1' }],
      decimals: 2,
      includeTags: true,
    });
  });

  it('appends missing loan principal attributes only when loanPrincipal is per-payment', async () => {
    findTransactionsMock.mockResolvedValue([] as never);

    await statsTransactions({
      access: { creator: 7 },
      planned: 'exclude',
      refunds: 'ignore',
      loanPrincipal: 'per-payment',
      decimals: 2,
      window: {},
      attributes: ['id', 'refAmount', 'transactionType'],
    });

    expect(findTransactionsMock.mock.calls.at(-1)![0]!.attributes).toEqual([
      'id',
      'refAmount',
      'transactionType',
      'transferNature',
      'countPrincipalAsSpending',
    ]);

    await statsTransactions({
      access: { creator: 7 },
      planned: 'exclude',
      refunds: 'ignore',
      loanPrincipal: 'gross',
      window: {},
      attributes: ['id', 'refAmount'],
    });

    expect(findTransactionsMock.mock.calls.at(-1)![0]!.attributes).toEqual(['id', 'refAmount']);
  });
});
