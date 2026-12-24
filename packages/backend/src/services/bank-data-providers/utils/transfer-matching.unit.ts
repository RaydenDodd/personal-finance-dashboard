import { type RecordId, TRANSACTION_TYPES } from '@bt/shared/types';
import { describe, expect, it } from '@jest/globals';

import { hasExplicitTransferDescription, hasTransferPairEvidence } from './transfer-matching';

describe('card payment pairs', () => {
  const debit = {
    transactionType: TRANSACTION_TYPES.expense,
    accountId: 'bank' as RecordId,
    note: 'Transfer To Credit Card -1234',
  };
  const credit = {
    transactionType: TRANSACTION_TYPES.income,
    accountId: 'card' as RecordId,
    note: 'NFO PAYMENT RECEIVED',
  };
  const accountSuffixes = new Map([['card', '1234']]);

  it('accepts either arrival order with a matching, unique destination', () => {
    expect(hasTransferPairEvidence({ a: debit, b: credit, accountSuffixes })).toBe(true);
    expect(hasTransferPairEvidence({ a: credit, b: debit, accountSuffixes })).toBe(true);
    expect(
      hasTransferPairEvidence({ a: debit, b: { ...credit, note: 'Credit Card Payment Received' }, accountSuffixes }),
    ).toBe(true);
  });

  it('supports the older paired bank descriptions, without treating a receipt alone as evidence', () => {
    const a = { ...debit, note: 'Transfer to Credit Card TRF TO SHARES' };
    expect(hasTransferPairEvidence({ a, b: credit, accountSuffixes })).toBe(true);
    for (const note of ['Transfer to Venmo', 'Grocery Store', 'Transfer to Credit Card Shop']) {
      expect(hasTransferPairEvidence({ a: { ...debit, note }, b: credit, accountSuffixes })).toBe(false);
    }
  });

  it('rejects an unknown or conflicting card, an unrelated credit and reversed signs', () => {
    for (const suffixes of [new Map<string, string>(), new Map([['card', '4321']])]) {
      expect(hasTransferPairEvidence({ a: debit, b: credit, accountSuffixes: suffixes })).toBe(false);
    }
    expect(hasTransferPairEvidence({ a: debit, b: { ...credit, note: 'Merchant refund' }, accountSuffixes })).toBe(
      false,
    );
    expect(
      hasTransferPairEvidence({
        a: { ...debit, note: credit.note },
        b: { ...credit, note: debit.note },
        accountSuffixes,
      }),
    ).toBe(false);
  });
});
describe('positive evidence for neutral transfer matches', () => {
  it('does not turn a restaurant purchase or ATM cash deposit into a transfer merely because amounts match', () => {
    expect(hasExplicitTransferDescription('SMOKESHACK BBQ GLEN ROCK PA')).toBe(false);
    expect(hasExplicitTransferDescription('ATM Deposit (Cash)')).toBe(false);
    expect(hasExplicitTransferDescription('AplPay APPLE.COM/BILL')).toBe(false);
  });
  it('recognizes explicit owned funding and credit-card payment descriptions', () => {
    for (const note of [
      'Deposit from Safe Checking XXXXXXX8415',
      'Withdrawal to Car Fund XXXXXXX8078',
      'M1',
      'AMEX EPAYMENT',
      'MOBILE PAYMENT - THANK YOU',
      'Payment Thank You',
    ])
      expect(hasExplicitTransferDescription(note)).toBe(true);
  });
});
