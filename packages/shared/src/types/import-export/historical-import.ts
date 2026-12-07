export const CASH_REWARD_ISSUERS = [
  'Navy Federal Credit Union',
  'American Express',
  'Wells Fargo',
  'Discover',
] as const;

/** Evidence retained on the canonical transaction, alongside existing importDetails. */
export interface HistoricalTransactionSource {
  key: string;
  fileName: string;
  fileHash: string;
  sheet: string;
  row: number;
  institution: string;
  accountHint?: string;
  bankId?: string;
  category?: string;
  transactionDate: string;
  postedDate?: string;
  /** Evidence only. This must never be applied to Accounts or Balances. */
  balanceCents?: number;
  /** Cash earned or reversed, as reported by the issuer. Redemptions are recorded separately. */
  cashRewardCents?: number;
  cashRewardRateBps?: number;
  /** Points shown on the individual issuer activity line. Statement bonuses may post separately. */
  issuerActivityPoints?: number;
  rewardActivityDate?: string;
  isRewardRedemption?: true;
}

export interface HistoricalTransactionRow {
  accountId: string;
  date: string;
  postedDate?: string;
  signedAmountCents: number;
  description: string;
  /** Normalized source merchant; the original description remains unchanged. */
  merchantName?: string;
  /** An already matched, existing owner payee. */
  payeeId?: string;
  source: HistoricalTransactionSource;
  /** A verified reward observation can only attach to this existing transaction. */
  existingTransactionId?: string;
  categoryId?: string;
  mcc?: string;
  /** Explicitly recognized one-sided internal movement; never creates another leg. */
  isTransfer?: boolean;
  /** Use the existing refund ledger. A missing original stays explicitly unlinked. */
  isRefund?: boolean;
  refundForTransactionId?: string;
  refundForSourceKey?: string;
  /** Explicit source/account/classification uncertainty: preserve it in the preview, never insert. */
  reviewReason?: string;
}

export interface HistoricalMatchCandidate {
  id: string;
  accountId: string;
  date: string;
  postedDate?: string;
  signedAmountCents: number;
  description: string;
  originalId?: string | null;
  isPending?: boolean;
  sources?: HistoricalTransactionSource[];
}

export interface HistoricalRowDecision {
  rowIndex: number;
  action: 'new' | 'existing' | 'source-duplicate' | 'review';
  reason: string;
  transactionId?: string;
  candidateIds?: string[];
}
