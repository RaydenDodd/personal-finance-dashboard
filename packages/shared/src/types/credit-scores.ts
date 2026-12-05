export const CREDIT_SCORE_SOURCES = ['creditwise', 'amex', 'wells-fargo'] as const;
export type CreditScoreSource = (typeof CREDIT_SCORE_SOURCES)[number];

export const FICO_SCORE_MIN = 300;
export const FICO_SCORE_MAX = 850;
export const CREDIT_SCORE_IMPORT_LIMIT = 1000;
export const CREDIT_SCORE_HISTORY_LIMIT = 10000;

export interface CreditScoreObservation {
  source: CreditScoreSource;
  date: string;
  score: number;
}
