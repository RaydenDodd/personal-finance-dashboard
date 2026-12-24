import { TRANSACTION_TYPES } from '@bt/shared/types';
import { connection } from '@models/connection';
import type Transactions from '@models/transactions.model';
import { QueryTypes } from 'sequelize';

import { hasSettledStatus } from '../enablebanking/utils/transaction-metadata';

/** Bank transfers between own accounts typically settle within 1-2 business days. */
export const TRANSFER_DATE_WINDOW_DAYS = 3;
/** Equal amounts are not evidence that an ordinary merchant purchase is an own-account transfer. */
export function hasExplicitTransferDescription(note: string | null | undefined): boolean {
  return /^(?:deposit from (?:safe )?checking|withdrawal (?:to|from) (?:safe checking|checking|car fund|travel fund|emergency fund|m1|robinhood)|online transfer\b|(?:mobile |autopay |automatic |internet )?payment(?:\s*-)?\s*thank|amex epayment\b|(?:m1|robinhood|public)(?:\s+(?:payments|funds|financial|securities))?$|discover cap one$|wf credit card$|wells fargo (?:card|ifi)$|u\.?s\.? bank$|transfer (?:to|from)\b)/i.test(
    (note ?? '').trim(),
  );
}

type TransferLeg = Pick<Transactions, 'transactionType' | 'accountId' | 'note'>;

/** Called only for unique-candidate screening after amount, settlement, date and ownership checks. */
export function hasTransferPairEvidence({
  a,
  b,
  accountSuffixes,
}: {
  a: TransferLeg;
  b: TransferLeg;
  accountSuffixes: Map<string, string>;
}): boolean {
  const debit = a.transactionType === TRANSACTION_TYPES.expense ? a : b;
  const credit = debit === a ? b : a;
  if (debit.transactionType !== TRANSACTION_TYPES.expense || credit.transactionType !== TRANSACTION_TYPES.income)
    return false;

  // A bank may send a numbered destination or the older "TRF TO SHARES" format.
  // A receipt alone could be unrelated. Never ignore a missing, ambiguous or mismatched card suffix.
  const payment = /^transfer to credit card (?:-(\d{4})|trf to shares)$/i.exec(debit.note?.trim() ?? '');
  if (payment) {
    if (payment[1] && accountSuffixes.get(credit.accountId) !== payment[1]) return false;
    if (/^(?:nfo|credit card) payment received$/i.test(credit.note?.trim() ?? '')) return true;
  }
  return hasExplicitTransferDescription(debit.note) && hasExplicitTransferDescription(credit.note);
}

export function normalizeIban({ iban }: { iban: string }): string {
  return iban.replace(/\s/g, '').toUpperCase();
}

/**
 * Only settled rows may carry a transferId: on a pending row it blocks the pending-to-booked
 * upgrade and the booked copy lands as a duplicate. Monobank authorization holds are excluded
 * too, their amount still changes on settlement.
 */
export function isLinkableRow({ tx }: { tx: Transactions }): boolean {
  return hasSettledStatus({ tx }) && tx.externalData?.hold !== true;
}

/**
 * Serializes one user's transfer linking: two matchers running at once can claim overlapping
 * pairs and leave a leg holding a transferId with no counterpart. The lock also makes the later
 * run see the earlier one's committed rows. Must run inside a transaction; it is held until commit.
 */
export async function lockTransferLinking({ userId }: { userId: number }): Promise<void> {
  await connection.sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:scope), :userId)', {
    replacements: { scope: 'auto-link-transfers', userId },
    type: QueryTypes.SELECT,
  });
}
