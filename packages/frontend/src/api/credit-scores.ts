import { api } from '@/api/_api';
import type { CreditScoreObservation } from '@bt/shared/types';

export const loadCreditScores = (): Promise<CreditScoreObservation[]> => api.get('/user/credit-scores');

export const addCreditScores = (observations: CreditScoreObservation[]): Promise<CreditScoreObservation[]> =>
  api.post('/user/credit-scores', { observations });

export const deleteCreditScore = ({ source, date }: CreditScoreObservation): Promise<CreditScoreObservation[]> =>
  api.delete(`/user/credit-scores/${source}/${date}`);
