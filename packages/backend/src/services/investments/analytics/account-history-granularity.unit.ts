import { describe, expect, it } from '@jest/globals';

import { shouldUseIntradayHistory } from './account-history-granularity';

describe('shouldUseIntradayHistory', () => {
  it('honors the requested chart granularity over a short month-to-date range', () => {
    expect(shouldUseIntradayHistory({ override: false, shortFrom: '2026-12-01', today: '2026-12-05' })).toBe(false);
    expect(shouldUseIntradayHistory({ override: true, shortFrom: '2026-12-01', today: '2026-12-05' })).toBe(true);
  });

  it('retains automatic intraday sampling for short ranges without an override', () => {
    expect(shouldUseIntradayHistory({ shortFrom: '2026-12-01', today: '2026-12-05' })).toBe(true);
    expect(shouldUseIntradayHistory({ shortFrom: '2026-11-01', today: '2026-12-05' })).toBe(false);
  });
});
