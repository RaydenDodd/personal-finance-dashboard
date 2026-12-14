import { collectSimplefinTransactions } from './collect-transactions';
import type { SimplefinTransaction } from './types';

describe('SimpleFIN account windows', () => {
  const posted = { id: 'same', posted: 123, amount: '-3.00' };
  const pending = { ...posted, pending: true };
  it('keeps the posted copy in either order, including when a hold has a nonzero timestamp', () => {
    for (const pair of [
      [pending, posted],
      [posted, pending],
    ]) {
      const byId = new Map<string, SimplefinTransaction>();
      for (const tx of pair) collectSimplefinTransactions(byId, [tx], true);
      expect([...byId.values()]).toEqual([posted]);
    }
  });

  it('honors opt-out for both pending formats while retaining a separately booked row', () => {
    const byId = new Map<string, SimplefinTransaction>();
    collectSimplefinTransactions(
      byId,
      [pending, { ...posted, id: 'hold', posted: 0 }, { ...posted, id: 'book' }],
      false,
    );
    expect([...byId.keys()]).toEqual(['book']);
  });
});
