import { ACCOUNT_CATEGORIES, ACCOUNT_STATUSES, ACCOUNT_TYPES, TRANSACTION_TYPES } from '@bt/shared/types';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { getAccounts } from '@services/accounts.service';
import { getCategories } from '@services/categories.service';
import { getTransactions } from '@services/transactions/get-transactions';
import { getCreditScoreHistory } from '@services/user-settings/credit-score-history';
import { getUserSettings } from '@services/user-settings/get-user-settings';
import { captureTools, makeExtra, parseToolResult } from '@tests/helpers/mcp-tools';

import { getCreditCardRewardsTool } from './get-credit-card-rewards';

jest.mock('@services/accounts.service', () => ({ getAccounts: jest.fn() }));
jest.mock('@services/categories.service', () => ({ getCategories: jest.fn() }));
jest.mock('@services/transactions/get-transactions', () => ({ getTransactions: jest.fn() }));
jest.mock('@services/user-settings/get-user-settings', () => ({ getUserSettings: jest.fn() }));
jest.mock('@services/user-settings/credit-score-history', () => ({ getCreditScoreHistory: jest.fn() }));
jest.mock('@root/serializers/accounts.serializer', () => ({ serializeAccounts: (accounts: unknown) => accounts }));
jest.mock('@root/serializers/transactions.serializer', () => ({ serializeTransactions: (rows: unknown) => rows }));

const DISCOVER = '11111111-1111-4111-8111-111111111111';
const ATTUNE = '22222222-2222-4222-8222-222222222222';
const SHARED_CARD = '33333333-3333-4333-8333-333333333333';
const ARCHIVED_CARD = '44444444-4444-4444-8444-444444444444';
const reader = makeExtra({ userId: 7, scopes: ['finance:read'], readOnly: true });

function account(id: string, name: string, userId = 7, status = ACCOUNT_STATUSES.active) {
  return {
    id,
    name,
    userId,
    status,
    accountCategory: ACCOUNT_CATEGORIES.creditCard,
    type: ACCOUNT_TYPES.simplefin,
    currentBalance: -125,
    creditLimit: 1000,
    currencyCode: 'USD',
    excludeFromStats: false,
  };
}

function purchase(id: string, accountId: string, time: string, amount: number, categoryId: string) {
  return {
    id,
    accountId,
    time: new Date(time),
    amount,
    categoryId,
    currencyCode: 'USD',
    transactionType: TRANSACTION_TYPES.expense,
  };
}

afterEach(() => {
  jest.useRealTimers();
  jest.resetAllMocks();
});

describe('get_credit_card_rewards', () => {
  it('returns owner credit and reward data, with historical cap usage and current coverage', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-06-02T16:00:00Z'));
    jest
      .mocked(getAccounts)
      .mockResolvedValue([
        account(DISCOVER, 'Generic synced credit card'),
        account(ATTUNE, 'Attune World Elite Mastercard'),
        account(SHARED_CARD, 'Shared credit card', 9),
        account(ARCHIVED_CARD, 'Archived card', 7, ACCOUNT_STATUSES.archived),
      ] as never);
    jest.mocked(getCategories).mockResolvedValue([
      { id: 'food', name: 'Restaurant, fast-food' },
      { id: 'metro', name: 'Public transit' },
    ] as never);
    jest.mocked(getUserSettings).mockResolvedValue({
      creditCardPreferences: { [DISCOVER]: { product: 'discover' } },
    } as never);
    jest.mocked(getCreditScoreHistory).mockResolvedValue([
      { source: 'lender-ff540c75-f648-4390-aeae-20016c78c8d1', issuer: 'Sample Bank', score: 741, date: '2026-05-02' },
      { source: 'amex', score: 740, date: '2026-04-01' },
      { source: 'amex', score: 750, date: '2026-05-01' },
    ]);
    jest.mocked(getTransactions).mockResolvedValue([
      purchase('used-cap', DISCOVER, '2026-05-31T16:00:00Z', 1495, 'food'),
      purchase('split-cap', DISCOVER, '2026-06-02T01:00:00Z', 10, 'food'),
      {
        ...purchase('rounded', ATTUNE, '2026-06-02T15:00:00Z', 2.5, 'food'),
        mcc: '4112',
        issuerReportedCashReward: 0.11,
        issuerReportedCashRewardRateBps: 400,
      },
    ] as never);

    const [tool] = captureTools({ register: getCreditCardRewardsTool });
    expect(tool!.config.annotations?.readOnlyHint).toBe(true);
    const result = parseToolResult({
      result: await tool!.handler(
        {
          from: '2026-06-01',
          through: '2026-06-02',
          timeZone: 'America/New_York',
          transactionLimit: 5,
          includeCreditScores: true,
        },
        reader,
      ),
    });
    expect(getAccounts).toHaveBeenCalledWith({ userId: 7 });
    expect(getTransactions).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 7,
        accountIds: [DISCOVER, ATTUNE],
        includeRefundedAmount: true,
      }),
    );
    expect(result).toMatchObject({
      creditCards: [
        {
          accountId: DISCOVER,
          creditLimit: 1000,
          availableCredit: 875,
          creditUsed: 125,
          product: { name: 'Discover it Cash Back' },
        },
        {
          accountId: ATTUNE,
          creditLimit: 1000,
          period: { estimatedPurchaseCashBack: 0, issuerReportedCashRewards: 0.11, merchantOfferCredits: 0 },
        },
      ],
      coverage: expect.arrayContaining([
        expect.objectContaining({
          category: 'dining',
          spendInPeriod: 10,
          bestBeforeCaps: expect.objectContaining({ accountId: DISCOVER, rateBeforeCaps: 5 }),
          bestToday: expect.objectContaining({ rateToday: 1 }),
        }),
      ]),
      totals: {
        netSpend: 12.5,
        estimatedPurchaseCashBack: 0.3,
        issuerReportedCashRewards: 0.11,
        issuerStatementPointsValue: 0,
        merchantOfferCredits: 0,
        totalRewards: 0.41,
      },
      lenderScores: [
        {
          source: 'lender-ff540c75-f648-4390-aeae-20016c78c8d1',
          issuer: 'Sample Bank',
          score: 741,
          date: '2026-05-02',
        },
      ],
      latestScores: [{ source: 'amex', score: 750, date: '2026-05-01' }],
      transactionRewards: {
        total: 2,
        purchases: [
          {
            transactionId: 'rounded',
            spendingCategory: 'Restaurant, fast-food',
            rewardCategories: ['transit'],
            displayedRate: 4,
            cashBack: 0.11,
            verified: true,
          },
          { transactionId: 'split-cap', date: '2026-06-01', displayedRate: 3, overCapSpend: 5, verified: false },
        ],
      },
    });
  });

  it('reports the saved AAA product, shared fuel cap and estimated purchase rates for a generic Visa', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-06-02T16:00:00Z'));
    const visa = '55555555-5555-4555-8555-555555555555';
    jest.mocked(getAccounts).mockResolvedValue([account(visa, 'Visa Signature')] as never);
    jest.mocked(getCategories).mockResolvedValue([{ id: 'food', name: 'Groceries' }] as never);
    jest
      .mocked(getUserSettings)
      .mockResolvedValue({ creditCardPreferences: { [visa]: { product: 'aaaTravel' } } } as never);
    jest.mocked(getTransactions).mockResolvedValue([
      { ...purchase('market', visa, '2026-06-01T16:00:00Z', 50, 'food'), mcc: '5411' },
      { ...purchase('store', visa, '2026-06-02T14:00:00Z', 20, 'food'), note: 'WM SUPERCENTER #1234' },
    ] as never);
    const [tool] = captureTools({ register: getCreditCardRewardsTool });
    const result = parseToolResult({
      result: await tool!.handler(
        { from: '2026-06-01', through: '2026-06-02', timeZone: 'America/New_York', transactionLimit: 5 },
        reader,
      ),
    });
    expect(result).toMatchObject({
      creditCards: [
        {
          accountId: visa,
          availableCredit: 875,
          product: {
            name: 'AAA Travel Advantage Visa Signature',
            baseEarnRate: 1,
            rewardCategories: expect.arrayContaining([
              expect.objectContaining({ categories: ['gas', 'charging'], rate: 5, cap: 7000 }),
              expect.objectContaining({ categories: ['aaa'], rate: 3 }),
            ]),
          },
          period: { estimatedPurchaseCashBack: 1.7, issuerReportedCashRewards: 0 },
        },
      ],
      coverage: expect.arrayContaining([
        expect.objectContaining({
          category: 'travel',
          bestBeforeCaps: expect.objectContaining({ accountId: visa, rateBeforeCaps: 3 }),
        }),
      ]),
      transactionRewards: {
        purchases: [
          { transactionId: 'store', displayedRate: 1, verified: false },
          { transactionId: 'market', displayedRate: 3, verified: false },
        ],
      },
    });
  });

  it('rejects invalid dates and offsets before reading finance data', async () => {
    const [tool] = captureTools({ register: getCreditCardRewardsTool });
    await expect(tool!.handler({ from: '2026-02-30', transactionOffset: -1 }, reader)).rejects.toThrow();
    await expect(tool!.handler({ from: '2026-02-20', through: '2026-02-01' }, reader)).rejects.toThrow(/ordered range/);
    expect(getAccounts).not.toHaveBeenCalled();
  });
});
