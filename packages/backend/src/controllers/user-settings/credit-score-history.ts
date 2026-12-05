import { CREDIT_SCORE_IMPORT_LIMIT } from '@bt/shared/types';
import { creditScoreObservationSchema } from '@common/lib/zod/credit-scores';
import { createController } from '@controllers/helpers/controller-factory';
import {
  getCreditScoreHistory,
  removeCreditScoreObservation,
  saveCreditScoreHistory,
} from '@services/user-settings/credit-score-history';
import { z } from 'zod';

const observationKey = creditScoreObservationSchema.pick({ source: true, date: true });

export const listCreditScores = createController(z.object({}), async ({ user, res }) => {
  res.set('Cache-Control', 'no-store');
  return { data: await getCreditScoreHistory({ userId: user.id }) };
});

export const addCreditScores = createController(
  z.object({
    body: z.object({ observations: z.array(creditScoreObservationSchema).min(1).max(CREDIT_SCORE_IMPORT_LIMIT) }),
  }),
  async ({ user, body }) => ({
    data: await saveCreditScoreHistory({ userId: user.id, observations: body.observations }),
  }),
);

export const deleteCreditScore = createController(z.object({ params: observationKey }), async ({ user, params }) => ({
  data: await removeCreditScoreObservation({ userId: user.id, entry: params }),
}));
