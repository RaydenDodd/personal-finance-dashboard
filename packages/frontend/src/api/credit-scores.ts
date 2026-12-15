import { api } from '@/api/_api';
import type { CreditScoreEntry } from '@bt/shared/types';

export const loadCreditScores = (): Promise<CreditScoreEntry[]> => api.get('/user/credit-scores');

export const addCreditScores = (observations: CreditScoreEntry[]): Promise<CreditScoreEntry[]> =>
  api.post('/user/credit-scores', { observations });

export const deleteCreditScore = ({ source, date }: CreditScoreEntry): Promise<CreditScoreEntry[]> =>
  api.delete(`/user/credit-scores/${source}/${date}`);
