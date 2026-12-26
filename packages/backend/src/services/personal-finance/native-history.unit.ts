import { describe, expect, it, jest } from '@jest/globals';
jest.mock('@models/index', () => ({ connection: { sequelize: { query: jest.fn() } } }));
jest.mock('./index', () => ({ getFinanceDashboard: jest.fn() }));
import { buildHistory } from './calculations';
import { assembleRecordedHistory, selectRecordedPeriods } from './native-history';
import type { FinanceAccount, FinanceSnapshot, HistoryPoint } from './types';
const accounts = [
  { id: 'cash', included: true, categoryId: 'spendable', balanceKind: 'asset', currencyCode: 'USD' },
  { id: 'manual', included: true, categoryId: 'investments', balanceKind: 'asset', currencyCode: 'USD' },
] as FinanceAccount[];
const snapshot = (accountId: string, date: string, balance: number) =>
  ({
    id: accountId + date,
    accountId,
    date,
    balance,
    source: 'google-sheets',
    verified: true,
    currencyCode: 'USD',
    createdAt: '',
  }) as FinanceSnapshot;
const snapshots = [
  snapshot('cash', '2022-06-15', 100),
  snapshot('cash', '2024-08-01', 1000),
  snapshot('cash', '2026-11-01', 10000),
  snapshot('manual', '2026-11-01', 200),
];
const history = [
  { date: '2022-06-15', balances: { cash: 100 }, valuationDates: { cash: '2022-06-15' }, complete: true },
  { date: '2024-08-01', balances: { cash: 1000 }, valuationDates: { cash: '2024-08-01' }, complete: true },
  {
    date: '2026-11-01',
    balances: { cash: 10000, manual: 200 },
    valuationDates: { cash: '2026-11-01', manual: '2026-11-01' },
    complete: true,
  },
].map((p) => ({ ...p, total: null, knownTotal: 0, categories: {}, missingAccountIds: [] })) as HistoryPoint[];
describe('native historical source authority', () => {
  it('keeps monthly cash and savings alongside daily retirement marks, respecting true zeros and original dates', () => {
    const all = [...accounts, { ...accounts[0]!, id: 'save', categoryId: 'savings' }];
    const marks = [
      snapshot('cash', '2026-08-01', 100),
      snapshot('save', '2026-08-01', 800),
      snapshot('manual', '2026-08-01', 900),
      snapshot('manual', '2026-08-23', 910),
      snapshot('cash', '2026-09-01', 0),
      snapshot('manual', '2026-09-02', 940),
      snapshot('manual', '2026-11-04', 980),
    ];
    const result = assembleRecordedHistory({
      accounts: all,
      snapshots: marks,
      history: buildHistory(all, marks, 'daily'),
      mappings: [],
      nativeAccounts: [],
      nativeSnapshots: [],
    });
    expect(result[1]).toMatchObject({
      assets: { cash: 10000, savings: 80000, investments: 91000 },
      complete: true,
      valuationDates: { cash: '2026-08-01', save: '2026-08-01', manual: '2026-08-23' },
      netWorth: null,
    });
    expect(result[3]?.assets.cash).toBe(0);
    expect(result.at(-1)).toMatchObject({ complete: false, netWorth: null, valuationDates: { manual: '2026-11-04' } });
    expect(result.at(-1)?.valuationDates).not.toHaveProperty('cash');
  });
  it('rolls posted purchases and payments back from a real card balance, never into pre-opening dates', () => {
    const card = {
      id: 'c',
      name: 'Card',
      accountCategory: 'credit-card',
      currencyCode: 'USD',
      excludeFromStats: false,
    };
    const marks = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'].map((date) => snapshot('cash', date, 1000));
    const all = accounts.slice(0, 1);
    const result = assembleRecordedHistory({
      accounts: all,
      snapshots: marks,
      history: buildHistory(all, marks, 'daily'),
      mappings: [],
      nativeAccounts: [card, { ...card, id: 'later' }],
      nativeSnapshots: [
        { id: '1', nativeAccountId: 'c', date: '2026-11-05', balanceCents: -9000, createdAt: '1' },
        { id: '2', nativeAccountId: 'later', date: '2026-12-05', balanceCents: -2500, createdAt: '1' },
      ],
      cardDays: [
        { id: 'c', date: '2026-11-02', delta: '-100.00' },
        { id: 'c', date: '2026-11-04', delta: '30.17' },
        { id: 'c', date: '2026-11-05', delta: '-20.17' },
        { id: 'later', date: '2026-12-02', delta: '-25.00' },
      ],
    });
    expect(result.map((p) => p.liabilitiesTotal)).toEqual([null, -10000, -10000, -6983, -9000, -11500]);
    expect(result[1]).toMatchObject({ liabilitiesEstimated: true, netWorth: 90000 });
    expect(result[4]?.liabilitiesEstimated).toBeUndefined();
  });
  it('withholds net worth across an unreconciled card interval', () => {
    const result = assembleRecordedHistory({
      accounts,
      snapshots,
      history,
      mappings: [],
      nativeAccounts: [
        { id: 'c', name: 'Card', accountCategory: 'credit-card', currencyCode: 'USD', excludeFromStats: false },
      ],
      nativeSnapshots: [{ id: '1', nativeAccountId: 'c', date: '2026-11-05', balanceCents: -100, createdAt: '1' }],
      cardDays: [
        { id: 'c', date: '2026-11-01', delta: '-50.00' },
        { id: 'c', date: '2026-11-04', delta: '-900.00' },
      ],
    });
    expect(result[2]).toMatchObject({ liabilitiesAvailable: false, netWorth: null, liabilitiesTotal: null });
  });
  it('uses real varying Sheet observations and keeps unavailable liabilities and net worth null', () => {
    const points = assembleRecordedHistory({
      accounts,
      snapshots,
      history,
      mappings: [],
      nativeAccounts: [],
      nativeSnapshots: [],
    });
    expect(points.map((p) => [p.date, p.assetsTotal, p.liabilitiesTotal, p.netWorth])).toEqual([
      ['2022-06-15', 10000, null, null],
      ['2024-08-01', 100000, null, null],
      ['2026-11-01', 1020000, null, null],
    ]);
    expect(selectRecordedPeriods(points, '2022-01-01', '2026-11-04', 'monthly')).toHaveLength(3);
    expect(selectRecordedPeriods(points, '2023-01-01', '2023-12-31', 'monthly')).toEqual([]);
  });
  it('uses provider effective dates after cutoff, includes manual fallback once, debt, and excludes disabled assets', () => {
    const nativeAccounts = [
      { id: 'native', name: 'Bank', currencyCode: 'USD', accountCategory: 'cash', excludeFromStats: false },
      { id: 'card', name: 'Card', currencyCode: 'USD', accountCategory: 'credit-card', excludeFromStats: false },
      { id: 'excluded', name: 'Excluded', currencyCode: 'USD', accountCategory: 'investment', excludeFromStats: true },
    ];
    const nativeSnapshots = [
      { id: '1', nativeAccountId: 'native', date: '2026-11-05', balanceCents: 1200000, createdAt: '1' },
      { id: '2', nativeAccountId: 'card', date: '2026-11-05', balanceCents: -50000, createdAt: '1' },
      { id: '3', nativeAccountId: 'excluded', date: '2026-11-05', balanceCents: 9000000, createdAt: '1' },
    ];
    const points = assembleRecordedHistory({
      accounts,
      snapshots,
      history,
      mappings: [{ id: 'group', label: 'Cash', sourceAccountIds: ['cash'], nativeAccountIds: ['native'] }],
      nativeAccounts,
      nativeSnapshots,
    });
    expect(points.at(-1)).toMatchObject({
      date: '2026-11-05',
      assetsTotal: 1220000,
      liabilitiesTotal: -50000,
      netWorth: 1170000,
      complete: true,
      valuationDates: { manual: '2026-11-01', native: '2026-11-05', card: '2026-11-05' },
    });
    expect(points.filter((p) => p.date < '2026-11-05').every((p) => p.liabilitiesTotal === null)).toBe(true);
  });
  it('does not turn an empty date heading into a financial observation', () => {
    expect(
      assembleRecordedHistory({
        accounts,
        snapshots: [],
        history: [],
        mappings: [],
        nativeAccounts: [],
        nativeSnapshots: [],
      }),
    ).toEqual([]);
  });
});

describe('historical savings grouping', () => {
  it('retains original dated savings separately from cash and investments', () => {
    const result = assembleRecordedHistory({
      accounts: [
        { id: 'saved', included: true, categoryId: 'savings', balanceKind: 'asset', currencyCode: 'USD' },
        { id: 'invested', included: true, categoryId: 'investments', balanceKind: 'asset', currencyCode: 'USD' },
      ] as FinanceAccount[],
      snapshots: [],
      history: [
        {
          date: '2024-08-01',
          balances: { saved: 200, invested: 300 },
          valuationDates: {},
          complete: true,
          total: 500,
          knownTotal: 500,
          categories: { savings: 200, investments: 300 },
          missingAccountIds: [],
        },
      ],
      mappings: [],
      nativeAccounts: [],
      nativeSnapshots: [],
    });
    expect(result[0]!.assets.savings).toBe(20000);
    expect(result[0]!.assets.investments).toBe(30000);
    expect(result[0]!.assets.cash).toBe(0);
    expect(result[0]!.assetsTotal).toBe(50000);
    expect(result[0]!.liabilitiesTotal).toBeNull();
  });
});

describe('native account category grouping', () => {
  it('uses the editable savings category for recorded bank balances', () => {
    const [p] = assembleRecordedHistory({
      accounts: [],
      snapshots: [],
      history: [],
      mappings: [],
      nativeAccounts: [
        {
          id: 'saved',
          name: 'Emergency fund',
          accountCategory: 'saving',
          currencyCode: 'USD',
          excludeFromStats: false,
        },
      ],
      nativeSnapshots: [{ id: 's', nativeAccountId: 'saved', date: '2026-11-05', balanceCents: 12500, createdAt: '1' }],
    });
    expect(p!.assets.savings).toBe(12500);
    expect(p!.assets.cash).toBe(0);
    expect(p!.netWorth).toBe(12500);
  });
});
