import { easternDate } from '@bt/shared/types/investment-market';
import { Money } from '@common/types/money';
import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { ValidationError } from '@js/errors';
import { connection } from '@models/connection';
import BrokerPortfolioData from '@models/investments/broker-portfolio-data.model';
import Holdings from '@models/investments/holdings.model';
import PortfolioTransfers from '@models/investments/portfolio-transfers.model';
import Portfolios from '@models/investments/portfolios.model';
import Securities from '@models/investments/securities.model';
import SecurityPricing from '@models/investments/security-pricing.model';
import * as UsersCurrencies from '@models/users-currencies.model';
import { withTransaction } from '@services/common/with-transaction';
import { recalculateHolding } from '@services/investments/holdings/recalculation.service';
import { isDeepStrictEqual } from 'node:util';
import { Op } from 'sequelize';

import { nativeExternalFlow } from '../analytics/native-transfer';
import { verifiedFunding } from '../analytics/verified-funding';
import { planFundIdentity } from '../plan-fund';
import { BrokerData, brokerDataSchema, latestSnapshot } from './schema';

export const getBrokerData = async ({ userId, portfolioId }: { userId: number; portfolioId: string }) => {
  await findOrThrowNotFound({
    query: Portfolios.findOne({ where: { id: portfolioId, userId } }),
    message: 'Portfolio not found',
  });
  return (await BrokerPortfolioData.findByPk(portfolioId))?.data ?? null;
};

// An observation is not a cash flow or a trade. Keep it in a separate audit record.
export const saveBrokerData = withTransaction(
  async ({ userId, portfolioId, data }: { userId: number; portfolioId: string; data: BrokerData }) => {
    data = brokerDataSchema.parse(data);
    const portfolio = await findOrThrowNotFound({
      query: Portfolios.findOne({ where: { id: portfolioId, userId } }),
      message: 'Portfolio not found',
    });
    const currency = await UsersCurrencies.getCurrency({ userId, isDefaultCurrency: true });
    if (currency?.currency.code !== 'USD')
      throw new ValidationError({ message: 'USD broker records require a USD base currency.' });
    await connection.sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:key))', {
      replacements: { key: `broker-data:${portfolioId}` },
    });
    if (portfolio.isEnabled)
      throw new ValidationError({ message: 'Broker mirror portfolios must be excluded from net worth before import.' });
    const previous = await BrokerPortfolioData.findByPk(portfolioId, { lock: true });
    if (previous && (previous.data.broker !== data.broker || previous.data.accountKey !== data.accountKey))
      throw new ValidationError({ message: 'Broker account mapping cannot be changed by an import.' });
    if (data.planNavs) {
      if (data.broker !== 'alight' || portfolio.portfolioType !== 'retirement' || !data.documents.length)
        throw new ValidationError({ message: 'Plan NAVs require a documented Alight retirement mirror.' });
      for (const { code, prices } of data.planNavs) {
        const identity = planFundIdentity(portfolioId, code);
        const [security] = await Securities.findOrCreate({
          where: { symbol: identity.symbol, currencyCode: 'USD' },
          defaults: identity,
        });
        if (security.providerSymbol !== identity.providerSymbol || security.assetClass !== identity.assetClass)
          throw new ValidationError({ message: 'Plan identity conflict.' });
        const prior = await SecurityPricing.findAll({
          where: { securityId: security.id, date: { [Op.in]: prices.map((p) => new Date(p.date)) } },
        });
        const known = new Map(prior.map((p) => [p.date.toISOString().slice(0, 10), p.priceClose.toDecimalString(10)]));
        const additions: Pick<SecurityPricing, 'securityId' | 'date' | 'priceClose' | 'source'>[] = [];
        for (const { date, nav } of prices) {
          const priceClose = Money.fromDecimal(nav);
          if (date > easternDate() || (known.has(date) && known.get(date) !== priceClose.toDecimalString(10)))
            throw new ValidationError({ message: 'Future or conflicting plan NAV.' });
          if (!known.has(date))
            additions.push({ securityId: security.id, date: new Date(date), priceClose, source: 'plan-nav' });
        }
        if (additions.length) await SecurityPricing.bulkCreate(additions);
        await Holdings.findOrCreate({
          where: { portfolioId, securityId: security.id },
          defaults: {
            currencyCode: 'USD',
            quantity: Money.zero(),
            costBasis: Money.zero(),
            refCostBasis: Money.zero(),
            excluded: false,
          },
        });
      }
      delete data.planNavs;
    }
    for (const s of data.snapshots) {
      const old = previous?.data.snapshots.find((p) => p.id === s.id);
      if (old && !isDeepStrictEqual(old, s))
        throw new ValidationError({
          message: 'Existing source observation is immutable. Supply a new revision identifier.',
        });
    }
    for (const observation of data.accountObservations ?? []) {
      const old = previous?.data.accountObservations?.find((v) => v.id === observation.id);
      if (old && !isDeepStrictEqual(old, observation))
        throw new ValidationError({
          message: 'Existing account observation is immutable. Supply a new revision identifier.',
        });
    }
    const merged: BrokerData = {
      ...data,
      fundingCoverage: data.fundingCoverage ?? previous?.data.fundingCoverage,
      accountObservations: [
        ...new Map(
          [...(previous?.data.accountObservations ?? []), ...(data.accountObservations ?? [])].map((v) => [v.id, v]),
        ).values(),
      ].toSorted((a, b) => a.date.localeCompare(b.date)),
      snapshots: [
        ...new Map([...(previous?.data.snapshots ?? []), ...data.snapshots].map((s) => [s.id, s])).values(),
      ].toSorted((a, b) => a.asOf.localeCompare(b.asOf)),
      documents: [
        ...new Map([...(previous?.data.documents ?? []), ...data.documents].map((s) => [s.sha256, s])).values(),
      ],
      taxReports: [
        ...new Map([...(previous?.data.taxReports ?? []), ...data.taxReports].map((s) => [s.year, s])).values(),
      ],
      review: [...new Set([...(previous?.data.review ?? []), ...data.review])],
      sourceEvents: [
        ...new Map(
          [...(previous?.data.sourceEvents ?? []), ...data.sourceEvents].map((s) => [
            String(s.sourceRowId ?? s.id ?? JSON.stringify(s)),
            s,
          ]),
        ).values(),
      ],
    };
    if (data.fundingCoverage) {
      const rows = (await PortfolioTransfers.findAll({ where: { userId }, order: [['date', 'ASC']] }))
        .filter((t) => (t.toPortfolioId === portfolioId || t.fromPortfolioId === portfolioId) && !t.isAdjustment)
        .map((t) => ({
          date: t.date,
          amount: nativeExternalFlow(t, new Set([portfolioId])),
          description: t.description ?? '',
        }));
      if (!verifiedFunding(merged, rows, easternDate()))
        throw new ValidationError({
          message:
            'Funding coverage must match every imported external source reference and its net contribution control.',
        });
    }
    for (const snapshot of data.snapshots)
      for (const p of snapshot.positions) {
        const security = await Securities.findByPk(p.securityId);
        if (!security || security.currencyCode !== snapshot.currencyCode || security.symbol !== p.symbol)
          throw new ValidationError({ message: 'Snapshot security identity or currency mismatch.' });
        await Holdings.findOrCreate({
          where: { portfolioId, securityId: p.securityId },
          defaults: {
            currencyCode: snapshot.currencyCode,
            quantity: Money.zero(),
            costBasis: Money.zero(),
            refCostBasis: Money.zero(),
            excluded: false,
          },
        });
      }
    await BrokerPortfolioData.upsert({ portfolioId, data: merged });
    for (const h of await Holdings.findAll({ where: { portfolioId } }))
      await recalculateHolding({ portfolioId, securityId: h.securityId });
    return {
      snapshots: merged.snapshots.length,
      documents: merged.documents.length,
      latestAsOf: latestSnapshot(merged)?.asOf,
    };
  },
);
