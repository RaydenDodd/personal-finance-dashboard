import { ACCOUNT_CATEGORIES } from '@bt/shared/types';

// Exact descriptions used by the funding calendar's narrow brokerage-payment fallback.
// A matching bank payment is not evidence of a particular portfolio or executed trade.
export const BROKERAGE_PAYMENT_DESCRIPTIONS = [
  'm1',
  'm1 finance',
  'public',
  'public.com',
  'robinhood',
  'robinhood financial',
  'robinhood securities',
];

export const SPENDABLE_ACCOUNT_CATEGORIES = [
  ACCOUNT_CATEGORIES.general,
  ACCOUNT_CATEGORIES.currentAccount,
  ACCOUNT_CATEGORIES.cash,
];

export const isRecognizedBrokeragePayment = (note: string) =>
  BROKERAGE_PAYMENT_DESCRIPTIONS.includes(note.trim().toLowerCase());
