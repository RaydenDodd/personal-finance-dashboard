import { purchaseCategories, type PurchaseCategory } from '@bt/shared/credit-cards/card-catalog';
import { computeCreditUsed, getCreditBalanceMode } from '@bt/shared/credit-cards/credit-balance';
import {
  type RewardTransaction,
  type TransactionReward,
  categoryLabel,
  displayedRewardRate,
  estimatePurchase,
  getPointRedemption,
  getRewardCapProgress,
  isOwnedCreditCard,
  summarizeRewards,
} from '@bt/shared/credit-cards/rewards';
import { resolveRewardCard } from '@bt/shared/credit-cards/wallet';
import {
  ACCOUNT_STATUSES,
  CREDIT_SCORE_SOURCES,
  type CreditScoreEntry,
  type RecordId,
  SORT_DIRECTIONS,
  TRANSACTION_TYPES,
} from '@bt/shared/types';
import { ValidationError } from '@js/errors';
import { serializeAccounts } from '@root/serializers/accounts.serializer';
import { serializeTransactions } from '@root/serializers/transactions.serializer';
import { getAccounts } from '@services/accounts.service';
import { getCategories } from '@services/categories.service';
import { getTransactions } from '@services/transactions/get-transactions';
import { getCreditScoreHistory } from '@services/user-settings/credit-score-history';
import { getUserSettings } from '@services/user-settings/get-user-settings';
import {
  addDays,
  addMonths,
  differenceInCalendarDays,
  endOfQuarter,
  endOfYear,
  format,
  parseISO,
  subDays,
} from 'date-fns';

const PAGE_SIZE = 500;
const MAX_ROWS = 10 * PAGE_SIZE;
const rewardCategories = [...(Object.keys(purchaseCategories) as PurchaseCategory[]), 'other' as const];
const yearStart = (date: string) => `${date.slice(0, 4)}-01-01`;
const roundedCash = (amount: number) => Number(amount.toFixed(2));
type RatedPurchase = {
  row: RewardTransaction;
  date: string;
  reward: TransactionReward | Pick<TransactionReward, 'cashBack' | 'rate' | 'verified'>;
};

async function loadPurchases({
  userId,
  accountIds,
  from,
  through,
  localDate,
}: {
  userId: number;
  accountIds: string[];
  from: string;
  through: string;
  localDate: (date: Date) => string;
}) {
  if (!accountIds.length) return [];

  // Include enough time on either side for the requested zone, then filter on its calendar dates.
  const startDate = subDays(parseISO(`${from}T00:00:00Z`), 1).toISOString();
  const endDate = addDays(parseISO(`${through}T23:59:59.999Z`), 1).toISOString();
  const transactions: RewardTransaction[] = [];
  for (let offset = 0; offset <= MAX_ROWS; offset += PAGE_SIZE) {
    const page = await getTransactions({
      userId,
      accountIds,
      startDate,
      endDate,
      from: offset,
      limit: offset === MAX_ROWS ? 1 : PAGE_SIZE,
      order: SORT_DIRECTIONS.asc,
      isPlanned: false,
      includeRefundedAmount: true,
      excludeTransfer: true,
      excludeBalanceAdjustments: true,
    });
    if (offset === MAX_ROWS && page.length) {
      throw new ValidationError({ message: 'Too many card transactions for a complete rewards report.' });
    }
    for (const row of serializeTransactions(page)) {
      const date = localDate(row.time);
      if (date < from || date > through) continue;
      // Card estimates and issuer rewards are both in USD, independent of the reporting currency.
      transactions.push({
        ...row,
        id: row.id as RecordId,
        refAmount: row.amount,
        splits: row.splits?.map((split) => ({ ...split, refAmount: split.amount })),
      });
    }
    if (page.length < PAGE_SIZE) break;
  }
  return transactions;
}

export async function getCreditCardRewards({
  userId,
  from,
  through,
  timeZone = 'UTC',
  purchaseAmount = 100,
  transactionLimit = 0,
  transactionOffset = 0,
  transactionAccountId,
  includeCreditScores = false,
}: {
  userId: number;
  from?: string;
  through?: string;
  timeZone?: string;
  purchaseAmount?: number;
  transactionLimit?: number;
  transactionOffset?: number;
  transactionAccountId?: string;
  includeCreditScores?: boolean;
}) {
  let dateFormat: Intl.DateTimeFormat;
  try {
    dateFormat = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  } catch {
    throw new ValidationError({ message: 'Use an IANA time zone such as America/New_York.' });
  }
  const localDate = (date: Date) => dateFormat.format(date);
  const now = new Date();
  const today = localDate(now);
  const end = through ?? today;
  const start = from ?? yearStart(end);
  const days = differenceInCalendarDays(parseISO(end), parseISO(start));
  if (!Number.isFinite(days) || days < 0 || days > 365 || end > today) {
    throw new ValidationError({ message: 'Choose an ordered range of at most 366 days through today.' });
  }

  const [accounts, categories, settings, scores] = await Promise.all([
    getAccounts({ userId }),
    getCategories({ userId }),
    getUserSettings({ userId }),
    includeCreditScores ? getCreditScoreHistory({ userId }) : undefined,
  ]);
  const cards = serializeAccounts(
    accounts.filter((account) => account.status === ACCOUNT_STATUSES.active && isOwnedCreditCard({ account, userId })),
  ).map((account) => ({ ...resolveRewardCard({ account, settings }), account }));
  const eligible = cards.filter(({ account }) => account.currencyCode === 'USD' && !account.excludeFromStats);
  const accountIds = eligible.map(({ id }) => id);
  const categoriesById = new Map<string, string>(categories.map(({ id, name }) => [id, name]));
  const currentYear = yearStart(today);
  const needsSeparateYear = end < currentYear;
  const transactions = await loadPurchases({
    userId,
    accountIds,
    from: yearStart(start),
    through: needsSeparateYear ? end : today,
    localDate,
  });
  const sharedInput = { cards: eligible, categoryName: (id: string) => categoriesById.get(id), localDate };
  const report = summarizeRewards({
    ...sharedInput,
    transactions,
    from: start,
    to: end,
    includeSpendBreakdown: true,
    includeTransactionRewards: transactionLimit > 0,
  });
  const current =
    end === today
      ? report
      : summarizeRewards({
          ...sharedInput,
          transactions: needsSeparateYear
            ? await loadPurchases({ userId, accountIds, from: currentYear, through: today, localDate })
            : transactions.filter(({ time }) => localDate(time) >= currentYear),
          from: today,
          to: today,
        });

  const coverage = rewardCategories
    .map((category) => {
      const offers = eligible
        .filter(({ rewardsModeled }) => rewardsModeled)
        .map((card) => {
          const reward = estimatePurchase({
            card,
            category,
            amount: purchaseAmount,
            date: today,
            time: now,
            usage: current.usage,
            foreign: false,
            prospective: true,
            localDate,
          });
          return {
            accountId: card.id,
            rateBeforeCaps: reward.potentialRate,
            rateToday: (reward.earned * 100) / purchaseAmount,
            bonusEligibleSpendToday: reward.bonusSpend,
            rewardCategory: reward.rule?.label ?? null,
          };
        });
      const spendInPeriod = report.rows.get(category)?.spend ?? 0;
      return {
        category,
        label: category === 'other' ? 'Everything else' : categoryLabel({ category }),
        spendInPeriod: roundedCash(spendInPeriod),
        bestBeforeCaps: offers.reduce<(typeof offers)[number] | null>(
          (best, offer) => (!best || offer.rateBeforeCaps > best.rateBeforeCaps ? offer : best),
          null,
        ),
        bestToday: offers.reduce<(typeof offers)[number] | null>(
          (best, offer) => (!best || offer.rateToday > best.rateToday ? offer : best),
          null,
        ),
      };
    })
    .sort((a, b) => b.spendInPeriod - a.spendInPeriod);

  const describeTotals = (row: {
    spend: number;
    earned: number;
    modeledSpend: number;
    verifiedSpend: number;
    verifiedEarned: number;
  }) => ({
    netSpend: roundedCash(row.spend),
    cashBack: roundedCash(row.earned),
    modeledSpend: roundedCash(row.modeledSpend),
    issuerVerifiedSpend: roundedCash(row.verifiedSpend),
    issuerVerifiedCashBack: roundedCash(row.verifiedEarned),
    estimatedCashBack: roundedCash(row.earned - row.verifiedEarned),
    averageRate: row.modeledSpend ? (row.earned * 100) / row.modeledSpend : null,
  });
  const creditCards = cards.map((card) => {
    const { account, product } = card;
    const balanceMode = getCreditBalanceMode({
      account,
      includeCreditLimit: Boolean(settings.includeCreditLimitInStats),
    });
    const used = computeCreditUsed({
      ...balanceMode,
      balance: account.currentBalance,
      creditLimit: account.creditLimit,
    });
    const totals = report.byCard.get(card.id);
    const redemption = getPointRedemption({ card, date: today });
    const pointValue = redemption?.centsPerPoint ?? 1;
    const ruleUsage = (rule: NonNullable<typeof product>['rules'][number]) =>
      getRewardCapProgress({
        card,
        rule,
        from: parseISO(today),
        to: parseISO(today),
        usage: current.usage,
        capSpending: current.capSpending,
        localDate,
      }).map(({ label, period, cap, used, remaining, confirmedReached }) => ({
        label,
        from: format(period.from, 'yyyy-MM-dd'),
        through: format(
          rule.quarter || rule.quarterlyCap ? endOfQuarter(period.to) : endOfYear(period.to),
          'yyyy-MM-dd',
        ),
        cap,
        used,
        remaining,
        confirmedReached,
      }));
    return {
      accountId: card.id,
      accountName: account.name,
      currency: account.currencyCode,
      currentBalance: account.currentBalance,
      creditLimit: account.creditLimit > 0 ? account.creditLimit : null,
      creditUsed: roundedCash(used),
      availableCredit: account.creditLimit > 0 ? roundedCash(Math.max(account.creditLimit - used, 0)) : null,
      utilizationPercent: account.creditLimit > 0 ? (used * 100) / account.creditLimit : null,
      excludedFromReports: account.excludeFromStats,
      rewardsModeled: card.rewardsModeled,
      product: product
        ? {
            name: product.name,
            source: product.source,
            benefits: product.benefits,
            foreignTransactionFeePercent: product.foreignFee,
            baseEarnRate: product.baseRate,
            baseCashBackEquivalentPercent: product.baseRate * pointValue,
            redemption,
            redemptions: product.redemptions,
            rewardCategories: product.rules
              .filter(
                ({ quarter }) =>
                  !quarter ||
                  (quarter <= today && today < format(addMonths(parseISO(`${quarter}-01`), 3), 'yyyy-MM-dd')),
              )
              .map((rule) => ({
                ...rule,
                cashBackEquivalentPercent: rule.rate * pointValue,
                currentCap: card.rewardsModeled && rule.cap ? (ruleUsage(rule)[0] ?? null) : null,
              })),
          }
        : null,
      issuerPoints: card.pointReport
        ? {
            portal: card.pointReport.portal,
            latestStatement: [...card.pointReport.statements].sort((a, b) => b.through.localeCompare(a.through))[0],
          }
        : null,
      period: totals
        ? {
            netSpend: roundedCash([...totals.categories.values()].reduce((total, row) => total + row.spend, 0)),
            totalRewards: roundedCash(totals.earned),
            issuerStatementPoints: totals.issuerStatementPoints,
            issuerStatementPointsValue: roundedCash(totals.issuerStatementPointsValue),
            estimatedPurchaseCashBack: roundedCash(totals.estimatedPurchaseCashBack),
            merchantOfferCredits: roundedCash(totals.merchantOfferCredits),
            postedRedemptions: roundedCash(totals.posted),
            issuerReportedCashRewards: totals.issuerCashCents / 100,
            issuerReportedBonusCash: totals.issuerBonusCents / 100,
            purchasesWithIssuerCash: totals.issuerCashPurchases,
            rewardsCategories: [...totals.categories].map(([category, row]) => ({
              category,
              label: categoryLabel({ category }),
              netSpend: roundedCash(row.spend),
              rewardUnits: row.units,
              cashBack: roundedCash(row.earned),
              issuerVerifiedCashBack: roundedCash(row.verifiedEarned),
              estimatedCashBack: roundedCash(row.earned - row.verifiedEarned),
            })),
          }
        : null,
    };
  });

  const unmodeledAccounts = new Set(eligible.filter(({ rewardsModeled }) => !rewardsModeled).map(({ id }) => id));
  const ratedTransactions = transactionLimit
    ? transactions
        .flatMap<RatedPurchase>((row) => {
          if (transactionAccountId && row.accountId !== transactionAccountId) return [];
          const date = localDate(row.time);
          const reward = report.byTransaction.get(row.id);
          if (reward) return [{ row, date, reward }];
          if (
            !unmodeledAccounts.has(row.accountId) ||
            row.transactionType !== TRANSACTION_TYPES.expense ||
            row.isPending ||
            row.excludeFromStats ||
            date < start ||
            date > end ||
            row.issuerReportedCashReward === undefined
          )
            return [];
          const rate = row.amount ? Math.abs((row.issuerReportedCashReward * 100) / row.amount) : 0;
          return [{ row, date, reward: { cashBack: row.issuerReportedCashReward, rate, verified: true } }];
        })
        .reverse()
    : [];
  const latestScores = scores
    ? CREDIT_SCORE_SOURCES.flatMap((source) => {
        const latest = scores.reduce<CreditScoreEntry | undefined>(
          (mostRecent, score) =>
            score.source === source && (!mostRecent || score.date > mostRecent.date) ? score : mostRecent,
          undefined,
        );
        return latest ? [latest] : [];
      })
    : undefined;
  const totalsByCurrency = new Map<
    string,
    { currency: string; knownLimit: number; availableCredit: number; creditUsed: number }
  >();
  for (const card of creditCards) {
    if (card.creditLimit === null || card.availableCredit === null) continue;
    const total = totalsByCurrency.get(card.currency) ?? {
      currency: card.currency,
      knownLimit: 0,
      availableCredit: 0,
      creditUsed: 0,
    };
    total.knownLimit = roundedCash(total.knownLimit + card.creditLimit);
    total.availableCredit = roundedCash(total.availableCredit + card.availableCredit);
    total.creditUsed = roundedCash(total.creditUsed + card.creditUsed);
    totalsByCurrency.set(card.currency, total);
  }
  return {
    asOf: now.toISOString(),
    period: { from: start, through: end, timeZone },
    rewardsCurrency: 'USD',
    rewardsBasis:
      'Total rewards combine issuer cash, the cash value of points from complete issuer statement cycles, and purchase estimates for the remainder. Purchase breakdowns show transaction-level evidence. Posted redemptions are credits on card accounts. Merchant offers are separate.',
    coveragePurchaseAmount: purchaseAmount,
    coverageAssumptions:
      'Eligible US purchase, configured point values, modeled card terms and activation assumptions. Best before caps is the ideal rate. Best today includes known cap usage.',
    creditCards,
    creditTotalsByCurrency: [...totalsByCurrency.values()],
    latestScores,
    lenderScores: scores
      ?.filter((entry) => 'issuer' in entry)
      .slice(-20)
      .reverse(),
    coverage,
    totals: {
      netSpend: roundedCash(report.spend),
      modeledSpend: roundedCash(report.modeledSpend),
      totalRewards: roundedCash(report.earned),
      issuerStatementPointsValue: roundedCash(report.issuerStatementPointsValue),
      estimatedPurchaseCashBack: roundedCash(report.estimatedPurchaseCashBack),
      merchantOfferCredits: roundedCash(report.merchantOfferCredits),
      issuerReportedCashRewards: report.issuerCashCents / 100,
      postedRedemptions: roundedCash(report.posted),
    },
    bySpendingCategory: [...report.spendingCategories].map(([category, row]) => ({ category, ...describeTotals(row) })),
    byRewardCategory: [...report.rows].map(([category, row]) => ({ category, ...describeTotals(row) })),
    byRate: [...report.rewardRates].map(([rate, row]) => ({ rate, ...describeTotals(row) })),
    transactionRewards: transactionLimit
      ? {
          total: ratedTransactions.length,
          offset: transactionOffset,
          limit: transactionLimit,
          purchases: ratedTransactions
            .slice(transactionOffset, transactionOffset + transactionLimit)
            .map(({ row, date, reward }) => {
              const { id, accountId, amount, currencyCode, categoryId, note, issuerReportedCashRewardRateBps } = row;
              return {
                transactionId: id,
                accountId,
                date,
                amount,
                currency: currencyCode,
                spendingCategory: categoriesById.get(categoryId ?? '') ?? null,
                rewardCategories: [...report.rows]
                  .filter(([, bucket]) => bucket.transactionIds.has(id))
                  .map(([category]) => category),
                note,
                ...reward,
                displayedRate: 'potentialRate' in reward ? displayedRewardRate(reward) : reward.rate,
                issuerReportedCashRewardRateBps,
              };
            }),
        }
      : undefined,
  };
}
