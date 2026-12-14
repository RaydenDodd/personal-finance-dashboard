import type { SimplefinTransaction } from './types';

export const isSimplefinPending = (tx: SimplefinTransaction): boolean => !!tx.pending || !(tx.posted > 0);

/** Merge windows by provider ID within one account. Order of echoes must never undo settlement. */
export function collectSimplefinTransactions(
  byId: Map<string, SimplefinTransaction>,
  transactions: SimplefinTransaction[],
  includePending: boolean,
) {
  for (const tx of transactions) {
    if (isSimplefinPending(tx)) {
      const previous = byId.get(tx.id);
      if (!includePending || (previous && !isSimplefinPending(previous))) continue;
    }
    byId.set(tx.id, tx);
  }
}
