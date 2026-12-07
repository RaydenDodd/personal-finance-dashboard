import type { RecordId, TransactionModel } from '@bt/shared/types';
import type { ComputedRef, InjectionKey } from 'vue';

import type { TransactionReward } from './rewards';

export const transactionRewardsKey: InjectionKey<ComputedRef<ReadonlyMap<RecordId, TransactionReward>>> = Symbol();

export type RewardSort = '' | 'cashBack' | 'rate' | 'cashBackAscending' | 'rateAscending';
export interface RewardFilters {
  amountMin?: number;
  amountMax?: number;
  rateMin?: number;
  rateMax?: number;
}

const rewardPrecision = 100;
export const displayedRewardRate = (reward: TransactionReward) => reward.issuerRate ?? reward.rate;

export function matchingRewardRows({
  rows,
  rewards,
  filters,
}: {
  rows: TransactionModel[];
  rewards: ReadonlyMap<RecordId, TransactionReward>;
  filters: RewardFilters;
}) {
  return rows.filter(({ id }) => {
    const reward = rewards.get(id);
    if (!reward) return false;
    const amount = Math.round(reward.cashBack * rewardPrecision) / rewardPrecision;
    const rate = Math.round(displayedRewardRate(reward) * rewardPrecision) / rewardPrecision;
    return (
      amount >= (filters.amountMin ?? -Infinity) &&
      amount <= (filters.amountMax ?? Infinity) &&
      rate >= (filters.rateMin ?? -Infinity) &&
      rate <= (filters.rateMax ?? Infinity)
    );
  });
}

export function sortRewardTransactions({
  rows,
  rewards,
  sort,
}: {
  rows: TransactionModel[];
  rewards: ReadonlyMap<RecordId, TransactionReward>;
  sort: Exclude<RewardSort, ''>;
}) {
  const value = sort.startsWith('cashBack') ? (reward: TransactionReward) => reward.cashBack : displayedRewardRate;
  const direction = sort.endsWith('Ascending') ? 1 : -1;
  return rows
    .filter(({ id }) => rewards.has(id))
    .sort((a, b) => {
      const difference =
        Math.round(value(rewards.get(a.id)!) * rewardPrecision) -
        Math.round(value(rewards.get(b.id)!) * rewardPrecision);
      return (
        difference * direction || +new Date(b.time) - +new Date(a.time) || String(a.id).localeCompare(String(b.id))
      );
    });
}
