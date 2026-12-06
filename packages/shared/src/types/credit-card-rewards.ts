/** A user-specific change to how the wallet values one card's rewards. */
export const CREDIT_CARD_POINT_REDEMPTIONS = ['statement-credit', 'bank-deposit'] as const;

export interface CreditCardPointValuation {
  accountId: string;
  /** First purchase date using the new method, in YYYY-MM-DD. */
  effectiveFrom: string;
  beforeMethod: (typeof CREDIT_CARD_POINT_REDEMPTIONS)[number];
  afterMethod: (typeof CREDIT_CARD_POINT_REDEMPTIONS)[number];
}

export const CREDIT_CARD_REWARD_CATEGORIES = [
  'groceries',
  'gas',
  'onlineRetail',
  'dining',
  'transit',
  'rideshare',
  'airlines',
  'departmentStores',
  'amazon',
  'target',
  'walmart',
  'charging',
  'thrift',
  'fitness',
  'selfCare',
  'recreation',
  'entertainment',
  'pets',
  'garden',
  'wholesale',
  'streaming',
  'homeImprovement',
  'pharmacy',
  'utilities',
] as const;

export type CreditCardRewardCategory = (typeof CREDIT_CARD_REWARD_CATEGORIES)[number];

/** Use the full issuer descriptor so that a store and its website can earn differently. */
export const normalizeRewardMerchant = (descriptor: string) =>
  descriptor.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');

export interface CreditCardRewardMerchant {
  descriptor: string;
  category: CreditCardRewardCategory;
}

export interface CreditCardRewardMerchantRules {
  accountId: string;
  merchants: CreditCardRewardMerchant[];
}

export interface CreditCardIssuerBonus {
  accountId: string;
  sourceId: string;
  date: string;
  description: string;
  rewardCents: number;
}
