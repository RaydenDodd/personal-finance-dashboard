import {
  ACCOUNT_CATEGORIES,
  TRANSACTION_TYPES,
  type AccountModel,
  type CreditCardPointValuation,
  type CreditCardIssuerBonus,
  normalizeRewardMerchant,
  type DiscoverIssuerPurchaseCategory,
  type RecordId,
  type TransactionModel,
} from '@bt/shared/types';
import {
  eachQuarterOfInterval,
  eachYearOfInterval,
  endOfQuarter,
  endOfYear,
  format,
  max,
  min,
  parseISO,
} from 'date-fns';

import {
  type BonusCategory,
  type CardProduct,
  type PurchaseCategory,
  type RewardRule,
  cardProducts,
  purchaseCategories,
} from './card-catalog';
import { type DiscoverCalendarOverrides, discoverMerchantCategory } from './discover-calendar';

const AMEX_ONLINE_RETAIL_TAG = 'amex online retail';
const BROAD_DINING_LABEL = /^(?:food\s*(?:&|and)\s*drinks|bars?,\s*alcohol)$/i;

export interface CardPreferences {
  product?: string;
  pointRedemptionId?: string;
  discoverCalendarOverrides?: DiscoverCalendarOverrides;
  onlineRetailCapConfirmedOn?: Record<string, string>;
}

export interface RewardCard {
  id: string;
  product?: CardProduct;
  pointRedemptionId?: string;
  pointValuation?: CreditCardPointValuation;
  rewardMerchants?: ReadonlyMap<string, BonusCategory>;
  issuerBonuses?: readonly CreditCardIssuerBonus[];
  onlineRetailCapConfirmedOn?: Record<string, string>;
  capConfirmations?: Readonly<Record<string, string | null>>;
}

export type RewardTransaction = Pick<
  TransactionModel,
  | 'id'
  | 'amount'
  | 'refAmount'
  | 'currencyCode'
  | 'originalCurrencyCode'
  | 'time'
  | 'isPending'
  | 'isPlanned'
  | 'excludeFromStats'
  | 'refundedAmount'
  | 'merchantName'
  | 'mcc'
  | 'issuerReportedCashReward'
  | 'issuerReportedCashRewardRateBps'
  | 'issuerReportedCashRewardCategory'
  | 'issuerReportedDiscoverCategory'
  | 'issuerReportedOnlineRetail'
  | 'issuerReportedRewardRedemption'
  | 'issuerActivityPoints'
> & {
  accountId: string;
  categoryId: string | null;
  note: string | null;
  transactionType: string;
  tags?: { name: string }[];
  splits?: { amount: number; refAmount: number; categoryId: string | null; refundedAmount?: number }[];
};

const calendarDate = (time: Date) => format(time, 'yyyy-MM-dd');

export const isOwnedCreditCard = ({
  account,
  userId,
}: {
  account: Pick<AccountModel, 'userId'> & { accountCategory: string };
  userId?: number;
}) => account.accountCategory === ACCOUNT_CATEGORIES.creditCard && account.userId === userId;

export const categoryLabel = ({ category }: { category: PurchaseCategory }) =>
  category === 'other' ? 'Other' : purchaseCategories[category].label;

export const getPointRedemption = ({ card, date }: { card: RewardCard; date?: string }) => {
  const methods = card.product?.pointRedemptions;
  const valuation = card.pointValuation;
  let methodId = card.pointRedemptionId;
  if (valuation && date) methodId = date < valuation.effectiveFrom ? valuation.beforeMethod : valuation.afterMethod;
  return methods?.find(({ id }) => id === methodId) ?? methods?.[0];
};

export const pointValueInDollars = ({ points, centsPerPoint }: { points: number; centsPerPoint: number }) =>
  (points * centsPerPoint) / 100;

const DINING_MERCHANT =
  /^(?:(?:tst|sq|par)\s*\*\s*)?(?:smoothie king|tropical smoothie cafe|sobol|nate'?s bagels|smugglers cafe|andy'?s grille|thrasher'?s french|carvel)(?:[\s.#-]|$)/i;
const AMTRAK_CONCESSION = /^amtrak\b.*(?:\bcaf(?:e|é|washington)|\bf\s*&\s*b\b)/i;
const TRANSIT_MERCHANT =
  /^(?:amtrak(?:[ .*-]|$)|virginia railway express\b|wmata\b|metro (?:washington|\d+-metro)\b|smartrip\b|charmpass\b|septa\b|masabi prtready\b|tfl\b|transport for london\b|trenitalia\b|trenord\b|sncf\b|omny\b|mta\s*\*\s*nyct\s+paygo\b)/i;
const GYM_MERCHANT =
  /^(?:pure\s*gym|planet fitness|anytime fitness|crunch fitness|la fitness|gold['’]s gym)(?:[\s.*#-]|$)/i;
const ENTERTAINMENT_MERCHANT =
  /^(?:(?:seatgeek tickets|look cinemas|ticketmaster|vivid seats)(?:[\s.*#-]|$)|(?:tm\s*\*|pp\*vivid seats\b|paypal\s*\*frontgatetx\b))/i;

function historicalRewardMerchant({
  merchantName,
  note,
}: Pick<RewardTransaction, 'merchantName' | 'note'>): PurchaseCategory | undefined {
  const names = [merchantName?.trim() ?? '', note?.trim() ?? ''];
  if (names.some((name) => AMTRAK_CONCESSION.test(name))) return 'dining';
  if (names.some((name) => TRANSIT_MERCHANT.test(name))) return 'transit';
  if (names.some((name) => GYM_MERCHANT.test(name))) return 'fitness';
  if (names.some((name) => DINING_MERCHANT.test(name))) return 'dining';
  if (names.some((name) => ENTERTAINMENT_MERCHANT.test(name))) return 'entertainment';
}

export function classifyPurchase({
  mcc,
  name,
  issuerReportedOnlineRetail,
  issuerReportedDiscoverCategory,
  historicalMerchantCategory,
}: {
  mcc?: string | null;
  name?: string;
  issuerReportedOnlineRetail?: boolean;
  issuerReportedDiscoverCategory?: DiscoverIssuerPurchaseCategory;
  historicalMerchantCategory?: PurchaseCategory;
}): PurchaseCategory {
  const categories = Object.entries(purchaseCategories) as [
    Exclude<PurchaseCategory, 'other'>,
    (typeof purchaseCategories)[Exclude<PurchaseCategory, 'other'>],
  ][];
  const categoryName = name?.trim() ?? '';
  const namedOnlineRetail = purchaseCategories.onlineRetail.names.test(categoryName);
  if (mcc && /^3[012]\d{2}$/.test(mcc)) return 'airlines';
  const match = categories.find(([, item]) => (item.mcc as readonly string[]).includes(mcc ?? ''));
  if ((issuerReportedOnlineRetail || namedOnlineRetail) && match?.[0] === 'departmentStores') return 'onlineRetail';
  if (match) return match[0];
  if (!mcc && issuerReportedDiscoverCategory) return issuerReportedDiscoverCategory;
  if (!mcc && historicalMerchantCategory) return historicalMerchantCategory;
  const namedCategory = categories.find(([, item]) => item.names.test(categoryName))?.[0];
  // Amex's internet purchase label can include digital purchases and services.
  if (
    issuerReportedOnlineRetail &&
    !namedCategory &&
    !/^(software, apps, games|communication, pc)$/i.test(categoryName)
  )
    return 'onlineRetail';
  // A supplied non-dining code can describe a retailer or venue whose app category is Dining.
  return mcc && namedCategory === 'dining' ? 'other' : (namedCategory ?? 'other');
}

function capKey({ cardId, rule, date }: { cardId: string; rule: RewardRule; date: string }) {
  const year = date.slice(0, 4);
  const quarter = Math.ceil(Number(date.slice(5, 7)) / 3);
  const window = rule.quarter ?? (rule.quarterlyCap ? `${year}-Q${quarter}` : year);
  return `${cardId}:${window}:${rule.label}`;
}

interface CapSpending {
  overCap: number;
  transactionIds: Set<RecordId>;
  overCapTransactionIds: Set<RecordId>;
}

function getCapConfirmation({
  card,
  rule,
  date,
  key,
}: {
  card: RewardCard;
  rule: RewardRule;
  date: string;
  key: string;
}) {
  if (card.capConfirmations && Object.hasOwn(card.capConfirmations, key)) return card.capConfirmations[key];
  // Keep the dates saved by the original Amex-only control readable.
  if (rule.cap && !rule.quarter && !rule.quarterlyCap && rule.categories.includes('onlineRetail')) {
    return card.onlineRetailCapConfirmedOn?.[date.slice(0, 4)];
  }
}

export function getRewardCapProgress({
  card,
  rule,
  from,
  to,
  usage,
  capSpending,
  localDate = calendarDate,
}: {
  card: RewardCard;
  rule: RewardRule;
  from: Date;
  to: Date;
  usage: ReadonlyMap<string, number>;
  capSpending: ReadonlyMap<string, CapSpending>;
  localDate?: (time: Date) => string;
}) {
  const { cap } = rule;
  if (!cap || from > to) return [];

  const scheduleStart = rule.quarter ? parseISO(`${rule.quarter}-01`) : undefined;
  const effectiveStart = rule.capStartsOn ? parseISO(rule.capStartsOn) : undefined;
  const start = max([from, ...(effectiveStart ? [effectiveStart] : []), ...(scheduleStart ? [scheduleStart] : [])]);
  const end = scheduleStart ? min([to, endOfQuarter(scheduleStart)]) : to;
  if (start > end) return [];

  const isQuarter = Boolean(rule.quarter || rule.quarterlyCap);
  const windows = isQuarter ? eachQuarterOfInterval({ start, end }) : eachYearOfInterval({ start, end });
  return windows.map((window) => {
    const windowDate = format(window, 'yyyy-MM-dd');
    const key = capKey({ cardId: card.id, rule, date: windowDate });
    const periodEnd = min([end, isQuarter ? endOfQuarter(window) : endOfYear(window)]);
    const confirmation = getCapConfirmation({ card, rule, date: windowDate, key });
    const confirmedReached = Boolean(
      confirmation &&
      (confirmation.length === 10 ? confirmation : localDate(parseISO(confirmation))) <= calendarDate(periodEnd),
    );
    const totals = capSpending.get(key);
    const used = confirmedReached ? cap : Math.min(cap, Math.round((usage.get(key) ?? 0) * 100) / 100);
    return {
      key,
      label: format(window, isQuarter ? "'Q'Q yyyy" : 'yyyy'),
      period: {
        from: effectiveStart ? max([window, effectiveStart]) : window,
        to: periodEnd,
      },
      cap,
      used,
      remaining: cap - used,
      overCap: Math.round((totals?.overCap ?? 0) * 100) / 100,
      confirmedReached,
      confirmation,
      transactionIds: totals?.transactionIds,
      overCapTransactionIds: totals?.overCapTransactionIds,
    };
  });
}

export function estimatePurchase({
  card,
  category,
  amount,
  date,
  time,
  foreign,
  usage,
  merchantCategory,
  standaloneBar = false,
  prospective = false,
  localDate = calendarDate,
}: {
  card: RewardCard;
  category: PurchaseCategory;
  amount: number;
  date: string;
  time?: Date;
  foreign: boolean;
  usage: Map<string, number>;
  merchantCategory?: BonusCategory;
  standaloneBar?: boolean;
  prospective?: boolean;
  localDate?: (time: Date) => string;
}) {
  const { product } = card;
  if (!product) return { earned: 0, units: 0, bonusSpend: 0, potentialRate: 0, key: undefined, rule: undefined };
  const rule = product.rules.find((candidate) => {
    if (foreign && candidate.domesticOnly) return false;
    const categoryMatches =
      category !== 'other' &&
      candidate.categories.includes(category) &&
      !(candidate.quarter && category === 'dining' && standaloneBar);
    if (!candidate.quarter) return categoryMatches;
    const month = Number(candidate.quarter.slice(5));
    return (
      (categoryMatches || (merchantCategory !== undefined && candidate.categories.includes(merchantCategory))) &&
      date >= candidate.quarter &&
      date.slice(0, 4) === candidate.quarter.slice(0, 4) &&
      Number(date.slice(5, 7)) < month + 3
    );
  });
  const key =
    rule?.cap && (!rule.capStartsOn || date >= rule.capStartsOn) ? capKey({ cardId: card.id, rule, date }) : undefined;
  const confirmation = key && rule ? getCapConfirmation({ card, rule, date, key }) : undefined;
  const confirmedAt = confirmation ? parseISO(confirmation) : undefined;
  const confirmationDay = confirmation?.length === 10 ? confirmation : confirmedAt ? localDate(confirmedAt) : undefined;
  const afterCapConfirmation =
    confirmationDay !== undefined &&
    (date > confirmationDay ||
      (date === confirmationDay &&
        (prospective || (confirmation && confirmation.length > 10 && time && confirmedAt && time >= confirmedAt))));
  const left = key && rule?.cap ? Math.max(0, rule.cap - (usage.get(key) ?? 0)) : amount;
  const bonusSpend = rule && !afterCapConfirmation ? Math.min(amount, left) : 0;
  const units = amount * product.baseRate + bonusSpend * ((rule?.rate ?? product.baseRate) - product.baseRate);
  const centsPerPoint = getPointRedemption({ card, date })?.centsPerPoint ?? 1;
  return {
    earned: pointValueInDollars({ points: units, centsPerPoint }),
    units,
    bonusSpend,
    potentialRate: (rule?.rate ?? product.baseRate) * centsPerPoint,
    key,
    rule,
  };
}

const REWARDS_CREDIT =
  /\b(?:cash\s?back(?: bonus)? (?:redemption|reward(?:s)? credit|statement credit)|rewards? (?:redemption|statement credit)|redeem(?:ed)? (?:cash|rewards?))\b|^your cash reward\/refund is\b|^my deals cash back for\b/i;
const NON_PURCHASE =
  /^(?:interest(?: charge| charged)?|fees?|annual (?:membership )?fee|late (?:payment )?fee|balance transfer|cash advance|credit card (?:payment|interest|fees?))$/i;

interface CategorySpending {
  spend: number;
  transactionIds: Set<RecordId>;
}

interface CategoryTotals extends CategorySpending {
  modeledSpend: number;
  earned: number;
  verifiedSpend: number;
  verifiedEarned: number;
}

type RewardRateGroup = number | 'variable' | 'refunded' | 'unmodeled';

function addSpend<Key>({
  rows,
  key,
  spend,
  reward,
  modeled,
  verified,
  transactionId,
}: {
  rows: Map<Key, CategoryTotals>;
  key: Key;
  spend: number;
  reward: number;
  modeled: boolean;
  verified: boolean;
  transactionId: RecordId;
}) {
  const row = rows.get(key) ?? {
    spend: 0,
    modeledSpend: 0,
    earned: 0,
    verifiedSpend: 0,
    verifiedEarned: 0,
    transactionIds: new Set(),
  };
  row.spend += spend;
  row.earned += reward;
  if (modeled) row.modeledSpend += spend;
  if (verified) {
    row.verifiedSpend += spend;
    row.verifiedEarned += reward;
  }
  row.transactionIds.add(transactionId);
  rows.set(key, row);
}

interface CardTotals {
  earned: number;
  units: number;
  posted: number;
  issuerCashCents: number;
  issuerCashPurchases: number;
  issuerBonusCents: number;
  categories: Map<PurchaseCategory, CategorySpending & { units: number; earned: number; verifiedEarned: number }>;
  ruleSpending: Map<RewardRule, CategorySpending>;
  baseSpending: CategorySpending;
}

export interface TransactionReward {
  cashBack: number;
  rate: number;
  issuerRate?: number;
  potentialRate: number;
  overCapSpend: number;
  verified: boolean;
  issuerActivityPoints?: number;
}

export function displayedRewardRate({
  rate,
  issuerRate,
  potentialRate,
}: Pick<TransactionReward, 'rate' | 'issuerRate' | 'potentialRate'>) {
  if (issuerRate !== undefined) return issuerRate;
  if (Math.abs(rate - potentialRate) < 1e-9) return potentialRate;
  return Math.round(rate * 10) / 10;
}

export function getRewardCategorySpending({
  totals,
  categories,
}: {
  totals?: CardTotals;
  categories: readonly PurchaseCategory[];
}): CategorySpending {
  const spending = { spend: 0, transactionIds: new Set<RecordId>() };
  for (const category of categories) {
    const bucket = totals?.categories.get(category);
    if (!bucket) continue;
    spending.spend += bucket.spend;
    for (const id of bucket.transactionIds) spending.transactionIds.add(id);
  }
  return spending;
}

export function summarizeRewards({
  transactions,
  cards,
  categoryName,
  from,
  to,
  includeTransactionRewards = false,
  includeSpendBreakdown = false,
  localDate = calendarDate,
}: {
  transactions: RewardTransaction[];
  cards: RewardCard[];
  categoryName: (id: string) => string | undefined;
  from: string;
  to: string;
  includeTransactionRewards?: boolean;
  includeSpendBreakdown?: boolean;
  localDate?: (time: Date) => string;
}) {
  const byAccount = new Map(cards.map((card) => [card.id, card]));
  const usage = new Map<string, number>();
  const capSpending = new Map<string, CapSpending>();
  const rows = new Map<PurchaseCategory, CategoryTotals>();
  const spendingCategories = new Map<string, CategoryTotals>();
  const rewardRates = new Map<RewardRateGroup, CategoryTotals>();
  const byCard = new Map<string, CardTotals>();
  const byTransaction = new Map<RecordId, TransactionReward>();
  let spend = 0;
  let modeledSpend = 0;
  let earned = 0;
  let posted = 0;
  let issuerCashCents = 0;
  let issuerCashPurchases = 0;
  let issuerBonusCents = 0;
  let matched = 0;
  let purchases = 0;
  let opportunities = 0;
  let captured = 0;

  for (const card of cards) {
    const bonusCents =
      card.issuerBonuses
        ?.filter(({ date }) => date >= from && date <= to)
        .reduce((sum, bonus) => sum + bonus.rewardCents, 0) ?? 0;
    if (!bonusCents || !card.product) continue;
    earned += bonusCents / 100;
    issuerCashCents += bonusCents;
    issuerBonusCents += bonusCents;
    byCard.set(card.id, {
      earned: bonusCents / 100,
      units: bonusCents,
      posted: 0,
      issuerCashCents: bonusCents,
      issuerCashPurchases: 0,
      issuerBonusCents: bonusCents,
      categories: new Map(),
      ruleSpending: new Map(),
      baseSpending: { spend: 0, transactionIds: new Set() },
    });
  }

  const ordered = [...transactions].sort((a, b) => +new Date(a.time) - +new Date(b.time));
  for (const transaction of ordered) {
    const card = byAccount.get(transaction.accountId);
    if (!card || transaction.isPending || transaction.isPlanned || transaction.excludeFromStats) continue;
    const date = localDate(new Date(transaction.time));
    if (date > to) continue;
    const visible = date >= from;
    const totals: CardTotals = byCard.get(card.id) ?? {
      earned: 0,
      units: 0,
      posted: 0,
      issuerCashCents: 0,
      issuerCashPurchases: 0,
      issuerBonusCents: 0,
      categories: new Map(),
      ruleSpending: new Map(),
      baseSpending: { spend: 0, transactionIds: new Set() },
    };
    byCard.set(card.id, totals);
    const issuerCash = transaction.currencyCode === 'USD' ? transaction.issuerReportedCashReward : undefined;
    const hasExactCash = Boolean(card.product);
    if (transaction.transactionType === TRANSACTION_TYPES.income) {
      if (
        visible &&
        (transaction.issuerReportedRewardRedemption || REWARDS_CREDIT.test(transaction.note?.trim() ?? ''))
      ) {
        totals.posted += Math.abs(transaction.refAmount);
        posted += Math.abs(transaction.refAmount);
      }
      if (visible && issuerCash !== undefined && issuerCash < 0) {
        const cents = Math.round(issuerCash * 100);
        totals.issuerCashCents += cents;
        issuerCashCents += cents;
        if (hasExactCash) {
          totals.earned += issuerCash;
          totals.units += issuerCash * 100;
          earned += issuerCash;
        }
      }
      continue;
    }
    const category = categoryName(transaction.categoryId ?? '');
    if (NON_PURCHASE.test(category ?? '') || NON_PURCHASE.test(transaction.note?.trim() ?? '')) continue;
    if (visible && issuerCash !== undefined && issuerCash >= 0) {
      const cents = Math.round(issuerCash * 100);
      totals.issuerCashCents += cents;
      totals.issuerCashPurchases++;
      issuerCashCents += cents;
      issuerCashPurchases++;
    }
    const exactCash = hasExactCash ? issuerCash : undefined;
    const issuerRateBps = transaction.issuerReportedCashRewardRateBps;
    const issuerBonus =
      issuerRateBps !== undefined && card.product ? issuerRateBps > card.product.baseRate * 100 : undefined;
    const parts = transaction.splits?.length ? transaction.splits : [transaction];
    const grossPurchaseAmount = parts.reduce((sum, part) => sum + Math.abs(part.amount), 0);
    let issuerRate: number | undefined;
    if (exactCash !== undefined && issuerRateBps !== undefined) {
      const grossCents = Math.round(grossPurchaseAmount * 100);
      const paidCents = Math.round(exactCash * 100);
      const combinedCents = Math.round((grossCents * issuerRateBps) / 10_000);
      const baseRateBps = (card.product?.baseRate ?? 0) * 100;
      // Attune's activity lists base and bonus as independently rounded cash amounts.
      const matchesAttuneComponents =
        card.product === cardProducts.attune &&
        issuerRateBps > baseRateBps &&
        paidCents ===
          Math.round((grossCents * baseRateBps) / 10_000) +
            Math.round((grossCents * (issuerRateBps - baseRateBps)) / 10_000);
      if (paidCents === combinedCents || matchesAttuneComponents) issuerRate = issuerRateBps / 100;
    }
    const historicalMerchantCategory = historicalRewardMerchant(transaction);
    const learnedCategory =
      card.rewardMerchants?.get(normalizeRewardMerchant(transaction.note ?? '')) ??
      card.rewardMerchants?.get(normalizeRewardMerchant(transaction.merchantName ?? ''));
    const merchantMatch = discoverMerchantCategory({
      merchantName: transaction.merchantName,
      note: transaction.note,
    });
    const isBlueCash = card.product === cardProducts.blueCash;
    const reportedAmexCategory = isBlueCash ? transaction.issuerReportedCashRewardCategory : undefined;
    const confirmedOnlineRetail =
      isBlueCash && transaction.tags?.some(({ name }) => name.trim().toLowerCase() === AMEX_ONLINE_RETAIL_TAG);
    const note = transaction.note ?? '';
    const merchantDescription = `${note} ${transaction.merchantName ?? ''}`;
    const retailer =
      merchantMatch === 'walmart' || merchantMatch === 'target' || merchantMatch === 'wholesale'
        ? merchantMatch
        : transaction.mcc === '5300'
          ? 'wholesale'
          : undefined;
    const retailerFuel =
      retailer !== undefined &&
      (/^(?:5541|5542)$/.test(transaction.mcc ?? '') || /\b(?:fuel|gas)\b/i.test(merchantDescription));
    const amexNeighborhoodMarket =
      isBlueCash &&
      retailer === 'walmart' &&
      !retailerFuel &&
      transaction.mcc === '5411' &&
      /\bneighborhood market\b/i.test(merchantDescription);
    const retailerOnline =
      transaction.issuerReportedOnlineRetail ||
      learnedCategory === 'onlineRetail' ||
      (/^\s*(?:wal[ -]?mart|wm|target)\.com\b/i.test(note) && !/\bpaypal\b/i.test(note));
    const merchantCategory = retailerFuel ? undefined : merchantMatch;
    const isDiscover = card.product?.rules.some(({ quarter }) => quarter);
    const identifiedTransport = merchantCategory === 'transit' || merchantCategory === 'rideshare';
    const trackReward =
      includeTransactionRewards && visible && Boolean(card.product) && transaction.currencyCode === 'USD';
    let purchaseSpend = 0;
    let purchaseCashBack = 0;
    let purchasePotential = 0;
    let purchaseOverCap = 0;
    let countsAsPurchase = false;
    let matchesCategory = false;
    let hasOpportunity = false;
    let usedOpportunity = false;
    for (const part of parts) {
      const name = categoryName(part.categoryId ?? '')?.trim() ?? '';
      if (NON_PURCHASE.test(name)) continue;
      const gross = Math.abs(part.amount);
      const amount = Math.max(0, gross - (part.refundedAmount ?? 0));
      if (!gross || (!amount && exactCash === undefined)) continue;
      const base = (Math.abs(part.refAmount) * amount) / gross;
      const classified =
        confirmedOnlineRetail || (isBlueCash && retailer && !retailerFuel && retailerOnline)
          ? 'onlineRetail'
          : retailerFuel
            ? 'other'
            : retailer && !amexNeighborhoodMarket
              ? retailer
              : classifyPurchase({
                  mcc: transaction.mcc,
                  name,
                  issuerReportedOnlineRetail:
                    transaction.issuerReportedOnlineRetail || learnedCategory === 'onlineRetail',
                  issuerReportedDiscoverCategory: transaction.issuerReportedDiscoverCategory,
                  historicalMerchantCategory: reportedAmexCategory ?? learnedCategory ?? historicalMerchantCategory,
                });
      const broadDining = BROAD_DINING_LABEL.test(name);
      const eligibleDiningFallback =
        card.product === cardProducts.altitudeGo && !transaction.mcc && classified === 'other' && broadDining;
      const bucket = eligibleDiningFallback
        ? 'dining'
        : isDiscover &&
            merchantCategory &&
            (classified === 'other' ||
              (identifiedTransport && !transaction.mcc && !transaction.issuerReportedDiscoverCategory))
          ? merchantCategory
          : classified;
      const standaloneBar =
        transaction.mcc === '5813' ||
        (!transaction.mcc &&
          !transaction.issuerReportedDiscoverCategory &&
          /^(bars?|pubs?)$/i.test(name?.trim() ?? ''));
      const foreign = Boolean(transaction.originalCurrencyCode && transaction.originalCurrencyCode !== 'USD');
      const isUsd = transaction.currencyCode === 'USD';
      const estimated = estimatePurchase({
        card,
        category: bucket,
        amount,
        date,
        time: new Date(transaction.time),
        foreign,
        usage,
        merchantCategory,
        standaloneBar,
        localDate,
      });
      const reward =
        exactCash !== undefined
          ? (exactCash * gross) / grossPurchaseAmount
          : isUsd && amount
            ? (estimated.earned * base) / amount
            : 0;
      const overCap =
        estimated.key && (issuerBonus !== false || estimated.bonusSpend === 0)
          ? Math.max(0, Math.round((amount - estimated.bonusSpend) * 100) / 100)
          : 0;
      if (trackReward) {
        const spendBasis = issuerCash === undefined ? amount : gross;
        purchaseSpend += spendBasis;
        purchasePotential += estimated.potentialRate * spendBasis;
        purchaseCashBack += estimated.earned;
        purchaseOverCap += overCap;
      }
      if (visible) {
        const modeled = Boolean(card.product && isUsd);
        const entry = {
          spend: base,
          reward,
          modeled,
          verified: exactCash !== undefined,
          transactionId: transaction.id,
        };
        addSpend({ rows, key: bucket, ...entry });
        if (includeSpendBreakdown) {
          const spendingCategory =
            broadDining || purchaseCategories.dining.names.test(name) ? 'Dining' : name || 'Other';
          let rateGroup: RewardRateGroup = 'unmodeled';
          if (modeled && !amount) {
            rateGroup = 'refunded';
          } else if (modeled) {
            const baseRate = (card.product?.baseRate ?? 0) * (getPointRedemption({ card, date })?.centsPerPoint ?? 1);
            if (issuerRate !== undefined) {
              rateGroup = issuerRate;
            } else if (exactCash === undefined) {
              rateGroup = !estimated.bonusSpend
                ? baseRate
                : estimated.bonusSpend === amount
                  ? estimated.potentialRate
                  : 'variable';
            } else {
              const rate = displayedRewardRate({
                rate: (reward * 100) / gross,
                potentialRate: estimated.potentialRate,
              });
              const matchesCardRate = rate === estimated.potentialRate || rate === baseRate;
              rateGroup =
                matchesCardRate || (issuerRateBps === undefined && Number.isInteger(rate)) ? rate : 'variable';
            }
          }
          addSpend({ rows: spendingCategories, key: spendingCategory, ...entry });
          addSpend({ rows: rewardRates, key: rateGroup, ...entry });
        }
        if (modeled) modeledSpend += base;
        spend += base;
        earned += reward;
        totals.earned += reward;
        const units = exactCash !== undefined ? reward * 100 : isUsd ? estimated.units : 0;
        totals.units += units;
        const cardCategory = totals.categories.get(bucket) ?? {
          spend: 0,
          units: 0,
          earned: 0,
          verifiedEarned: 0,
          transactionIds: new Set<RecordId>(),
        };
        cardCategory.spend += amount;
        cardCategory.units += units;
        cardCategory.earned += reward;
        if (exactCash !== undefined) cardCategory.verifiedEarned += reward;
        cardCategory.transactionIds.add(transaction.id);
        totals.categories.set(bucket, cardCategory);
        if (estimated.rule) {
          const matchesRule = totals.ruleSpending.get(estimated.rule) ?? {
            spend: 0,
            transactionIds: new Set<RecordId>(),
          };
          matchesRule.spend += amount;
          matchesRule.transactionIds.add(transaction.id);
          totals.ruleSpending.set(estimated.rule, matchesRule);
        } else if (modeled && issuerBonus !== true) {
          totals.baseSpending.spend += amount;
          totals.baseSpending.transactionIds.add(transaction.id);
        }
        countsAsPurchase = true;
        matchesCategory ||= bucket !== 'other';
        if (isUsd) {
          hasOpportunity ||= cards.some(
            (candidate) =>
              estimatePurchase({
                card: candidate,
                category: bucket,
                amount,
                date,
                time: new Date(transaction.time),
                foreign,
                usage,
                merchantCategory,
                standaloneBar,
                localDate,
              }).bonusSpend > 0,
          );
          usedOpportunity ||= issuerBonus ?? estimated.bonusSpend > 0;
        }
      }
      if (isUsd && amount && estimated.key && (issuerBonus !== false || estimated.bonusSpend === 0)) {
        usage.set(estimated.key, (usage.get(estimated.key) ?? 0) + estimated.bonusSpend);
        const cap = capSpending.get(estimated.key) ?? {
          overCap: 0,
          transactionIds: new Set<RecordId>(),
          overCapTransactionIds: new Set<RecordId>(),
        };
        cap.overCap += overCap;
        if (overCap > 0) cap.overCapTransactionIds.add(transaction.id);
        cap.transactionIds.add(transaction.id);
        capSpending.set(estimated.key, cap);
      }
    }
    if (trackReward && purchaseSpend > 0) {
      const cashBack = issuerCash ?? purchaseCashBack;
      byTransaction.set(transaction.id, {
        cashBack,
        rate: (cashBack * 100) / purchaseSpend,
        issuerRate,
        potentialRate: purchasePotential / purchaseSpend,
        overCapSpend: purchaseOverCap,
        verified: issuerCash !== undefined,
        issuerActivityPoints: transaction.issuerActivityPoints,
      });
    }
    purchases += Number(countsAsPurchase);
    matched += Number(matchesCategory);
    opportunities += Number(hasOpportunity);
    captured += Number(usedOpportunity);
  }
  return {
    rows,
    spendingCategories,
    rewardRates,
    byCard,
    byTransaction,
    spend,
    modeledSpend,
    earned,
    posted,
    issuerCashCents,
    issuerCashPurchases,
    issuerBonusCents,
    matched,
    purchases,
    opportunities,
    captured,
    usage,
    capSpending,
  };
}
