import { describe, expect, it } from 'vitest';

import { parseCreditScores } from './credit-score-import';

const parse = (input: string) => parseCreditScores({ input, today: '2026-12-05' });

describe('importing dated FICO scores', () => {
  it('accepts a batch with an optional header and pasted spreadsheet rows', () => {
    expect(parse('Date,Score\r\n2026-02-01,730\r\n\r\n2026-12-05\t750')).toEqual({
      observations: [
        { date: '2026-02-01', score: 730 },
        { date: '2026-12-05', score: 750 },
      ],
    });
  });

  it('recognizes the Amex export and preserves its source and observation dates', () => {
    const input = [
      'date,score,point_change,model,bureau,provider',
      '2024-09-26,721,,FICO 8,Experian,American Express',
      '2026-12-05,752,31,FICO 8,Experian,American Express',
    ].join('\n');
    expect(parse(input)).toEqual({
      observations: [
        { date: '2024-09-26', score: 721 },
        { date: '2026-12-05', score: 752 },
      ],
      source: 'amex',
    });
    expect(parse(input.replace('FICO 8', 'VantageScore 3.0'))).toHaveProperty('error');
  });

  it.each(['2026-02-29,710', '2026-12-06,710', '2026-03-01,851', '2026-03-01,299', '711'])(
    'rejects invalid input %s',
    (input) => {
      expect(parse(input)).toHaveProperty('error');
      expect(parse(input)).not.toHaveProperty('observations');
    },
  );
});
