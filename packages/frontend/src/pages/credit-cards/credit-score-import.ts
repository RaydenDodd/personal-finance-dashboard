import { CREDIT_SCORE_IMPORT_LIMIT, FICO_SCORE_MAX, FICO_SCORE_MIN } from '@bt/shared/types';
import { isValid, parseISO } from 'date-fns';

export function parseCreditScores({ input, today }: { input: string; today: string }) {
  const lines = input
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (/^date[,\s]+score$/i.test(lines[0] ?? '')) lines.shift();
  if (!lines.length) return { error: 'Enter at least one date and score.' };
  if (lines.length > CREDIT_SCORE_IMPORT_LIMIT) {
    return { error: `Enter up to ${CREDIT_SCORE_IMPORT_LIMIT.toLocaleString()} scores at a time.` };
  }

  const observations = [];
  for (const [index, line] of lines.entries()) {
    const [, date, scoreText] = /^(\d{4}-\d{2}-\d{2})\s*(?:,|\s)\s*(\d{3})$/.exec(line) ?? [];
    const score = Number(scoreText);
    if (!date || !isValid(parseISO(date)) || date > today || score < FICO_SCORE_MIN || score > FICO_SCORE_MAX) {
      return {
        error: `Entry ${index + 1} needs a valid date and a score from ${FICO_SCORE_MIN} to ${FICO_SCORE_MAX}.`,
      };
    }
    observations.push({ date, score });
  }
  return { observations };
}
