/** A user-specific change to how the wallet values one card's rewards. */
export const CREDIT_CARD_POINT_REDEMPTIONS = ['statement-credit', 'bank-deposit'] as const;

export interface CreditCardPointValuation {
  accountId: string;
  /** First purchase date using the new method, in YYYY-MM-DD. */
  effectiveFrom: string;
  beforeMethod: (typeof CREDIT_CARD_POINT_REDEMPTIONS)[number];
  afterMethod: (typeof CREDIT_CARD_POINT_REDEMPTIONS)[number];
}
