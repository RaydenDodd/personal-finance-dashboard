import { investmentPriceDate } from '@bt/shared/types/investment-market';
import Big from 'big.js';

import type { BrokerData } from '../broker-records/schema';
import { sourceQuantityEvidence } from './source-quantity-evidence';

export interface StatementEvidence {
  portfolioId: string;
  broker: BrokerData['broker'];
  snapshots: { asOf: string; cash: string }[];
  observations: { date: string; cash: string }[];
  sourceEvents: BrokerData['sourceEvents'];
  securities: { id: string; symbol: string | null; cusip: string | null }[];
  markers: string[];
}

// Load only the evidence used by the scoped daily valuation worker. In particular, match
// retained rows against its security identities, not unrelated same-symbol listings.
export const statementEvidenceSql = `
  SELECT b."portfolioId", b.data->>'broker' AS broker,
    ARRAY(SELECT jsonb_build_object('asOf',s->>'asOf','cash',s->>'cash')
      FROM jsonb_array_elements(b.data->'snapshots') s
      WHERE s->>'cash' IS NOT NULL AND s->>'currencyCode'=:currency ORDER BY s->>'asOf') AS snapshots,
    ARRAY(SELECT jsonb_build_object('date',o->>'date','cash',o->>'cash')
      FROM jsonb_array_elements(b.data->'accountObservations') o) AS observations,
    CASE WHEN b.data->>'broker'='robinhood' THEN b.data->'sourceEvents' END AS "sourceEvents",
    ARRAY(SELECT jsonb_build_object('id',s.id,'symbol',s.symbol,'cusip',s.cusip)
      FROM jsonb_array_elements(h.audit->'securities') a JOIN "Securities" s ON s.id=(a->>'id')::uuid
      WHERE b.data->>'broker'='robinhood') AS securities,
    ARRAY(SELECT t.name FROM "InvestmentTransactions" t WHERE t."portfolioId"=b."portfolioId"
      AND b.data->>'broker'='robinhood' AND t.name LIKE '%[broker-row:%') AS markers
  FROM "BrokerPortfolioData" b JOIN "InvestmentHistoryState" h ON h."portfolioId"=b."portfolioId"
  WHERE b."portfolioId" IN (:ids) AND b.data->>'broker'<>'alight'`;

export type ReturnObservation = {
  date: string;
  knownValue: string | null;
  netFunding: string | null;
  coverage: { cash?: boolean };
};

/** Use one consistent basis across the chart. With intermittent cash statements, compare
 * invested securities to net buys, removing any separately disclosed statement cash.
 * Whole-account plan marks and complete cash histories use net external funding instead.
 */
export function accountReturnEvidence(
  rows: ReturnObservation[],
  trades: { date: string; flow: string }[],
  statement?: StatementEvidence,
) {
  const cash = new Map<string, string>();
  const flows = new Map(trades.map(({ date, flow }) => [date, new Big(flow)]));
  if (statement) {
    for (const snapshot of statement.snapshots) cash.set(investmentPriceDate(snapshot.asOf), snapshot.cash);
    for (const observation of statement.observations) cash.set(observation.date, observation.cash);
    if (statement.sourceEvents?.length) {
      const retained = sourceQuantityEvidence(
        statement.portfolioId,
        statement,
        statement.securities,
        statement.markers.map((description) => ({ description })),
      );
      for (const trade of retained.rows) {
        if (trade.category !== 'buy' && trade.category !== 'sell') continue;
        const date = investmentPriceDate(trade.date);
        const previous = flows.get(date) ?? new Big(0);
        flows.set(date, trade.category === 'buy' ? previous.plus(trade.refAmount) : previous.minus(trade.refAmount));
      }
    }
  }
  const invested = statement && flows.size > 0 && rows.some((r) => r.knownValue != null && !r.coverage.cash);
  const days = [...flows.keys()].sort();
  let index = 0;
  let capital: Big | null = null;
  return rows.map((row) => {
    const date = row.date;
    if (!invested) return { date, value: row.knownValue, funding: row.netFunding };
    const day = date.slice(0, 10);
    while (index < days.length && days[index]! <= day) {
      capital = (capital ?? new Big(0)).plus(flows.get(days[index++]!)!);
    }
    // Intraday replay contains securities only. The coverage flags are copied from that day's closing row.
    const balance = row.coverage.cash && date === day ? cash.get(day) : '0';
    return {
      date,
      value: row.knownValue == null || balance == null ? null : new Big(row.knownValue).minus(balance).toString(),
      funding: capital?.toString() ?? null,
    };
  });
}
