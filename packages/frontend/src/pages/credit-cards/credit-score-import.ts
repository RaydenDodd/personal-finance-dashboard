import { CREDIT_SCORE_IMPORT_LIMIT, FICO_SCORE_MAX, FICO_SCORE_MIN } from '@bt/shared/types';
import { isValid, parseISO } from 'date-fns';
import Papa from 'papaparse';

const AMEX_HEADER = 'date,score,point_change,model,bureau,provider';

export function parseCreditScores({ input, today }: { input: string; today: string }) {
  const lines = input
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const amex = lines[0]?.toLowerCase() === AMEX_HEADER;
  const amexRows = amex ? Papa.parse<string[]>(lines.slice(1).join('\n')) : undefined;
  if (amexRows?.errors.length) return { error: 'Could not read the Amex score export.' };
  if (amex || /^date[,\s]+score$/i.test(lines[0] ?? '')) lines.shift();
  if (!lines.length) return { error: 'Enter at least one date and score.' };
  if (lines.length > CREDIT_SCORE_IMPORT_LIMIT) {
    return { error: `Enter up to ${CREDIT_SCORE_IMPORT_LIMIT.toLocaleString()} scores at a time.` };
  }

  const observations = [];
  for (const [index, line] of lines.entries()) {
    const row = amexRows?.data[index];
    if (amex && (row?.length !== 6 || row[3] !== 'FICO 8' || row[4] !== 'Experian' || row[5] !== 'American Express')) {
      return { error: `Entry ${index + 1} must be an Amex Experian FICO Score 8 observation.` };
    }
    const [, date, scoreText] =
      /^(\d{4}-\d{2}-\d{2})\s*(?:,|\s)\s*(\d{3})$/.exec(row ? row.slice(0, 2).join(',') : line) ?? [];
    const score = Number(scoreText);
    if (!date || !isValid(parseISO(date)) || date > today || score < FICO_SCORE_MIN || score > FICO_SCORE_MAX) {
      return {
        error: `Entry ${index + 1} needs a valid date and a score from ${FICO_SCORE_MIN} to ${FICO_SCORE_MAX}.`,
      };
    }
    observations.push({ date, score });
  }
  return amex ? { observations, source: 'amex' as const } : { observations };
}
