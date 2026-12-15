import Big from 'big.js';

import type { BrokerData } from '../broker-records/schema';
import { verifiedFunding } from './verified-funding';

// A plan activity export only quotes funds traded that day. Keep the last
// whole-account mark plus evidenced external flows in the partial series.
// Never emit a price, confirmed valuation, or extrapolated market return.
export function planHistoryEstimates(
  data: BrokerData,
  flows: { date: string; amount: string; description: string }[],
  dates: string[],
  today: string,
) {
  const partial = new Map<string, string>();
  if (data.broker !== 'alight' || !data.accountObservations?.length || !verifiedFunding(data, flows, today))
    return partial;
  const observations = data.accountObservations.toSorted((a, b) => a.date.localeCompare(b.date));
  const transfers = flows.toSorted((a, b) => a.date.localeCompare(b.date));
  let oi = 0,
    ti = 0;
  let anchor: string | undefined;
  let value = new Big(0);
  for (const day of dates) {
    while (oi < observations.length && observations[oi]!.date <= day) {
      const observation = observations[oi++]!;
      anchor = observation.date;
      value = new Big(observation.totalValue);
    }
    if (!anchor) continue;
    while (ti < transfers.length && transfers[ti]!.date <= day) {
      const flow = transfers[ti++]!;
      if (flow.date > anchor) value = value.plus(flow.amount);
    }
    if (day === anchor || value.lt(0) || Date.parse(day) - Date.parse(anchor) > 35 * 86400000) continue;
    if (
      day > data.fundingCoverage!.through &&
      transfers[ti - 1] &&
      transfers[ti - 1]!.date > data.fundingCoverage!.through
    )
      continue;
    partial.set(day, value.toString());
  }
  return partial;
}
