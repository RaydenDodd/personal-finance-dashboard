import { Money } from '@common/types/money';
import type Transactions from '@models/transactions.model';

import { serializeTransaction } from './transactions.serializer';

describe('transaction issuer category evidence', () => {
  const zero = Money.fromCents(0);
  const serializeSources = (historicalSources: unknown) =>
    serializeTransaction({
      amount: zero,
      refAmount: zero,
      commissionRate: zero,
      refCommissionRate: zero,
      cashbackAmount: zero,
      externalData: { historicalSources },
    } as unknown as Transactions);

  it('retains the Amex internet purchase signal across overlapping imports', () => {
    const result = serializeSources([
      { institution: 'American Express', category: 'Merchandise & Supplies-General Retail' },
      { institution: '  American Express ', category: 'Merchandise & Supplies-Internet Purchase' },
    ]);
    expect(result.issuerReportedOnlineRetail).toBe(true);
    expect(result).not.toHaveProperty('externalData');
  });

  it('omits the signal for generic retail, other issuers, and incomplete evidence', () => {
    const result = serializeSources([
      null,
      { institution: 'American Express', category: 'Merchandise & Supplies-General Retail' },
      { institution: 'Other issuer', category: 'Merchandise & Supplies-Internet Purchase' },
      { institution: 'American Express' },
    ]);
    expect(result.issuerReportedOnlineRetail).toBeUndefined();
    expect(serializeSources({}).issuerReportedOnlineRetail).toBeUndefined();
  });

  it('reads a single Navy Federal purchase reward even when source evidence overlaps', () => {
    const reward = { institution: 'Navy Federal Credit Union', cashRewardCents: 163 };
    expect(serializeSources([reward, reward]).issuerReportedCashReward).toBe(1.63);
    expect(serializeSources([reward, { ...reward, cashRewardCents: 165 }]).issuerReportedCashReward).toBeUndefined();
    expect(serializeSources([{ ...reward, institution: 'Other bank' }]).issuerReportedCashReward).toBeUndefined();
  });

  it('exposes signed Amex adjustments, rates and categories from independent evidence', () => {
    const category = { institution: 'American Express', category: 'Transportation-Fuel' };
    const reward = { institution: 'American Express', cashRewardCents: -40, cashRewardRateBps: 100 };
    expect(serializeSources([category, reward])).toMatchObject({
      issuerReportedCashReward: -0.4,
      issuerReportedCashRewardRateBps: 100,
      issuerReportedCashRewardCategory: 'gas',
    });
    expect(serializeSources([{ institution: 'Wells Fargo', cashRewardCents: 12 }]).issuerReportedCashReward).toBe(0.12);
    expect(serializeSources([{ institution: 'American Express', isRewardRedemption: true }])).toHaveProperty(
      'issuerReportedRewardRedemption',
      true,
    );
  });

  it('keeps Discover purchase rewards alongside the issuer category', () => {
    expect(
      serializeSources([
        { institution: 'Discover', category: 'Dining' },
        { institution: 'Discover', cashRewardCents: 75, cashRewardRateBps: 500 },
      ]),
    ).toMatchObject({
      issuerReportedDiscoverCategory: 'dining',
      issuerReportedCashReward: 0.75,
      issuerReportedCashRewardRateBps: 500,
    });
  });

  it('keeps U.S. Bank activity points separate from cash rewards and conflicting sources', () => {
    const source = { institution: 'U.S. Bank', issuerActivityPoints: 125 };
    expect(serializeSources([source, source])).toHaveProperty('issuerActivityPoints', 125);
    expect(serializeSources([source])).not.toHaveProperty('issuerReportedCashReward');
    expect(serializeSources([source, { ...source, issuerActivityPoints: 130 }])).not.toHaveProperty(
      'issuerActivityPoints',
    );
  });

  it.each([
    ['Dining', 'dining'],
    ['Entertainment', 'entertainment'],
    ['Utilities', 'utilities'],
    ['Grocery', 'groceries'],
  ])('recognizes Discover export category %s', (category, expected) => {
    expect(serializeSources([{ institution: 'Discover', category }]).issuerReportedDiscoverCategory).toBe(expected);
  });

  it.each([
    ['American Express', 'Restaurant-Bar & Café', 'dining'],
    ['American Express', 'Transportation-Rail Services', 'transit'],
    ['American Express', 'Travel-Airline', 'airlines'],
    ['Navy Federal Credit Union', 'Gasoline/Fuel', 'gas'],
    ['Navy Federal Credit Union', 'Restaurants/Dining', 'dining'],
    ['Discover', 'Supermarkets', 'groceries'],
  ])('exposes %s merchant category %s independently of cash paid', (institution, category, expected) => {
    const row = serializeSources([{ institution, category }]);
    expect(row.issuerReportedCashRewardCategory).toBe(expected);
    expect(row.issuerReportedCashReward).toBeUndefined();
  });

  it('does not infer a bonus from broad labels or contradictory issuer classifications', () => {
    const overlapping = serializeSources([
      { institution: 'Discover', category: 'Dining' },
      { institution: 'Navy Federal Credit Union', category: 'Gasoline/Fuel' },
    ]);
    expect(overlapping.issuerReportedCashRewardCategory).toBeUndefined();
    expect(overlapping.issuerReportedDiscoverCategory).toBeUndefined();
    expect(
      serializeSources([{ institution: 'Discover', category: 'Gas/Automotive' }]).issuerReportedCashRewardCategory,
    ).toBeUndefined();
    expect(
      serializeSources([{ institution: 'Discover', category: 'Other Travel' }]).issuerReportedCashRewardCategory,
    ).toBeUndefined();
    expect(
      serializeSources([
        { institution: 'Navy Federal Credit Union', category: 'Gasoline/Fuel' },
        { institution: 'Navy Federal Credit Union', category: 'Groceries' },
      ]).issuerReportedCashRewardCategory,
    ).toBeUndefined();
  });

  it('uses exact Discover labels and keeps mixed issuer categories unclassified', () => {
    expect(
      serializeSources([
        { institution: 'Discover', category: 'Gas/Automotive' },
        { institution: 'Discover', category: 'Gasoline' },
      ]).issuerReportedDiscoverCategory,
    ).toBe('gas');
    expect(
      serializeSources([
        { institution: 'Discover', category: 'Merchandise' },
        { institution: 'Discover', category: 'Gas/Automotive' },
        { institution: 'Another bank', category: 'Restaurants' },
      ]).issuerReportedDiscoverCategory,
    ).toBeUndefined();
    expect(
      serializeSources([
        { institution: 'Discover', category: 'Restaurants' },
        { institution: 'Discover', category: 'Supermarkets' },
      ]).issuerReportedDiscoverCategory,
    ).toBeUndefined();
  });
});
