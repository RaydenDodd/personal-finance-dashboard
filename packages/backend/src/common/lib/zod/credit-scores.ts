import { CREDIT_SCORE_SOURCES, FICO_SCORE_MAX, FICO_SCORE_MIN } from '@bt/shared/types';
import { z } from 'zod';

export const creditScoreSourceSchema = z.enum(CREDIT_SCORE_SOURCES);
// A stable key lets two notices coexist on the same day and keeps the existing delete route.
const lenderSource = z.templateLiteral(['lender-', z.uuid()]);
export const creditScoreKeySchema = z.object({
  source: z.union([creditScoreSourceSchema, lenderSource]),
  date: z.iso.date(),
});
const ficoScore = z.object({
  source: creditScoreSourceSchema,
  date: z.iso.date(),
  score: z.number().int().min(FICO_SCORE_MIN).max(FICO_SCORE_MAX),
});

const label = z.string().trim().min(1).max(100);
const lenderScore = z
  .strictObject({
    source: lenderSource,
    date: z.iso.date(),
    score: z.number().int().min(1).max(999),
    issuer: label,
    model: label.optional(),
    bureau: label.optional(),
    scoreDate: z.iso.date().optional(),
  })
  .refine(({ date, scoreDate }) => !scoreDate || scoreDate <= date, {
    path: ['scoreDate'],
    message: 'The score date cannot be after the recording date.',
  });
export const creditScoreObservationSchema = z.union([ficoScore, lenderScore]);
