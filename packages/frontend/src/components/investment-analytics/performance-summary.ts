import type { PayrollRange } from '@/pages/income-management/payroll/date-range';
import type { InvestmentAccountHistoryResponse } from '@bt/shared/types/investment-history';

function selectedIndex(h: InvestmentAccountHistoryResponse, range: PayrollRange) {
  // Never relabel returns calculated from another opening date as the current period.
  if (h.gainFrom && range.preset !== 'all' && h.gainFrom !== range.from) return -1;
  return h.dates.findLastIndex(
    (date, i) => date.slice(0, 10) >= range.from && date.slice(0, 10) <= range.through && h.periodGains?.[i] != null,
  );
}

export function selectedPerformanceSummary(h: InvestmentAccountHistoryResponse | undefined, range: PayrollRange) {
  if (!h?.dates) return null;
  const i = selectedIndex(h, range);
  if (i < 0) return null;
  const accounts = h.accounts ?? [];
  const gain = h.periodGains?.[i];
  const percent = h.periodReturnPercent?.[i];
  const partial = Boolean(
    h.pending ||
    accounts.some(
      (account) =>
        account.periodGains?.[i] == null ||
        (percent != null && account.periodReturnPercent?.[i] == null) ||
        account.full?.[i] === false,
    ),
  );
  return { gain, percent, partial, date: h.dates[i] };
}

/** Use the same closing observation for every portfolio so stale gains never win the ranking. */
export function comparisonPerformance(h: InvestmentAccountHistoryResponse | undefined, range: PayrollRange) {
  if (!h?.dates) return [];
  const i = selectedIndex(h, range);
  return h.accounts
    .map((account, index) => {
      const gain = account.periodGains?.[i];
      const percent = account.periodReturnPercent?.[i];
      const summary =
        gain == null
          ? null
          : { gain, percent, date: h.dates[i], partial: Boolean(account.pending || account.full?.[i] === false) };
      return { key: account.id, label: account.name, summary, index };
    })
    .sort((a, b) => {
      if (!a.summary || !b.summary) return Number(!!b.summary) - Number(!!a.summary);
      return Number(b.summary.gain) - Number(a.summary.gain);
    });
}
