import { CREDIT_SCORE_HISTORY_LIMIT, type CreditScoreObservation } from '@bt/shared/types';
import { ValidationError } from '@js/errors';
import UserSettings from '@models/user-settings.model';

import { withTransaction } from '../common/with-transaction';
import { getOrCreateUserSettings } from './get-or-create-user-settings';

const historyKey = ({ source, date }: Pick<CreditScoreObservation, 'source' | 'date'>) => `${source}:${date}`;

export const getCreditScoreHistory = async ({ userId }: { userId: number }) => {
  const row = await UserSettings.findOne({ where: { userId }, attributes: ['settings'] });
  return row?.settings.creditScoreHistory ?? [];
};

export const saveCreditScoreHistory = withTransaction(
  async ({ userId, observations }: { userId: number; observations: CreditScoreObservation[] }) => {
    const [row] = await getOrCreateUserSettings({ userId });
    const history = new Map((row.settings.creditScoreHistory ?? []).map((entry) => [historyKey(entry), entry]));
    for (const observation of observations) history.set(historyKey(observation), observation);
    if (history.size > CREDIT_SCORE_HISTORY_LIMIT) {
      throw new ValidationError({ message: 'Credit score history is full.' });
    }

    const entries = [...history.values()].sort(
      (a, b) => a.date.localeCompare(b.date) || a.source.localeCompare(b.source),
    );
    await row.update({ settings: { ...row.settings, creditScoreHistory: entries } });
    return entries;
  },
);

export const removeCreditScoreObservation = withTransaction(
  async ({ userId, entry }: { userId: number; entry: Pick<CreditScoreObservation, 'source' | 'date'> }) => {
    const row = await UserSettings.findOne({ where: { userId }, lock: true });
    if (!row?.settings.creditScoreHistory) return [];
    const entries = row.settings.creditScoreHistory.filter((item) => historyKey(item) !== historyKey(entry));
    await row.update({ settings: { ...row.settings, creditScoreHistory: entries } });
    return entries;
  },
);
