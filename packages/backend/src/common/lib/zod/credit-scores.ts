import { CREDIT_SCORE_SOURCES, FICO_SCORE_MAX, FICO_SCORE_MIN } from '@bt/shared/types';
import { z } from 'zod';

export const creditScoreSourceSchema = z.enum(CREDIT_SCORE_SOURCES);
export const creditScoreObservationSchema = z.object({
  source: creditScoreSourceSchema,
  date: z.iso.date(),
  score: z.number().int().min(FICO_SCORE_MIN).max(FICO_SCORE_MAX),
});
