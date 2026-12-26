import { investmentPriceDate, usEquityObservationAllowed } from '@bt/shared/types/investment-market';
import { connection } from '@models/connection';
import Securities from '@models/investments/securities.model';
import SecurityPricing from '@models/investments/security-pricing.model';
import { withTransaction } from '@services/common/with-transaction';
import { visibleSecurityWhere } from '@services/investments/securities/visible-security';
import { Op, WhereOptions } from 'sequelize';

import { usesUsEquitySession } from './regular-session';

interface PriceQueryOptions {
  /** Prices of other users' custom securities are left out. */
  userId: number;
  securityId?: string;
  from?: Date;
  to?: Date;
  daily?: boolean;
}

/** Raw SQL for `DISTINCT ON`: the last price row of each UTC day, which Sequelize's query builder can't express. */
const getDailyPrices = ({ userId, securityId, from, to }: PriceQueryOptions): Promise<SecurityPricing[]> =>
  connection.sequelize.query(
    `SELECT DISTINCT ON ("securityId", ("date" AT TIME ZONE 'UTC')::date) *
     FROM "SecurityPricings"
     WHERE (:securityId IS NULL OR "securityId" = :securityId)
       AND "securityId" NOT IN (
         SELECT "id" FROM "Securities" WHERE "ownerUserId" IS NOT NULL AND "ownerUserId" <> :userId
       )
       AND (:from IS NULL OR "date" >= :from)
       AND (:to IS NULL OR "date" <= :to)
     ORDER BY "securityId", ("date" AT TIME ZONE 'UTC')::date, "date" DESC`,
    {
      model: SecurityPricing,
      mapToModel: true,
      replacements: { userId, securityId: securityId ?? null, from: from ?? null, to: to ?? null },
    },
  );

/**
 * Fetches security prices based on a flexible set of query options.
 * @param options - The query options including securityId and date ranges.
 */
const getPricesImpl = async (options: PriceQueryOptions) => {
  if (options.daily) return getDailyPrices(options);

  const where: WhereOptions<SecurityPricing> = {};

  if (options.securityId) {
    where.securityId = options.securityId;
  }

  if (options.from || options.to) {
    where.date = {};
    if (options.from) {
      where.date[Op.gte] = options.from;
    }
    if (options.to) {
      where.date[Op.lte] = options.to;
    }
  }

  const storedRows = await SecurityPricing.findAll({
    where,
    include: [
      { model: Securities, attributes: [], where: visibleSecurityWhere({ userId: options.userId }), required: true },
    ],
    order: [['date', 'ASC']],
  });
  const securities = await Securities.findAll({
    where: {
      ...visibleSecurityWhere({ userId: options.userId }),
      ...(options.securityId ? { id: options.securityId } : {}),
    },
  });
  const usSessionIds = new Set(securities.filter(usesUsEquitySession).map((s) => String(s.id)));
  const rows = storedRows.filter(
    (p) =>
      p.source !== 'yahoo' ||
      !p.priceAsOf ||
      !!p.previousClose ||
      !usSessionIds.has(p.securityId) ||
      usEquityObservationAllowed(p.priceAsOf),
  );
  const factors = new Map<string, number>();
  const intradayCounts = new Map<string, number>();
  for (const p of rows)
    if (p.unadjustedClose != null && p.priceAsOf) {
      const key = `${p.securityId}:${investmentPriceDate(p.priceAsOf, false)}`;
      intradayCounts.set(key, (intradayCounts.get(key) ?? 0) + 1);
    }
  for (const p of rows)
    if (p.unadjustedClose?.toBig().gt(0) && !p.priceAsOf)
      factors.set(
        `${p.securityId}:${investmentPriceDate(p.date)}`,
        p.priceClose.toBig().div(p.unadjustedClose.toBig()).toNumber(),
      );
  return rows.map((p) => {
    const key = `${p.securityId}:${investmentPriceDate(p.priceAsOf ?? p.date, p.priceAsOf ? false : undefined)}`;
    const factor = factors.get(key);
    const graphPriceClose =
      p.unadjustedClose && factor !== undefined
        ? p.unadjustedClose.toBig().times(factor).toString()
        : p.source === 'yahoo' &&
            !p.previousClose &&
            p.unadjustedClose == null &&
            ((factor !== undefined && factor !== 1) || (intradayCounts.get(key) ?? 0) > 2)
          ? null
          : p.priceClose.toDecimalString(18);
    return { ...p.toJSON(), graphPriceClose };
  });
};

export const getPrices = withTransaction(getPricesImpl);
