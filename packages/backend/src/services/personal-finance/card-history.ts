import { ACCOUNT_CATEGORIES } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { connection } from '@models/index';
import { PRE_BOOKING_STATUSES } from '@services/bank-data-providers/utils/transaction-settlement';
import { QueryTypes } from 'sequelize';

import { FINANCE_AUTOMATION_CUTOFF } from './calculations';
import type { NativeIdentity, NativeValuation } from './native-history';

export type CardDay = { id: string; date: string; delta: string };

/** Read posted cash movements up to each card's first dated balance. Never write back estimates. */
export async function loadCardDays(userId: number, ids: string[]): Promise<CardDay[]> {
  if (!ids.length) return [];
  return connection.sequelize.query(
    `WITH anchors AS (
      SELECT "nativeAccountId" AS id, min(date) AS anchor
      FROM "PersonalFinanceSnapshots"
      WHERE "userId"=:userId AND "nativeAccountId" IN (:ids) AND date >= :cutoff AND verified
      GROUP BY 1
    )
    SELECT a.id, (t.time AT TIME ZONE 'UTC')::date::text AS date,
      SUM(CASE WHEN t."transactionType"='income' THEN t.amount ELSE -t.amount END)::text AS delta
    FROM anchors a JOIN real_transactions t ON t."accountId"=a.id
    WHERE t."userId"=:userId AND t.time < ((a.anchor + 1)::timestamp AT TIME ZONE 'UTC')
      AND COALESCE(t."externalData"->>'settlementStatus', t."externalData"->'rawTransaction'->>'status', '') NOT IN (:pending)
    GROUP BY 1,2 ORDER BY 1,2 DESC`,
    {
      replacements: { userId, ids, cutoff: FINANCE_AUTOMATION_CUTOFF, pending: [...PRE_BOOKING_STATUSES] },
      type: QueryTypes.SELECT,
      logging: false,
    },
  );
}

/** Return a dated estimate only inside a card's evidenced activity window. Never infer an
 * opening balance, or turn a broken reconciliation into a fictional cash asset. */
export function cardHistory(cards: NativeIdentity[], snapshots: NativeValuation[], days: CardDay[]) {
  return cards
    .filter((a) => a.accountCategory === ACCOUNT_CATEGORIES.creditCard)
    .map(({ id }) => {
      const marks = snapshots
        .filter((s) => s.nativeAccountId === id && s.date >= FINANCE_AUTOMATION_CUTOFF && s.verified !== false)
        .sort(
          (a, b) => a.date.localeCompare(b.date) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
        );
      const anchor = marks[0];
      const activity = days
        .filter((d) => d.id === id && anchor && d.date <= anchor.date)
        .sort((a, b) => b.date.localeCompare(a.date));
      const first = activity.at(-1)?.date;
      const balances = new Map<string, number>();
      let balance = Number(anchor?.balanceCents);
      for (const day of activity) {
        if (!Number.isSafeInteger(balance) || balance > 0) break;
        balances.set(day.date, balance);
        // Only USD cards enter this replay. Bank deltas are decimal dollars, snapshot balances use cents.
        balance -= Money.fromDecimal(day.delta).toCents();
      }
      return {
        id,
        first,
        estimate(date: string) {
          if (!anchor || !first || date < first || date >= anchor.date) return undefined;
          const day = activity.find((d) => d.date <= date);
          return day && balances.get(day.date);
        },
      };
    });
}
