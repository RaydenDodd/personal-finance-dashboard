import { ACCOUNT_CATEGORIES, TRANSACTION_TYPES, type TransactionModel } from '@bt/shared/types';
import { describe, expect, it } from 'vitest';

import { cardProducts, identifyProduct } from './card-catalog';
import {
  classifyPurchase,
  estimatePurchase,
  isOwnedCreditCard,
  pointValueInDollars,
  summarizeRewards,
} from './rewards';

describe('credit card rewards', () => {
  it('scopes wallets to active-user ownership even when another user shares a credit card', () => {
    const account = { accountCategory: ACCOUNT_CATEGORIES.creditCard, userId: 2 };
    expect(isOwnedCreditCard({ account, userId: 1 })).toBe(false);
    expect(isOwnedCreditCard({ account, userId: 2 })).toBe(true);
    expect(isOwnedCreditCard({ account })).toBe(false);
  });

  it('recognizes card products without guessing from an opaque account name', () => {
    expect(identifyProduct({ name: 'Visa Signature cashRewards Plus' })).toBe('navyCash');
    expect(identifyProduct({ name: 'Credit Card' })).toBeUndefined();
    expect(identifyProduct({ name: 'Discover it' })).toBe('discover');
  });

  it('maps groceries by issuer code and supports explicit online retail', () => {
    expect(classifyPurchase({ mcc: '5411', name: 'Shopping' })).toBe('groceries');
    expect(classifyPurchase({ mcc: '5311', name: 'Online retail' })).toBe('onlineRetail');
    expect(classifyPurchase({ name: 'Transport' })).toBe('other');
  });

  it('uses the activation date and the shared quarterly Discover cap', () => {
    const card = { id: 'd', product: cardProducts.discover, activations: { '2026-10': '2026-10-10' } };
    const input = {
      card,
      amount: 100,
      foreign: false,
      category: 'utilities' as const,
      usage: new Map<string, number>(),
    };
    expect(estimatePurchase({ ...input, date: '2026-10-09' }).earned).toBe(1);
    const qualifying = estimatePurchase({ ...input, date: '2026-10-10' });
    expect(qualifying.earned).toBe(5);
    input.usage.set(qualifying.key!, 1475);
    expect(estimatePurchase({ ...input, category: 'dining', date: '2026-10-15' })).toMatchObject({
      earned: 2,
      bonusSpend: 25,
    });
    expect(estimatePurchase({ ...input, date: '2026-10-15', foreign: true }).earned).toBe(1);
    expect(estimatePurchase({ ...input, date: '2027-01-01' }).earned).toBe(1);
  });

  it('resets Altitude Go dining caps each quarter and reports points separately', () => {
    const card = { id: 'go', product: cardProducts.altitudeGo };
    const input = { card, amount: 100, foreign: false, category: 'dining' as const, usage: new Map<string, number>() };
    const march = estimatePurchase({ ...input, date: '2026-03-30' });
    input.usage.set(march.key!, 1950);
    expect(estimatePurchase({ ...input, date: '2026-03-31' })).toMatchObject({ units: 250, earned: 1.875 });
    expect(estimatePurchase({ ...input, date: '2026-04-01' })).toMatchObject({ units: 400, earned: 3 });
    expect(
      estimatePurchase({
        ...input,
        card: { ...card, pointRedemptionId: 'bank-deposit' },
        date: '2026-04-01',
      }),
    ).toMatchObject({ units: 400, earned: 4 });
  });

  it('values the same point total separately for statement credit and bank deposit', () => {
    const [credit, deposit] = cardProducts.altitudeGo.pointRedemptions;
    expect(pointValueInDollars({ points: 11736, centsPerPoint: credit.centsPerPoint })).toBe(88.02);
    expect(pointValueInDollars({ points: 11736, centsPerPoint: deposit.centsPerPoint })).toBe(117.36);
  });

  it('shows point categories for the report range while earlier purchases consume cap capacity', () => {
    const purchase = ({ amount, date }: { amount: number; date: number }) =>
      ({
        accountId: 'go',
        mcc: '5812',
        amount,
        refAmount: amount,
        currencyCode: 'USD',
        time: new Date(2026, date, 15, 12),
        transactionType: TRANSACTION_TYPES.expense,
      }) as TransactionModel;
    const result = summarizeRewards({
      transactions: [purchase({ amount: 1950, date: 9 }), purchase({ amount: 100, date: 10 })],
      cards: [{ id: 'go', product: cardProducts.altitudeGo }],
      categoryName: () => undefined,
      from: '2026-11-01',
      to: '2026-11-30',
    });
    expect(result.byCard.get('go')).toMatchObject({
      units: 250,
      earned: 1.875,
      pointCategories: new Map([['dining', { spend: 100, units: 250 }]]),
    });
  });

  it('uses earlier spend for caps and excludes pending rows, fees and refunds from visible spend', () => {
    const row = (data: Partial<TransactionModel>) =>
      ({
        accountId: 'blue',
        mcc: '5411',
        amount: 100,
        refAmount: 100,
        currencyCode: 'USD',
        time: new Date(2026, 10, 15, 12),
        transactionType: TRANSACTION_TYPES.expense,
        ...data,
      }) as TransactionModel;
    const transactions = [
      row({ time: new Date(2026, 1, 15, 12), amount: 5950, refAmount: 5950 }),
      row({ refundedAmount: 25 }),
      row({ isPending: true }),
      row({ note: 'Annual fee' }),
      row({ amount: 9, refAmount: 9, transactionType: TRANSACTION_TYPES.income, note: 'CASHBACK BONUS REDEMPTION' }),
      row({ amount: 5, refAmount: 5, transactionType: TRANSACTION_TYPES.income, note: 'YOUR CASH REWARD/REFUND IS' }),
      row({
        amount: 2,
        refAmount: 2,
        transactionType: TRANSACTION_TYPES.income,
        note: 'MY DEALS CASH BACK FOR EXAMPLE',
      }),
      row({ transactionType: TRANSACTION_TYPES.income, note: 'Payment received' }),
    ];
    const result = summarizeRewards({
      transactions,
      cards: [{ id: 'blue', product: cardProducts.blueCash }],
      categoryName: () => undefined,
      from: '2026-11-01',
      to: '2026-11-30',
    });
    expect(result).toMatchObject({ spend: 75, earned: 1.75, posted: 16, purchases: 1, captured: 1 });
  });
});
