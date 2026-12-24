import { ACCOUNT_TYPES, TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES } from '@bt/shared/types';
import type { TransactionsAttributes } from '@models/transactions.model';

// These are the fund descriptions in both the broker export and the SimpleFIN feed.
// SimpleFIN does not identify short/long gains vs dividends, so never infer a tax type.
export const WINDSOR_FUNDS = ['VANGUARD WINDSOR II INVESTOR CL', 'VANGUARD WINDSOR II ADMIRAL CL'];

export const reinvestmentFields = [
  'id',
  'accountId',
  'accountType',
  'time',
  'amount',
  'currencyCode',
  'transactionType',
  'transferNature',
  'transferId',
  'externalData',
  'refundLinked',
  'paymentParentId',
  'excludeFromStats',
] as const;

type Leg = Pick<TransactionsAttributes, (typeof reinvestmentFields)[number]>;

/** Read-only grouping, scoped to investment accounts. A match never alters either ledger row. */
export function matchReinvestments(rows: Leg[]) {
  const candidates = new Map<string, Leg[]>();
  for (const tx of rows) {
    const source = tx.externalData;
    const fund = source?.syncNote;
    if (
      tx.accountType !== ACCOUNT_TYPES.simplefin ||
      source?.settlementStatus !== 'BOOK' ||
      source.hold === true ||
      source.payee !== 'Vanguard' ||
      (typeof source.memo === 'string' &&
        /\b(?:reversal|reversed|cancelled|canceled|correction|refund)\b/i.test(source.memo)) ||
      typeof fund !== 'string' ||
      !WINDSOR_FUNDS.includes(fund) ||
      tx.transferNature !== TRANSACTION_TRANSFER_NATURE.not_transfer ||
      tx.transferId ||
      tx.refundLinked ||
      tx.paymentParentId ||
      tx.excludeFromStats ||
      tx.amount.toCents() <= 0
    )
      continue;
    const key = JSON.stringify([tx.accountId, fund, tx.time.getTime(), tx.currencyCode, tx.amount.toCents()]);
    const group = candidates.get(key) ?? [];
    group.push(tx);
    candidates.set(key, group);
  }
  const pairs = new Map<string, string>();
  for (const group of candidates.values()) {
    // Never choose between repeated receipts or purchases.
    if (group.length !== 2) continue;
    const receipt = group.find((row) => row.transactionType === TRANSACTION_TYPES.income);
    const purchase = group.find((row) => row.transactionType === TRANSACTION_TYPES.expense);
    if (receipt && purchase) pairs.set(receipt.id, purchase.id);
  }
  return pairs;
}
