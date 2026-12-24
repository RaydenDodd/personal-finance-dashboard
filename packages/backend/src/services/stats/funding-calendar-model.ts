import { TRANSACTION_TRANSFER_NATURE as Nature, TRANSACTION_TYPES as Type } from '@bt/shared/types';
import { isReturnOrAwardDescription, selectPrincipalTransferRule } from '@services/personal-finance/principal-matching';
import type { PrincipalTransferRule } from '@services/personal-finance/principal-types';

import { isRecognizedBrokeragePayment } from './household-spending-policy';

type Role = 'Income' | 'Investments' | 'Savings';
export interface FundingAccount {
  id: string;
  name: string;
  role: 'Investments' | 'Savings' | 'spendable' | 'other';
}
export interface FundingTransaction {
  id: string;
  accountId: string;
  date: string;
  amount: number;
  currency: string;
  type: Type;
  nature: Nature;
  transferId: string | null;
  note: string;
  eligible: boolean;
}
export interface FundingEntry {
  id: string;
  pairedTransactionId?: string;
  date: string;
  group: Role;
  label: string;
  amount: number;
  currency: string;
  note: string;
  activityOnly?: boolean;
}

const tracked = (role: FundingAccount['role'] | undefined): role is 'Investments' | 'Savings' =>
  role === 'Investments' || role === 'Savings';

export function deriveFundingCalendar({
  transactions,
  accounts,
  rules,
  ruleDestinations,
  reinvestments = new Map<string, string>(),
  from,
  to,
}: {
  transactions: FundingTransaction[];
  accounts: FundingAccount[];
  rules: PrincipalTransferRule[];
  ruleDestinations: FundingAccount[];
  reinvestments?: ReadonlyMap<string, string>;
  from: string;
  to: string;
}): FundingEntry[] {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const destinations = new Map(ruleDestinations.map((a) => [a.id, a]));
  const pairs = new Map<string, FundingTransaction[]>();
  for (const tx of transactions)
    if (tx.transferId) {
      const rows = pairs.get(tx.transferId) ?? [];
      rows.push(tx);
      pairs.set(tx.transferId, rows);
    }
  const entries: FundingEntry[] = [];
  const purchases = new Set(reinvestments.values());
  for (const tx of transactions) {
    if (!tx.eligible || tx.date < from || tx.date > to || !(tx.amount > 0)) continue;
    const source = byId.get(tx.accountId);
    if (!source) continue;
    if (source.role === 'Investments') {
      if (purchases.has(tx.id)) continue;
      const pairedTransactionId = reinvestments.get(tx.id);
      if (pairedTransactionId) {
        entries.push({
          id: tx.id,
          pairedTransactionId,
          date: tx.date,
          group: 'Investments',
          label: tx.note || source.name,
          amount: tx.amount,
          currency: tx.currency,
          note: 'Likely reinvestment · ' + source.name,
          activityOnly: true,
        });
        continue;
      }
    }
    const emit = (group: Role, label: string, amount: number, note: string, activityOnly = false) =>
      entries.push({
        id: tx.id,
        date: tx.date,
        group,
        label,
        amount,
        currency: tx.currency,
        note,
        ...(activityOnly ? { activityOnly } : {}),
      });
    if (tx.type === Type.income) {
      // Earned income is not an external contribution, regardless of the receiving account.
      if (!tx.transferId && tx.nature === Nature.not_transfer) {
        if (source.role === 'spendable')
          emit('Income', tx.note || source.name, tx.amount, 'Recorded income · ' + source.name);
        else if (source.role === 'Investments')
          emit('Income', tx.note || source.name, tx.amount, 'Investment income · ' + source.name);
        else if (source.role === 'Savings')
          emit('Income', tx.note || source.name, tx.amount, 'Savings income · ' + source.name);
      }
      continue;
    }
    if (tx.type !== Type.expense || source.role === 'other') continue;
    if (
      isReturnOrAwardDescription(tx.note) &&
      !(source.role === 'Investments' && tx.nature === Nature.not_transfer && !tx.transferId)
    )
      continue;
    if (tx.nature === Nature.transfer_to_portfolio && !tx.transferId) {
      if (source.role !== 'Investments')
        emit(
          'Investments',
          tx.note || 'Portfolio contribution',
          tx.amount,
          'Linked bank-to-portfolio transfer · ' + source.name,
        );
      continue;
    }
    if (tx.transferId) {
      const legs = pairs.get(tx.transferId) ?? [];
      const opposite =
        legs.length === 2
          ? legs.find((row) => row.id !== tx.id && row.eligible && row.type === Type.income)
          : undefined;
      if (!opposite || tx.currency !== opposite.currency || tx.amount !== opposite.amount) continue;
      const destination = byId.get(opposite.accountId);
      if (destination && tracked(destination.role) && source.role !== destination.role)
        emit(destination.role, destination.name, tx.amount, 'Linked account transfer · ' + source.name);
      else if (destination?.role === 'spendable' && tracked(source.role))
        emit(source.role, source.name, -tx.amount, 'Withdrawal to ' + destination.name);
      continue;
    }
    // Posted expenses from an investment account (for example, buying a holding with brokerage
    // cash) are investment activity, not household spending or a new bank contribution.
    if (source.role === 'Investments' && tx.nature === Nature.not_transfer) {
      emit('Investments', tx.note || source.name, tx.amount, 'Investment account activity · ' + source.name, true);
      continue;
    }
    const { rule, conflicting } = selectPrincipalTransferRule(rules, tx.accountId, tx.note, tx.date);
    if (conflicting) continue;
    const destination = rule ? destinations.get(rule.destinationAccountId) : undefined;
    if (rule) {
      if (destination && tracked(destination.role) && source.role !== destination.role)
        emit(destination.role, destination.name, tx.amount, 'Confirmed bank transfer · ' + source.name);
      continue;
    }
    if (
      source.role === 'spendable' &&
      [Nature.not_transfer, Nature.transfer_out_wallet].includes(tx.nature) &&
      isRecognizedBrokeragePayment(tx.note)
    )
      emit(
        'Investments',
        tx.note.trim(),
        tx.amount,
        'Recognized brokerage payment · portfolio assignment not verified',
      );
  }
  return entries.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}
