import type { RecordId, TransactionModel } from '@bt/shared/types';
import type { ComputedRef, InjectionKey } from 'vue';

import type { TransactionReward } from './rewards';

export const transactionRewardsKey: InjectionKey<ComputedRef<ReadonlyMap<RecordId, TransactionReward>>> = Symbol();

export type RewardSort = '' | 'cashBack' | 'rate' | 'cashBackAscending' | 'rateAscending';

export function sortRewardTransactions({
  rows,
  rewards,
  sort,
}: {
  rows: TransactionModel[];
  rewards: ReadonlyMap<RecordId, TransactionReward>;
  sort: Exclude<RewardSort, ''>;
}) {
  const field = sort.startsWith('cashBack') ? 'cashBack' : 'rate';
  const direction = sort.endsWith('Ascending') ? 1 : -1;
  const scale = 100;
  return rows
    .filter(({ id }) => rewards.has(id))
    .sort((a, b) => {
      const difference = Math.round(rewards.get(a.id)![field] * scale) - Math.round(rewards.get(b.id)![field] * scale);
      return (
        difference * direction || +new Date(b.time) - +new Date(a.time) || String(a.id).localeCompare(String(b.id))
      );
    });
}
