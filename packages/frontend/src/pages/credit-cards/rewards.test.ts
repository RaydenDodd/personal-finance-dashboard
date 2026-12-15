import { cardProducts, identifyProduct } from '@bt/shared/credit-cards/card-catalog';
import { discoverMerchantCategory, discoverQuarterRules } from '@bt/shared/credit-cards/discover-calendar';
import {
  classifyPurchase,
  displayedRewardRate,
  estimatePurchase,
  getRewardCapProgress,
  getRewardCategorySpending,
  isOwnedCreditCard,
  pointValueInDollars,
  summarizeRewards,
} from '@bt/shared/credit-cards/rewards';
import { resolveRewardCard } from '@bt/shared/credit-cards/wallet';
import { ACCOUNT_CATEGORIES, TRANSACTION_TYPES, type RecordId, type TransactionModel } from '@bt/shared/types';
import { describe, expect, it } from 'vitest';

import { matchingRewardRows, sortRewardTransactions } from './transaction-reward-display';

describe('credit card rewards', () => {
  it('recognizes AAA Travel Advantage and honors the saved product for a generic Visa', () => {
    expect(identifyProduct({ name: 'AAA Travel Advantage Visa Signature®' })).toBe('aaaTravel');
    expect(identifyProduct({ name: 'AAA Daily Advantage Visa Signature®' })).toBeUndefined();
    const account = {
      id: 'generic',
      name: 'Visa Signature® credit card',
      currencyCode: 'USD',
      excludeFromStats: false,
    };
    expect(resolveRewardCard({ account }).product).toBeUndefined();
    const settings = { creditCardPreferences: { generic: { product: 'aaaTravel' } } };
    expect(resolveRewardCard({ account, settings })).toMatchObject({
      productId: 'aaaTravel',
      product: { baseRate: 1, foreignFee: 0 },
      rewardsModeled: true,
    });
  });

  it('shares the AAA fuel and EV cap across purchases and resets it each January', () => {
    const card = { id: 'aaa', product: cardProducts.aaaTravel };
    const usage = new Map<string, number>();
    const purchase = { card, usage, date: '2026-12-31', foreign: false };
    const fuel = estimatePurchase({ ...purchase, category: 'gas', amount: 6990 });
    expect(fuel.earned).toBeCloseTo(349.5);
    if (!fuel.key) throw new Error('Expected a shared annual cap');
    usage.set(fuel.key, fuel.bonusSpend);
    const charging = estimatePurchase({ ...purchase, category: 'charging', amount: 20 });
    expect(charging).toMatchObject({ key: fuel.key, earned: 0.6, bonusSpend: 10 });
    expect(estimatePurchase({ ...purchase, category: 'gas', amount: 20, date: '2027-01-01' }).earned).toBe(1);
  });

  it.each([
    ['UBER   *TRIP     HELP.UBER.COM', 'Taxi', 'rideshare'],
    ['UBER *EATS', 'Restaurant, fast-food', 'dining'],
    ['UNITED      0161234567890UNITED.COM', 'Holiday, trips, hotels', 'airlines'],
    ['City Hotel', 'Holiday, trips, hotels', 'travel'],
    ['Local club', 'Bars, alcohol', 'dining'],
    ['Coffee kiosk', 'Cafe', 'dining'],
    ['WM SUPERCENTER #1234', 'Groceries', 'walmart'],
    ['WALGREENS #1234', 'Drug-store, chemist', 'pharmacy'],
  ] as const)('estimates AAA purchases without bank codes using %s and %s', (note, category, expected) => {
    const transaction = {
      id: 'test',
      accountId: 'aaa',
      note,
      categoryId: 'test',
      amount: 100,
      refAmount: 100,
      currencyCode: 'USD',
      transactionType: TRANSACTION_TYPES.expense,
      time: new Date(2026, 11, 2),
    } as TransactionModel;
    const report = summarizeRewards({
      cards: [{ id: 'aaa', product: cardProducts.aaaTravel }],
      transactions: [transaction],
      categoryName: () => category,
      from: '2026-12-01',
      to: '2026-12-31',
      includeTransactionRewards: true,
    });
    const rate = expected === 'walmart' || expected === 'pharmacy' ? 1 : 3;
    expect(report.byCard.get('aaa')?.categories.get(expected)?.earned).toBe(rate);
    expect(report.byTransaction.get(transaction.id)).toMatchObject({ rate, verified: false });
  });

  it('uses merchant codes and exclusions for AAA while keeping issuer cash and spending categories intact', () => {
    const purchase = (id: string, extra: Partial<TransactionModel> = {}) =>
      ({
        id,
        accountId: 'aaa',
        merchantName: id,
        categoryId: 'Groceries',
        amount: 100,
        refAmount: 100,
        currencyCode: 'USD',
        transactionType: TRANSACTION_TYPES.expense,
        time: new Date(2026, 11, 2),
        ...extra,
      }) as TransactionModel;
    const rows = [
      purchase('Walmart', { mcc: '5411' }),
      purchase('Walgreens'),
      purchase('Wallet', { note: 'PAYPAL *CAFE', mcc: '5812' }),
      purchase('Pharmacy', { mcc: '5912' }),
      purchase('Market', { mcc: '5411' }),
      purchase('Cafe', { mcc: '5812' }),
      purchase('Airline', { mcc: '3058' }),
      purchase('Hotel', { mcc: '3501' }),
      purchase('Rental', { mcc: '7512' }),
      purchase('AAA Membership'),
      purchase('Fuel', { mcc: '5542' }),
      purchase('Verified', { mcc: '5411', issuerReportedCashReward: 1.5 }),
    ];
    const report = summarizeRewards({
      cards: [{ id: 'aaa', product: cardProducts.aaaTravel }],
      transactions: rows,
      categoryName: (name) => name,
      from: '2026-12-01',
      to: '2026-12-31',
      includeTransactionRewards: true,
      includeSpendBreakdown: true,
    });
    expect(rows.map(({ id }) => report.byTransaction.get(id)?.cashBack)).toEqual([
      1, 1, 1, 1, 3, 3, 3, 3, 3, 3, 5, 1.5,
    ]);
    expect(report.spendingCategories.get('Groceries')?.spend).toBe(1200);
    expect(report.byCard.get('aaa')?.baseSpending.spend).toBe(400);
  });

  it('uses merchant evidence for rewards independently of the household spending category', () => {
    const purchase = (id: string, accountId: string, merchantName: string, extra: Partial<TransactionModel> = {}) =>
      ({
        id,
        accountId,
        merchantName,
        categoryId: 'Restaurant, fast-food',
        amount: 25.15,
        refAmount: 25.15,
        currencyCode: 'USD',
        time: new Date(2026, 7, 26, 12),
        transactionType: TRANSACTION_TYPES.expense,
        ...extra,
      }) as TransactionModel;
    const gas = purchase('gas', 'discover', 'ExxonMobil');
    const streaming = purchase('streaming', 'go', 'Spotify');
    const transit = purchase('transit', 'attune', 'Uber Trip');
    const fromCode = purchase('code', 'discover', 'ExxonMobil', { mcc: '5814' });
    const fromSource = purchase('source', 'discover', 'ExxonMobil', { issuerReportedDiscoverCategory: 'dining' });
    const verified = purchase('verified', 'amex', 'ExxonMobil', { issuerReportedCashReward: 0.25 });
    const issuerGas = purchase('issuer', 'go', 'Local station', {
      mcc: '5999',
      issuerReportedCashRewardCategory: 'gas',
    });
    const unrelated = purchase('unrelated', 'discover', 'Shell Restaurant');
    const toll = purchase('toll', 'discover', 'EZPASSVA AUTO REPLENISH', { categoryId: 'Fuel' as RecordId });
    const report = summarizeRewards({
      cards: [
        { id: 'discover', product: cardProducts.discover },
        { id: 'go', product: cardProducts.altitudeGo, pointRedemptionId: 'bank-deposit' },
        { id: 'attune', product: cardProducts.attune },
        { id: 'amex', product: cardProducts.blueCash },
      ],
      transactions: [gas, streaming, transit, fromCode, fromSource, verified, issuerGas, unrelated, toll],
      categoryName: (name) => name,
      from: '2026-08-01',
      to: '2026-08-31',
      includeTransactionRewards: true,
      includeSpendBreakdown: true,
    });
    expect(report.byTransaction.get(gas.id)?.cashBack).toBeCloseTo(1.2575);
    expect(report.byCard.get('go')?.categories.get('streaming')?.transactionIds.has(streaming.id)).toBe(true);
    expect(report.byCard.get('attune')?.categories.get('rideshare')?.transactionIds.has(transit.id)).toBe(true);
    expect(report.byTransaction.get(issuerGas.id)?.rate).toBeCloseTo(2);
    for (const row of [fromCode, fromSource, unrelated, toll])
      expect(report.byTransaction.get(row.id)?.rate).toBeCloseTo(1);
    expect(report.byTransaction.get(verified.id)).toMatchObject({ cashBack: 0.25, verified: true });
    expect(report.spendingCategories.get('Dining')?.transactionIds.size).toBe(8);
    expect(classifyPurchase({ name: 'Fuel', mcc: '5921' })).toBe('other');
  });

  it('requires corroboration for an Amex groceries label on a dining or bar purchase', () => {
    const purchase = (id: string, merchantName: string, categoryId: string, extra: Partial<TransactionModel> = {}) =>
      ({
        id,
        accountId: 'amex',
        merchantName,
        categoryId,
        amount: 100,
        refAmount: 100,
        currencyCode: 'USD',
        transactionType: TRANSACTION_TYPES.expense,
        time: new Date(2026, 9, 2),
        issuerReportedCashRewardCategory: 'groceries',
        ...extra,
      }) as TransactionModel;
    const cafe = purchase('cafe', 'Spice Cafe', 'Restaurant, fast-food');
    const pub = purchase('pub', 'Corner Pub', 'Bars, alcohol');
    const market = purchase('market', 'Supermarket', 'Dining', { mcc: '5411' });
    const foodAtStation = purchase('snack', 'Corner Station', 'Restaurant, fast-food');
    const knownBonus = purchase('past', 'Corner Station', 'Groceries', {
      time: new Date(2026, 8, 1),
      issuerReportedCashReward: 3,
      issuerReportedCashRewardRateBps: 300,
    });
    const verified = purchase('verified', 'Corner Pub', 'Bars, alcohol', {
      time: new Date(2026, 9, 3),
      issuerReportedCashReward: 3,
      issuerReportedCashRewardRateBps: 300,
    });
    const report = summarizeRewards({
      cards: [{ id: 'amex', product: cardProducts.blueCash, rewardMerchants: new Map([['corner pub', 'groceries']]) }],
      transactions: [verified, foodAtStation, cafe, pub, market, knownBonus],
      categoryName: (name) => name,
      from: '2026-10-01',
      to: '2026-10-04',
      includeTransactionRewards: true,
    });
    for (const row of [cafe, pub]) expect(report.byTransaction.get(row.id)?.cashBack).toBe(1);
    for (const row of [market, foodAtStation]) expect(report.byTransaction.get(row.id)?.cashBack).toBe(3);
    expect(report.byTransaction.get(verified.id)).toMatchObject({ cashBack: 3, verified: true });
  });

  it('rounds calculated display rates consistently and retains fractional card rates', () => {
    expect(displayedRewardRate({ rate: 2.666666, potentialRate: 4 })).toBe(2.7);
    expect(displayedRewardRate({ rate: 1.025, potentialRate: 1 })).toBe(1);
    expect(displayedRewardRate({ rate: 0.75, potentialRate: 0.75 })).toBe(0.75);
    expect(displayedRewardRate({ rate: 3.009, issuerRate: 3, potentialRate: 3 })).toBe(3);
  });

  it('requires online evidence for the Amex Walmart bonus and excludes store and fuel purchases', () => {
    const purchase = (id: string, note: string, extra: Partial<TransactionModel> = {}) =>
      ({
        id,
        accountId: 'amex',
        categoryId: 'groceries',
        currencyCode: 'USD',
        time: new Date(2026, 11, 4, 12),
        amount: 83.19,
        refAmount: 83.19,
        transactionType: TRANSACTION_TYPES.expense,
        merchantName: 'Walmart',
        note,
        ...extra,
      }) as TransactionModel;
    const paypalDescriptor = 'PAYPAL *WALMART COM';
    const store = purchase('store', 'WALMART SUPERCENTER', { mcc: '5411' });
    const fuel = purchase('fuel', 'WALMART GAS PUMP', { mcc: '5542' });
    const supermarket = purchase('market', 'WALMART NEIGHBORHOOD MARKET', { mcc: '5411' });
    const paypal = purchase('paypal', paypalDescriptor);
    const directOnline = purchase('direct', 'WALMART.COM');
    const verifiedChannel = purchase('channel', paypalDescriptor, { issuerReportedOnlineRetail: true });
    const verifiedEarnings = purchase('verified', paypalDescriptor, {
      issuerReportedCashReward: 2.5,
      issuerReportedCashRewardRateBps: 300,
    });
    const report = summarizeRewards({
      cards: [
        {
          id: 'amex',
          product: cardProducts.blueCash,
          rewardMerchants: new Map([['paypal *walmart com', 'groceries']]),
        },
      ],
      transactions: [store, fuel, supermarket, paypal, directOnline, verifiedChannel, verifiedEarnings],
      categoryName: () => 'Groceries',
      from: '2026-01-01',
      to: '2026-12-06',
      includeTransactionRewards: true,
    });
    for (const tx of [store, fuel, paypal]) expect(report.byTransaction.get(tx.id)?.rate).toBeCloseTo(1);
    for (const tx of [supermarket, directOnline, verifiedChannel])
      expect(report.byTransaction.get(tx.id)?.rate).toBeCloseTo(3);
    expect(report.byTransaction.get(verifiedEarnings.id)).toMatchObject({
      cashBack: 2.5,
      issuerRate: 3,
      verified: true,
    });
    expect(report.byCard.get('amex')?.categories.get('groceries')?.transactionIds).toEqual(new Set([supermarket.id]));
    expect(report.byCard.get('amex')?.categories.get('gas')).toBeUndefined();
  });

  it('shows the issuer rate for cent rounding while preserving exact rewards and partial-rate purchases', () => {
    const purchase = (id: string, amount: number, cashBack: number, issuerRate?: number) =>
      ({
        id,
        accountId: 'discover',
        categoryId: 'transit',
        time: new Date(2026, 8, 15, 12),
        currencyCode: 'USD',
        amount,
        refAmount: amount,
        transactionType: TRANSACTION_TYPES.expense,
        issuerReportedCashReward: cashBack,
        issuerReportedCashRewardRateBps: issuerRate,
      }) as TransactionModel;
    const rounded = purchase('rounded', 2.5, 0.13, 500);
    const partial = purchase('partial', 25, 0.5, 500);
    const unspecified = purchase('unspecified', 2.5, 0.13);
    const rows = [rounded, partial, unspecified];
    const report = summarizeRewards({
      cards: [{ id: 'discover', product: cardProducts.discover }],
      transactions: rows,
      categoryName: () => 'Public transit',
      from: '2026-01-01',
      to: '2026-12-06',
      includeTransactionRewards: true,
      includeSpendBreakdown: true,
    });

    expect(report.byTransaction.get(rounded.id)).toMatchObject({ rate: 5.2, issuerRate: 5, cashBack: 0.13 });
    expect(report.byTransaction.get(partial.id)).toMatchObject({ rate: 2, issuerRate: undefined, cashBack: 0.5 });
    expect(report.byTransaction.get(unspecified.id)).toMatchObject({ rate: 5.2, issuerRate: undefined });
    expect(report.rewardRates.get(5)?.transactionIds).toEqual(new Set([rounded.id]));
    expect(report.rewardRates.get('variable')?.transactionIds).toEqual(new Set([partial.id, unspecified.id]));
    expect(matchingRewardRows({ rows, rewards: report.byTransaction, filters: { rateMin: 5, rateMax: 5 } })).toEqual([
      rounded,
    ]);
    expect(sortRewardTransactions({ rows, rewards: report.byTransaction, sort: 'rate' })).toEqual([
      unspecified,
      rounded,
      partial,
    ]);
  });

  it('groups independently rounded Attune components under the recorded rate and retains refund evidence', () => {
    const purchase = (id: string, amount: number, reward: number, refundedAmount = 0) =>
      ({
        id,
        accountId: 'attune',
        currencyCode: 'USD',
        time: new Date(2026, 10, 24, 12),
        transactionType: TRANSACTION_TYPES.expense,
        amount,
        refAmount: amount,
        refundedAmount,
        issuerReportedCashReward: reward,
        issuerReportedCashRewardRateBps: 400,
      }) as TransactionModel;
    const roundedUp = purchase('metro', 2.5, 0.11);
    const roundedDown = purchase('amtrak', 14.45, 0.57);
    const mismatch = purchase('mismatch', 14.45, 0.61);
    const refunded = purchase('refunded', 10, 0.4, 10);
    const report = summarizeRewards({
      cards: [{ id: 'attune', product: cardProducts.attune }],
      transactions: [roundedUp, roundedDown, mismatch, refunded],
      categoryName: () => 'Public transit',
      from: '2026-01-01',
      to: '2026-12-06',
      includeTransactionRewards: true,
      includeSpendBreakdown: true,
    });

    expect(report.byTransaction.get(roundedUp.id)).toMatchObject({ rate: 4.4, issuerRate: 4, cashBack: 0.11 });
    expect(report.rewardRates.get(4)?.transactionIds).toEqual(new Set([roundedUp.id, roundedDown.id]));
    expect(report.rewardRates.get('variable')?.transactionIds).toEqual(new Set([mismatch.id]));
    expect(report.rewardRates.get('refunded')).toMatchObject({
      spend: 0,
      earned: 0.4,
      transactionIds: new Set([refunded.id]),
    });
  });

  it('applies the card and quarter rules to grocery-category superstores and wholesale clubs', () => {
    const cases = [
      ['blueCash', '2026-01-05', 'TARGET T-123', '5411', 1],
      ['blueCash', '2026-01-05', 'COSTCO WHSE #123', '5411', 1],
      ['blueCash', '2026-01-05', 'TARGET.COM', undefined, 3],
      ['blueCash', '2026-01-05', 'PAYPAL *TARGET COM', undefined, 1],
      ['altitudeGo', '2026-01-05', 'WALMART SUPERCENTER', '5411', 1],
      ['altitudeGo', '2026-01-05', 'SAM’S CLUB FUEL', '5542', 1],
      ['altitudeGo', '2026-01-05', 'LOCAL SUPERMARKET', '5411', 2],
      ['discover', '2026-01-05', 'WALMART SUPERCENTER', '5411', 1],
      ['discover', '2026-01-05', 'TARGET T-123', '5411', 1],
      ['discover', '2026-01-05', 'COSTCO WHSE #123', '5300', 5],
      ['discover', '2026-01-05', 'SAM’S CLUB GAS', '5542', 1],
      ['discover', '2026-01-05', 'LOCAL SUPERMARKET', '5411', 5],
      ['discover', '2024-07-05', 'WALMART SUPERCENTER', '5411', 5],
      ['discover', '2024-10-05', 'TARGET T-123', '5411', 5],
      ['discover', '2026-07-05', 'COSTCO GAS #123', '5542', 1],
    ] as const;
    const cards = (['blueCash', 'altitudeGo', 'discover'] as const).map((id) => ({
      id,
      product: cardProducts[id],
      pointRedemptionId: 'bank-deposit',
    }));
    const transactions = cases.map(
      ([accountId, date, note, mcc], index) =>
        ({
          id: `purchase-${index}`,
          accountId,
          time: new Date(`${date}T12:00:00`),
          note,
          mcc,
          currencyCode: 'USD',
          transactionType: TRANSACTION_TYPES.expense,
          amount: 20,
          refAmount: 20,
        }) as TransactionModel,
    );
    const report = summarizeRewards({
      cards,
      transactions,
      categoryName: () => 'Groceries',
      from: '2024-01-01',
      to: '2026-12-06',
      includeTransactionRewards: true,
      includeSpendBreakdown: true,
    });

    cases.forEach(([, , , , expectedRate], index) => {
      expect(report.byTransaction.get(transactions[index]!.id)?.rate).toBeCloseTo(expectedRate);
    });
    expect(report.spendingCategories.get('Groceries')?.transactionIds.size).toBe(cases.length);
  });

  it('scopes wallets to active-user ownership even when another user shares a credit card', () => {
    const account = { accountCategory: ACCOUNT_CATEGORIES.creditCard, userId: 2 };
    expect(isOwnedCreditCard({ account, userId: 1 })).toBe(false);
    expect(isOwnedCreditCard({ account, userId: 2 })).toBe(true);
    expect(isOwnedCreditCard({ account })).toBe(false);
  });

  it('uses complete issuer points cycles once, retaining purchase estimates for partial and open cycles', () => {
    const stmt = (from: string, through: string, earnedPoints: number) => ({
      from,
      through,
      earnedPoints,
      earnedYearToDate: earnedPoints,
      rewardsBalance: 0,
      rewardsBalanceAsOf: through,
      breakdown: [],
    });
    const card = {
      id: 'go',
      product: cardProducts.altitudeGo,
      pointRedemptionId: 'bank-deposit',
      pointReport: {
        accountId: 'go',
        statements: [stmt('2025-12-17', '2026-01-16', 750), stmt('2026-01-17', '2026-02-16', 80)],
      },
    };
    const purchase = (id: string, day: string) =>
      ({
        id,
        accountId: 'go',
        time: new Date(day + 'T12:00:00'),
        currencyCode: 'USD',
        categoryId: 'other',
        amount: 50,
        refAmount: 50,
        transactionType: TRANSACTION_TYPES.expense,
      }) as TransactionModel;
    const input = {
      cards: [card],
      transactions: [
        purchase('first', '2026-01-10'),
        purchase('covered', '2026-02-10'),
        purchase('open', '2026-02-17'),
      ],
      categoryName: () => 'Other',
      from: '2026-01-01',
      to: '2026-02-28',
      includeTransactionRewards: true,
    };
    const result = summarizeRewards(input);
    expect(result).toMatchObject({
      earned: 1.8,
      issuerCashCents: 0,
      issuerStatementPointsValue: 0.8,
      estimatedPurchaseCashBack: 1,
    });
    expect(result.byCard.get('go')).toMatchObject({ units: 180, issuerStatementPoints: 80, earned: 1.8 });
    expect(result.byTransaction.get('covered' as RecordId)).toMatchObject({ cashBack: 0.5, verified: false });
    const ambiguous = summarizeRewards({
      ...input,
      cards: [
        {
          ...card,
          pointReport: {
            ...card.pointReport,
            statements: [...card.pointReport.statements, stmt('2026-01-28', '2026-02-17', 70)],
          },
        },
      ],
    });
    expect(ambiguous).toMatchObject({ earned: 1.5, issuerStatementPointsValue: 0, estimatedPurchaseCashBack: 1.5 });
    const mixedValuation = summarizeRewards({
      ...input,
      cards: [
        {
          ...card,
          pointValuation: {
            accountId: 'go',
            effectiveFrom: '2026-02-11',
            beforeMethod: 'bank-deposit',
            afterMethod: 'statement-credit',
          },
        },
      ],
    });
    expect(mixedValuation).toMatchObject({ earned: 1.375, issuerStatementPointsValue: 0 });
    const mixedEvidence = summarizeRewards({
      ...input,
      transactions: [...input.transactions, { ...purchase('issuer', '2026-02-01'), issuerReportedCashReward: 1 }],
    });
    expect(mixedEvidence).toMatchObject({ earned: 2.5, issuerStatementPointsValue: 0, issuerCashCents: 100 });
    const empty = summarizeRewards({ ...input, transactions: [] });
    expect(empty.byCard.get('go')).toMatchObject({ units: 80, issuerStatementPoints: 80 });
  });

  it('reconciles USD rewards separately from redemptions, merchant offers and reporting currency', () => {
    const transaction = (id: string, fields: Partial<TransactionModel>) =>
      ({
        id,
        accountId: 'unknown',
        categoryId: 'other',
        currencyCode: 'USD',
        amount: 10,
        refAmount: 8,
        time: new Date(2026, 5, 15, 12),
        transactionType: TRANSACTION_TYPES.expense,
        ...fields,
      }) as TransactionModel;
    const income = { transactionType: TRANSACTION_TYPES.income };
    const result = summarizeRewards({
      cards: [{ id: 'unknown' }, { id: 'navy', product: cardProducts.navyCash }],
      transactions: [
        transaction('exact', { issuerReportedCashReward: 1 }),
        transaction('refund', { ...income, issuerReportedCashReward: -0.2 }),
        transaction('estimate', { accountId: 'navy' as RecordId }),
        transaction('redeemed', { ...income, issuerReportedRewardRedemption: true }),
        transaction('merchant', { ...income, note: "Cash-back deal 'Example'" }),
        transaction('promotion', { ...income, note: 'MASTERCARDTRANSITOFFER CREDIT NY' }),
        transaction('unknown', {}),
      ],
      categoryName: () => 'Other',
      from: '2026-06-01',
      to: '2026-06-30',
      includeSpendBreakdown: true,
    });
    expect(result).toMatchObject({
      earned: 1,
      estimatedPurchaseCashBack: 0.2,
      issuerCashCents: 80,
      posted: 10,
      merchantOfferCredits: 20,
      rewardSpendUsd: 20,
      spend: 24,
    });
    expect(result.byCard.get('unknown')).toMatchObject({ earned: 0.8, estimatedPurchaseCashBack: 0 });
    expect(result.rows.get('other')).toMatchObject({ spend: 24, rewardSpendUsd: 20, verifiedEarned: 1 });
  });

  it('keeps issuer-reported Navy Federal cash rewards scoped to the card and period', () => {
    const purchase = {
      id: 'purchase',
      accountId: 'navy',
      time: new Date(2026, 10, 8, 12),
      transactionType: TRANSACTION_TYPES.expense,
      amount: 100,
      refAmount: 100,
      currencyCode: 'USD',
      categoryId: 'other',
      issuerReportedCashReward: 2.53,
    } as TransactionModel;
    const result = summarizeRewards({
      cards: [{ id: 'navy', product: cardProducts.navyCash }],
      transactions: [
        purchase,
        { ...purchase, id: 'outside' as RecordId, time: new Date(2026, 9, 31, 12) },
        { ...purchase, id: 'foreign-account' as RecordId, accountId: 'other' as RecordId },
        { ...purchase, id: 'estimated' as RecordId, issuerReportedCashReward: undefined },
      ],
      categoryName: () => 'Other',
      from: '2026-11-01',
      to: '2026-11-30',
      includeTransactionRewards: true,
    });
    expect(result).toMatchObject({ issuerCashCents: 253, issuerCashPurchases: 1, posted: 0 });
    expect(result.earned).toBeCloseTo(4.53);
    expect(result.byCard.get('navy')).toMatchObject({ issuerCashCents: 253, issuerCashPurchases: 1 });
    expect(result.byTransaction.get(purchase.id)).toMatchObject({ cashBack: 2.53, potentialRate: 2, verified: true });
  });

  it('groups all purchases independently by ledger category, card reward category and effective rate', () => {
    const purchase = (id: string, accountId: string, categoryId: string, extra: Partial<TransactionModel> = {}) =>
      ({
        id,
        accountId,
        categoryId,
        time: new Date(2026, 10, 29, 12),
        currencyCode: 'USD',
        amount: 100,
        refAmount: 100,
        transactionType: TRANSACTION_TYPES.expense,
        ...extra,
      }) as TransactionModel;
    const bar = purchase('bar', 'go', 'bar');
    const concession = purchase('concession', 'go', 'food');
    const cafe = purchase('cafe', 'attune', 'food', { mcc: '4112', issuerReportedCashReward: 4 });
    const snack = purchase('snack', 'amex', 'food', { mcc: '5541', issuerReportedCashReward: 3 });
    const discoverBar = purchase('discover-bar', 'discover', 'bar', { mcc: '5813' });
    const labels: Record<string, string> = {
      bar: 'Bars, alcohol',
      food: 'Food & Drinks',
      software: 'Software, apps, games',
    };
    const options = {
      cards: [
        { id: 'go', product: cardProducts.altitudeGo, pointRedemptionId: 'bank-deposit' },
        { id: 'attune', product: cardProducts.attune },
        { id: 'amex', product: cardProducts.blueCash },
        { id: 'discover', product: cardProducts.discover },
      ],
      categoryName: (id: string) => labels[id],
      from: '2026-10-01',
      to: '2026-12-06',
      includeTransactionRewards: true,
      includeSpendBreakdown: true,
    };
    const transactions = [bar, concession, cafe, snack, discoverBar, purchase('software', 'go', 'software')];
    const report = summarizeRewards({ ...options, transactions });
    expect(report.spendingCategories.get('Dining')).toMatchObject({ spend: 500, earned: 16, verifiedSpend: 200 });
    expect(report.spendingCategories.get('Software, apps, games')).toMatchObject({ spend: 100 });
    expect(report.rows.get('transit')).toMatchObject({ spend: 100, earned: 4, verifiedSpend: 100 });
    expect(report.rows.get('gas')).toMatchObject({ spend: 100, earned: 3, verifiedSpend: 100 });
    expect(report.byTransaction.get(bar.id)).toMatchObject({ rate: 4, verified: false, overCapSpend: 0 });
    expect(report.byTransaction.get(discoverBar.id)).toMatchObject({ rate: 1, verified: false });
    expect(report.rewardRates.get(4)).toMatchObject({ spend: 300, earned: 12, verifiedSpend: 100 });
    expect(report.byCard.get('go')?.baseSpending).toMatchObject({ spend: 100, transactionIds: new Set(['software']) });
    expect(
      matchingRewardRows({ rows: transactions, rewards: report.byTransaction, filters: { amountMin: 3, rateMax: 3 } }),
    ).toEqual([snack]);
    for (const view of [report.rows, report.spendingCategories, report.rewardRates]) {
      expect([...view.values()].reduce((sum, row) => sum + row.spend, 0)).toBe(600);
      expect([...view.values()].reduce((sum, row) => sum + row.earned, 0)).toBe(17);
    }

    const edited = transactions.map((tx) => (tx.id === snack.id ? { ...tx, categoryId: 'software' as RecordId } : tx));
    const refreshed = summarizeRewards({ ...options, transactions: edited });
    expect(refreshed.spendingCategories.get('Dining')).toMatchObject({ spend: 400, earned: 13 });
    expect(refreshed.spendingCategories.get('Software, apps, games')).toMatchObject({ spend: 200, earned: 4 });
    expect(refreshed.byTransaction.get(snack.id)).toEqual(report.byTransaction.get(snack.id));
    expect(refreshed.rewardRates).toEqual(report.rewardRates);
  });

  it.each(['blueCash', 'discover'] as const)(
    'uses observed %s cash in category returns and keeps adjustments and redemptions distinct',
    (product) => {
      const purchase = {
        id: 'purchase',
        accountId: 'amex',
        time: new Date(2026, 5, 24, 12),
        transactionType: TRANSACTION_TYPES.expense,
        amount: 100,
        refAmount: 100,
        currencyCode: 'USD',
        categoryId: 'grocery',
        issuerReportedCashReward: 1,
        issuerReportedCashRewardRateBps: 100,
        issuerReportedCashRewardCategory: 'groceries',
        issuerReportedDiscoverCategory: 'groceries',
      } as TransactionModel;
      const result = summarizeRewards({
        cards: [{ id: 'amex', product: cardProducts[product] }],
        transactions: [
          purchase,
          {
            ...purchase,
            id: 'adjustment' as RecordId,
            transactionType: TRANSACTION_TYPES.income,
            issuerReportedCashReward: -0.4,
          },
          {
            ...purchase,
            id: 'redemption' as RecordId,
            transactionType: TRANSACTION_TYPES.income,
            issuerReportedCashReward: undefined,
            issuerReportedRewardRedemption: true,
          },
        ],
        categoryName: () => 'Shopping',
        from: '2026-06-01',
        to: '2026-06-30',
      });
      expect(result).toMatchObject({ issuerCashCents: 60, issuerCashPurchases: 1, posted: 100, earned: 0.6 });
      expect(result.rows.get('groceries')).toMatchObject({ spend: 100, earned: 1 });
    },
  );

  it('recognizes card products without guessing from an opaque account name', () => {
    expect(identifyProduct({ name: 'Visa Signature cashRewards Plus' })).toBe('navyCash');
    expect(identifyProduct({ name: 'Credit Card' })).toBeUndefined();
    expect(identifyProduct({ name: 'Discover it' })).toBe('discover');
  });

  it('uses exact account-specific reward descriptors and keeps a promotional reward out of spending', () => {
    const transaction = {
      id: 'purchase',
      accountId: 'attune',
      time: new Date(2026, 5, 24, 12),
      transactionType: TRANSACTION_TYPES.expense,
      amount: 50,
      refAmount: 50,
      currencyCode: 'USD',
      categoryId: 'other',
      note: '  VERIFIED   PET SALON ',
    } as TransactionModel;
    const result = summarizeRewards({
      cards: [
        {
          id: 'attune',
          product: cardProducts.attune,
          rewardMerchants: new Map([['verified pet salon', 'pets']]),
          issuerBonuses: [
            {
              accountId: 'attune',
              sourceId: 'offer',
              date: '2026-06-24',
              description: 'Welcome cash',
              rewardCents: 10000,
            },
          ],
        },
        { id: 'other', product: cardProducts.attune },
      ],
      transactions: [transaction, { ...transaction, id: 'other-purchase' as RecordId, accountId: 'other' as RecordId }],
      categoryName: () => 'Other',
      from: '2026-06-01',
      to: '2026-06-30',
    });
    expect(result.rows.get('pets')).toMatchObject({ spend: 50, earned: 2 });
    expect(result.rows.get('other')).toMatchObject({ spend: 50, earned: 0.5 });
    expect(result).toMatchObject({ spend: 100, earned: 102.5, issuerBonusCents: 10000, issuerCashPurchases: 0 });
  });

  it('maps groceries by issuer code and supports explicit online retail', () => {
    expect(classifyPurchase({ mcc: '5411', name: 'Shopping' })).toBe('groceries');
    expect(classifyPurchase({ mcc: '5311', name: 'Online retail' })).toBe('onlineRetail');
    expect(classifyPurchase({ mcc: '5541', name: 'Online retail' })).toBe('gas');
    expect(classifyPurchase({ name: 'Transport' })).toBe('other');
  });

  it('uses specific dining categories when merchant codes are missing and honors a supplied code', () => {
    expect(classifyPurchase({ name: 'Restaurant, fast-food' })).toBe('dining');
    expect(classifyPurchase({ name: 'Cafe' })).toBe('dining');
    expect(classifyPurchase({ name: 'Café' })).toBe('dining');
    expect(classifyPurchase({ name: 'Bars' })).toBe('dining');
    expect(classifyPurchase({ name: 'Food & Drinks' })).toBe('other');
    expect(classifyPurchase({ name: 'Bars, alcohol', issuerReportedDiscoverCategory: 'dining' })).toBe('dining');
    expect(classifyPurchase({ mcc: '5921', name: 'Food & Drinks', historicalMerchantCategory: 'dining' })).toBe(
      'other',
    );
    expect(classifyPurchase({ name: 'Bars, alcohol' })).toBe('other');
    expect(classifyPurchase({ mcc: '5813', name: 'Bars, alcohol' })).toBe('dining');
    expect(classifyPurchase({ mcc: '5411', name: 'Cafe' })).toBe('groceries');
    expect(classifyPurchase({ mcc: '5921', name: 'Bars' })).toBe('other');
  });

  it('uses an Amex internet purchase label and leaves generic shopping and software out', () => {
    expect(classifyPurchase({ issuerReportedOnlineRetail: true, name: 'Shopping' })).toBe('onlineRetail');
    expect(classifyPurchase({ issuerReportedOnlineRetail: true, name: 'Software, apps, games' })).toBe('other');
    expect(classifyPurchase({ issuerReportedOnlineRetail: true, mcc: '5411', name: 'Shopping' })).toBe('groceries');
    expect(classifyPurchase({ name: 'Shopping' })).toBe('other');
  });

  it('counts a tagged Blue Cash Everyday purchase toward online retail while retaining the original ledger category', () => {
    const blue = { id: 'blue', product: cardProducts.blueCash };
    const other = { id: 'other', product: cardProducts.navyCash };
    const purchase = {
      id: 'purchase',
      accountId: blue.id,
      time: new Date(2026, 5, 24, 12),
      currencyCode: 'USD',
      amount: 2020,
      refAmount: 2020,
      categoryId: 'sport',
      transactionType: TRANSACTION_TYPES.expense,
      tags: [
        {
          id: 'online-retail' as RecordId,
          userId: 1,
          name: 'Amex online retail',
          color: '#7c6aca',
          icon: null,
          description: null,
          createdAt: new Date(2026, 11, 5),
        },
      ],
    } as TransactionModel;
    const report = {
      cards: [blue, other],
      categoryName: () => 'Active sport, fitness',
      from: '2026-01-01',
      to: '2026-12-05',
    };
    const tagged = summarizeRewards({
      ...report,
      transactions: [purchase, { ...purchase, id: 'other-purchase' as RecordId, accountId: other.id as RecordId }],
    });
    const before = summarizeRewards({ ...report, transactions: [{ ...purchase, tags: [] }] });
    expect(tagged.rows.get('onlineRetail')).toMatchObject({ spend: 2020, earned: 60.6 });
    expect(tagged.byCard.get(other.id)?.categories.has('onlineRetail')).toBe(false);
    expect(before.rows.has('onlineRetail')).toBe(false);
    expect(purchase.categoryId).toBe('sport');
    const rule = blue.product.rules.find(({ categories }) => categories.includes('onlineRetail'))!;
    expect(
      getRewardCapProgress({
        card: blue,
        rule,
        from: new Date(2026, 0),
        to: new Date(2026, 11, 5),
        usage: tagged.usage,
        capSpending: tagged.capSpending,
      }),
    ).toMatchObject([{ used: 2020, remaining: 3980 }]);
  });

  it('classifies known Attune statement purchases without guessing from broad ledger categories', () => {
    const card = { id: 'attune', product: cardProducts.attune };
    const purchase = (id: string, note: string, amount: number, mcc?: string) =>
      ({
        id,
        accountId: card.id,
        time: new Date(2026, 0, 14, 12),
        currencyCode: 'USD',
        transactionType: TRANSACTION_TYPES.expense,
        amount,
        refAmount: amount,
        categoryId: 'broad',
        note,
        mcc,
      }) as TransactionModel;
    const report = summarizeRewards({
      cards: [card],
      transactions: [
        purchase('rail', 'AMTRAK MOBILE WASHINGTON DC', 505),
        purchase('metro', 'METRO WASHINGTON DC', 15),
        purchase('gym', 'PUREGYM US 1234 VA', 34),
        purchase('show', 'SEATGEEK TICKETS NEW YORK NY', 80),
        purchase('cafe', 'AMTRAK NRTHEAST CAFE Q12', 12),
        purchase('explicit', 'AMTRAK-NORTHEAST CAFWASHINGTON DC', 9, '4112'),
        purchase('sporting-goods', 'SPORTING GOODS STORE', 55),
      ],
      categoryName: () => 'Active sport, fitness',
      from: '2026-01-01',
      to: '2026-12-05',
    });
    const totals = report.byCard.get(card.id);
    expect(getRewardCategorySpending({ totals, categories: ['transit'] })).toEqual({
      spend: 529,
      transactionIds: new Set(['rail', 'metro', 'explicit']),
    });
    expect(getRewardCategorySpending({ totals, categories: ['dining'] })).toEqual({
      spend: 12,
      transactionIds: new Set(['cafe']),
    });
    expect(getRewardCategorySpending({ totals, categories: ['fitness'] })).toEqual({
      spend: 34,
      transactionIds: new Set(['gym']),
    });
    expect(getRewardCategorySpending({ totals, categories: ['entertainment'] })).toEqual({
      spend: 80,
      transactionIds: new Set(['show']),
    });
  });

  it('uses precise Discover export labels when the processor did not provide a merchant code', () => {
    expect(classifyPurchase({ name: 'Bars, alcohol', issuerReportedDiscoverCategory: 'dining' })).toBe('dining');
    expect(classifyPurchase({ name: 'Restaurant, fast-food', issuerReportedDiscoverCategory: 'gas' })).toBe('gas');
    expect(classifyPurchase({ name: 'Public transport' })).toBe('transit');
    expect(classifyPurchase({ mcc: '5411', issuerReportedDiscoverCategory: 'gas' })).toBe('groceries');
  });

  it('uses a confirmed cap for future purchases and preserves historical estimates', () => {
    const card = { id: 'blue', product: cardProducts.blueCash, onlineRetailCapConfirmedOn: { '2026': '2026-11-15' } };
    const row = (id: string, day: number) =>
      ({
        id,
        accountId: card.id,
        amount: 100,
        refAmount: 100,
        currencyCode: 'USD',
        time: new Date(2026, 10, day, 12),
        transactionType: TRANSACTION_TYPES.expense,
        issuerReportedOnlineRetail: true,
      }) as TransactionModel;
    const result = summarizeRewards({
      transactions: [row('before', 14), row('same-day', 15), row('after', 16)],
      cards: [card],
      categoryName: () => 'Shopping',
      from: '2026-11-01',
      to: '2026-11-30',
    });
    expect(result.earned).toBe(7);

    const rule = card.product.rules.find(({ categories }) => categories.includes('onlineRetail'))!;
    const progress = { card, rule, from: new Date(2026, 0), usage: result.usage, capSpending: result.capSpending };
    expect(getRewardCapProgress({ ...progress, to: new Date(2026, 10, 30) })).toMatchObject([
      {
        used: 6000,
        remaining: 0,
        overCap: 100,
        confirmedReached: true,
        transactionIds: new Set(['before', 'same-day', 'after']),
      },
    ]);
    const before = summarizeRewards({
      transactions: [row('before', 14)],
      cards: [card],
      categoryName: () => 'Shopping',
      from: '2026-01-01',
      to: '2026-11-14',
    });
    expect(
      getRewardCapProgress({
        ...progress,
        usage: before.usage,
        capSpending: before.capSpending,
        to: new Date(2026, 10, 14),
      }),
    ).toMatchObject([{ used: 100, remaining: 5900, confirmedReached: false }]);
    const purchase = {
      card,
      category: 'onlineRetail' as const,
      amount: 100,
      foreign: false,
      usage: result.usage,
      prospective: true,
    };
    expect(estimatePurchase({ ...purchase, date: '2026-11-15' }).earned).toBe(1);
    expect(estimatePurchase({ ...purchase, date: '2027-01-01' }).earned).toBe(3);
  });

  it.each([
    { product: cardProducts.altitudeGo, category: 'dining', month: 10, strategy: 'quarter', bonus: 4 },
    { product: cardProducts.blueCash, category: 'groceries', month: 10, strategy: 'year', bonus: 3 },
    { product: cardProducts.discover, category: 'dining', month: 4, strategy: 'rotating quarter', bonus: 5 },
  ] as const)(
    'confirms a $strategy cap from the click and keeps the selected-period spend total',
    ({ product, category, month, bonus }) => {
      const card = { id: 'card', product, capConfirmations: {} as Record<string, string | null> };
      const date = `2026-${String(month + 1).padStart(2, '0')}-15`;
      const purchase = { card, category, amount: 100, foreign: false, usage: new Map<string, number>(), date };
      const before = new Date(2026, month, 15, 10);
      const after = new Date(2026, month, 15, 14);
      const { key, rule } = estimatePurchase(purchase);
      expect(key).toBeDefined();
      expect(rule).toBeDefined();
      card.capConfirmations[key!] = new Date(2026, month, 15, 12).toISOString();
      expect(estimatePurchase({ ...purchase, time: before }).units).toBe(100 * bonus);
      expect(estimatePurchase({ ...purchase, time: after }).units).toBe(100);
      expect(estimatePurchase({ ...purchase, prospective: true }).units).toBe(100);
      const transaction = (id: string, time: Date) =>
        ({
          id,
          time,
          accountId: card.id,
          transactionType: TRANSACTION_TYPES.expense,
          amount: 100,
          refAmount: 100,
          currencyCode: 'USD',
          categoryId: category,
        }) as TransactionModel;
      const report = summarizeRewards({
        cards: [card],
        transactions: [
          transaction('earlier-window', new Date(2026, 0, 12)),
          transaction('before', before),
          transaction('after', after),
        ],
        categoryName: () => (category === 'dining' ? 'Restaurant, fast-food' : 'Groceries'),
        from: '2026-01-01',
        to: date,
        includeTransactionRewards: true,
      });
      expect(report.byTransaction.get('after' as RecordId)).toMatchObject({ overCapSpend: 100 });
      expect(report.byCard.get(card.id)?.ruleSpending.get(rule!)?.spend).toBe(
        product === cardProducts.discover ? 200 : 300,
      );
      expect(estimatePurchase({ ...purchase, date: '2027-01-01' }).units).toBe(
        product === cardProducts.discover ? 100 : 100 * bonus,
      );
      card.capConfirmations[key!] = null;
      expect(estimatePurchase({ ...purchase, time: after }).units).toBe(100 * bonus);
    },
  );

  it('starts Discover bonuses on the first day and shares the cap across eligible categories', () => {
    const card = { id: 'd', product: cardProducts.discover };
    const input = {
      card,
      amount: 100,
      foreign: false,
      category: 'utilities' as const,
      usage: new Map<string, number>(),
    };
    expect(estimatePurchase({ ...input, date: '2026-09-30' }).earned).toBe(1);
    const qualifying = estimatePurchase({ ...input, date: '2026-10-01' });
    expect(qualifying.earned).toBe(5);
    input.usage.set(qualifying.key!, 1475);
    expect(estimatePurchase({ ...input, category: 'dining', date: '2026-10-15' })).toMatchObject({
      earned: 2,
      bonusSpend: 25,
    });
    expect(estimatePurchase({ ...input, date: '2026-10-15', foreign: true }).earned).toBe(1);
    expect(estimatePurchase({ ...input, date: '2027-01-01' }).earned).toBe(1);
  });

  it.each([
    ['2024-01-01', 'dining'],
    ['2024-04-01', 'charging'],
    ['2024-07-01', 'walmart'],
    ['2024-10-01', 'target'],
    ['2025-01-01', 'streaming'],
    ['2025-04-01', 'wholesale'],
    ['2025-07-01', 'utilities'],
    ['2025-10-01', 'amazon'],
    ['2026-01-01', 'groceries'],
    ['2026-04-01', 'dining'],
    ['2026-07-01', 'airlines'],
    ['2026-10-01', 'entertainment'],
    ['2027-01-01', 'departmentStores'],
  ] as const)('applies the published %s bonus to %s', (date, category) => {
    const params = {
      card: { id: 'd', product: cardProducts.discover },
      category,
      amount: 100,
      date,
      foreign: false,
      usage: new Map(),
    };
    expect(estimatePurchase(params).earned).toBe(5);
    expect(estimatePurchase({ ...params, category: 'rideshare' }).earned).toBe(1);
  });

  it('supports newly entered quarters without affecting another card or an unconfigured quarter', () => {
    const card = {
      id: 'd',
      product: { ...cardProducts.discover, rules: discoverQuarterRules({ overrides: { '2027-04': ['dining'] } }) },
    };
    const input = {
      card,
      category: 'dining' as const,
      amount: 100,
      date: '2027-04-01',
      foreign: false,
      usage: new Map(),
    };
    expect(estimatePurchase(input).earned).toBe(5);
    expect(estimatePurchase({ ...input, standaloneBar: true }).earned).toBe(1);
    expect(estimatePurchase({ ...input, card: { id: 'other', product: cardProducts.discover } }).earned).toBe(1);
    expect(estimatePurchase({ ...input, date: '2027-07-01' }).earned).toBe(1);
  });

  it('recognizes retailer and streaming descriptors without counting generic online shopping', () => {
    expect(discoverMerchantCategory({ note: 'AMZN Mktp US*123' })).toBe('amazon');
    expect(discoverMerchantCategory({ note: 'WAL-MART #123' })).toBe('walmart');
    expect(discoverMerchantCategory({ note: 'TARGET T-123' })).toBe('target');
    expect(discoverMerchantCategory({ note: 'Amazon Prime Video' })).toBe('streaming');
    expect(discoverMerchantCategory({ note: 'PAYPAL *ONLINE STORE' })).toBeUndefined();
    const input = {
      card: { id: 'd', product: cardProducts.discover },
      category: 'onlineRetail' as const,
      amount: 100,
      date: '2025-10-01',
      foreign: false,
      usage: new Map(),
    };
    expect(estimatePurchase({ ...input, merchantCategory: 'amazon' }).earned).toBe(5);
    expect(estimatePurchase(input).earned).toBe(1);
    expect(classifyPurchase({ mcc: '3058' })).toBe('airlines');
    expect(classifyPurchase({ mcc: '5311', issuerReportedOnlineRetail: true })).toBe('onlineRetail');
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

  it('applies the point valuation in effect on each purchase date across a report', () => {
    const card = {
      id: 'go',
      product: cardProducts.altitudeGo,
      pointValuation: {
        accountId: 'go',
        effectiveFrom: '2026-12-06',
        beforeMethod: 'bank-deposit' as const,
        afterMethod: 'statement-credit' as const,
      },
    };
    const purchase = (day: number) =>
      ({
        id: `purchase-${day}`,
        accountId: card.id,
        time: new Date(2026, 11, day, 12),
        transactionType: TRANSACTION_TYPES.expense,
        note: 'PAR*SMOOTHIE KING',
        amount: 100,
        refAmount: 100,
        currencyCode: 'USD',
      }) as TransactionModel;
    const result = summarizeRewards({
      cards: [card],
      transactions: [purchase(5), purchase(6)],
      categoryName: () => undefined,
      from: '2026-12-05',
      to: '2026-12-06',
    });

    expect(result.byCard.get(card.id)).toMatchObject({ units: 800, earned: 7 });
    const estimate = { card, amount: 100, foreign: false, category: 'dining' as const, usage: new Map() };
    expect(estimatePurchase({ ...estimate, date: '2026-12-05' })).toMatchObject({ units: 400, earned: 4 });
    expect(estimatePurchase({ ...estimate, date: '2026-12-06' })).toMatchObject({ units: 400, earned: 3 });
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
    });
    expect(result.byCard.get('go')?.categories.get('dining')).toMatchObject({ spend: 100, units: 250 });
  });

  it('totals uncapped categories for the selected card and dates, including splits and linked refunds', () => {
    const categoryNames: Record<string, string> = { gas: 'Fuel', charging: 'EV charging' };
    const purchase = (id: string, fields: Partial<TransactionModel> = {}) =>
      ({
        id,
        accountId: 'go',
        categoryId: 'gas',
        amount: 40,
        refAmount: 36,
        currencyCode: 'USD',
        time: new Date(2026, 10, 15, 12),
        transactionType: TRANSACTION_TYPES.expense,
        ...fields,
      }) as TransactionModel;
    const result = summarizeRewards({
      transactions: [
        purchase('before', { time: new Date(2026, 9, 31, 12) }),
        purchase('other-card', { accountId: 'attune' as TransactionModel['accountId'] }),
        purchase('pending', { isPending: true }),
        purchase('gas', { refundedAmount: 10 }),
        purchase('split', {
          splits: [
            { categoryId: 'gas', amount: 10, refAmount: 9 },
            { categoryId: 'charging', amount: 30, refAmount: 27 },
          ] as TransactionModel['splits'],
        }),
      ],
      cards: [
        { id: 'go', product: cardProducts.altitudeGo },
        { id: 'attune', product: cardProducts.attune },
      ],
      categoryName: (id) => categoryNames[id],
      from: '2026-11-01',
      to: '2026-11-30',
    });

    expect(
      getRewardCategorySpending({
        totals: result.byCard.get('go'),
        categories: ['gas', 'charging'],
      }),
    ).toEqual({ spend: 70, transactionIds: new Set(['gas', 'split']) });
    expect(getRewardCategorySpending({ totals: result.byCard.get('attune'), categories: ['gas'] })).toEqual({
      spend: 40,
      transactionIds: new Set(['other-card']),
    });
    expect(getRewardCategorySpending({ categories: ['streaming'] })).toEqual({
      spend: 0,
      transactionIds: new Set(),
    });
  });

  it('tracks quarterly dining without merchant codes, after refunds, and shows the amount over the cap', () => {
    const categoryNames: Record<string, string> = { restaurant: 'Restaurant, fast-food', cafe: 'Cafe' };
    const purchase = (id: string, month: number, amount: number, fields: Partial<TransactionModel> = {}) =>
      ({
        id,
        accountId: 'go',
        categoryId: 'other',
        mcc: '5812',
        amount,
        refAmount: amount,
        currencyCode: 'USD',
        time: new Date(2026, month, 15, 12),
        transactionType: TRANSACTION_TYPES.expense,
        ...fields,
      }) as TransactionModel;
    const result = summarizeRewards({
      transactions: [
        purchase('jan', 0, 1950),
        purchase('march', 2, 200, { refundedAmount: 50 }),
        purchase('april', 3, 100, { categoryId: 'restaurant' as TransactionModel['categoryId'], mcc: null }),
        purchase('july', 6, 300, { categoryId: 'cafe' as TransactionModel['categoryId'], mcc: null }),
        purchase('october', 9, 500, { categoryId: 'restaurant' as TransactionModel['categoryId'], mcc: null }),
      ],
      cards: [{ id: 'go', product: cardProducts.altitudeGo }],
      categoryName: (id) => categoryNames[id],
      from: '2026-03-01',
      to: '2026-12-05',
    });
    const caps = getRewardCapProgress({
      card: { id: 'go' },
      rule: cardProducts.altitudeGo.rules[0]!,
      from: new Date(2026, 2, 1),
      to: new Date(2026, 11, 5),
      usage: result.usage,
      capSpending: result.capSpending,
    });
    expect(caps).toMatchObject([
      { label: 'Q1 2026', used: 2000, remaining: 0, overCap: 100, transactionIds: new Set(['jan', 'march']) },
      { label: 'Q2 2026', used: 100, remaining: 1900, overCap: 0, transactionIds: new Set(['april']) },
      { label: 'Q3 2026', used: 300, remaining: 1700, overCap: 0, transactionIds: new Set(['july']) },
      { label: 'Q4 2026', used: 500, remaining: 1500, overCap: 0, transactionIds: new Set(['october']) },
    ]);
    expect(caps[0]!.period.from).toEqual(new Date(2026, 0, 1));
    expect(result.rows.get('dining')?.transactionIds).toEqual(new Set(['march', 'april', 'july', 'october']));
    expect(result.byCard.get('go')?.units).toBe(3900);
  });

  it('starts the Altitude Go dining cap when the issuer changed the rewards terms', () => {
    const card = { id: 'go', product: cardProducts.altitudeGo };
    const input = { card, category: 'dining' as const, amount: 2500, foreign: false, usage: new Map<string, number>() };
    expect(estimatePurchase({ ...input, date: '2025-04-13' })).toMatchObject({ units: 10000, key: undefined });
    expect(estimatePurchase({ ...input, date: '2025-04-14' })).toMatchObject({ units: 8500, bonusSpend: 2000 });
  });

  it('recalculates the wallet and individual rewards as new booked purchases cross the cap', () => {
    const id = 'go';
    const card = {
      id,
      product: cardProducts.altitudeGo,
      pointValuation: {
        accountId: id,
        effectiveFrom: '2026-12-06',
        beforeMethod: 'bank-deposit' as const,
        afterMethod: 'statement-credit' as const,
      },
    };
    const purchase = (day: number, amount: number, extra: Partial<TransactionModel> = {}) =>
      ({
        id: `tx-${day}` as RecordId,
        accountId: id,
        currencyCode: 'USD',
        refAmount: amount,
        amount,
        time: new Date(2026, 11, day, 12),
        transactionType: TRANSACTION_TYPES.expense,
        note: 'MATCHED RESTAURANT',
        ...extra,
      }) as TransactionModel;
    const first = purchase(4, 1980);
    const crosses = purchase(5, 40, { issuerActivityPoints: 40 });
    const after = purchase(6, 100);
    const summarize = (transactions: TransactionModel[]) =>
      summarizeRewards({
        transactions,
        cards: [{ ...card, rewardMerchants: new Map([['matched restaurant', 'dining']]) }],
        categoryName: () => undefined,
        from: '2026-12-01',
        to: '2026-12-06',
        includeTransactionRewards: true,
      });

    expect(summarize([first, { ...crosses, isPending: true }]).earned).toBe(79.2);
    const refreshed = summarize([after, crosses, first]);
    expect(refreshed.earned).toBeCloseTo(80.95);
    expect(refreshed.byTransaction.get(first.id)).toMatchObject({
      cashBack: 79.2,
      rate: 4,
      potentialRate: 4,
      overCapSpend: 0,
    });
    expect(refreshed.byTransaction.get(crosses.id)).toMatchObject({
      cashBack: 1,
      rate: 2.5,
      potentialRate: 4,
      overCapSpend: 20,
      verified: false,
      issuerActivityPoints: 40,
    });
    expect(refreshed.byTransaction.get(after.id)).toMatchObject({
      cashBack: 0.75,
      rate: 0.75,
      potentialRate: 3,
      overCapSpend: 100,
    });
    const sortableRows = [after, crosses, first, { ...first, id: 'non-purchase' as RecordId }];
    expect(sortRewardTransactions({ rows: sortableRows, rewards: refreshed.byTransaction, sort: 'cashBack' })).toEqual([
      first,
      crosses,
      after,
    ]);
    expect(
      sortRewardTransactions({ rows: sortableRows, rewards: refreshed.byTransaction, sort: 'rateAscending' }),
    ).toEqual([after, crosses, first]);
    expect(
      getRewardCapProgress({
        card,
        rule: cardProducts.altitudeGo.rules[0]!,
        from: new Date(2026, 11, 1),
        to: new Date(2026, 11, 6),
        usage: refreshed.usage,
        capSpending: refreshed.capSpending,
      })[0],
    ).toMatchObject({ overCap: 120, overCapTransactionIds: new Set([crosses.id, after.id]) });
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
    expect(result).toMatchObject({
      spend: 75,
      earned: 1.75,
      posted: 14,
      merchantOfferCredits: 2,
      purchases: 1,
      captured: 1,
    });
    expect(
      getRewardCapProgress({
        card: { id: 'blue' },
        rule: cardProducts.blueCash.rules[0]!,
        from: new Date(2026, 10, 1),
        to: new Date(2026, 10, 30),
        usage: result.usage,
        capSpending: result.capSpending,
      }),
    ).toMatchObject([{ label: '2026', used: 6000, remaining: 0, overCap: 25 }]);
  });
});
