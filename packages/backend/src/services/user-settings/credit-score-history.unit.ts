import { type CreditScoreObservation } from '@bt/shared/types';
import { describe, expect, it, jest } from '@jest/globals';
import UserSettings, { type SettingsSchema } from '@models/user-settings.model';

import { getCreditScoreHistory, removeCreditScoreObservation, saveCreditScoreHistory } from './credit-score-history';
import { getOrCreateUserSettings } from './get-or-create-user-settings';
import { redactKeyMaterial } from './redact-key-material';
import { stripServiceOwnedSlices } from './service-owned-slices';

jest.mock('@models/user-settings.model', () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock('./get-or-create-user-settings', () => ({ getOrCreateUserSettings: jest.fn() }));
jest.mock('../common/with-transaction', () => ({ withTransaction: (handler: unknown) => handler }));

const older: CreditScoreObservation = { source: 'creditwise', date: '2026-10-15', score: 724 };
const newer: CreditScoreObservation = { source: 'creditwise', date: '2026-12-05', score: 749 };
const amex: CreditScoreObservation = { source: 'amex', date: newer.date, score: 736 };

describe('private FICO score history', () => {
  it('upserts by source and date while preserving separate sources and unrelated settings', async () => {
    const row = { settings: { includeCreditLimitInStats: true, creditScoreHistory: [newer] }, update: jest.fn() };
    jest.mocked(getOrCreateUserSettings).mockResolvedValueOnce([row as unknown as UserSettings, false]);
    const corrected = { ...newer, score: 752 };
    const result = await saveCreditScoreHistory({ userId: 3, observations: [corrected, older, amex, corrected] });
    expect(getOrCreateUserSettings).toHaveBeenCalledWith({ userId: 3 });
    expect(result).toEqual([older, amex, corrected]);
    expect(row.update).toHaveBeenCalledWith({
      settings: { includeCreditLimitInStats: true, creditScoreHistory: result },
    });
  });

  it('loads only the signed-in user history and removes only the requested source and date', async () => {
    const row = { settings: { creditScoreHistory: [older, newer, amex] }, update: jest.fn() };
    jest.mocked(UserSettings.findOne).mockResolvedValueOnce(row as unknown as UserSettings);
    expect(await getCreditScoreHistory({ userId: 3 })).toEqual([older, newer, amex]);
    expect(UserSettings.findOne).toHaveBeenLastCalledWith({ where: { userId: 3 }, attributes: ['settings'] });

    jest.mocked(UserSettings.findOne).mockResolvedValueOnce(row as unknown as UserSettings);
    expect(await removeCreditScoreObservation({ userId: 3, entry: newer })).toEqual([older, amex]);
    expect(UserSettings.findOne).toHaveBeenLastCalledWith({ where: { userId: 3 }, lock: true });
    expect(row.update).toHaveBeenCalledWith({ settings: { creditScoreHistory: [older, amex] } });
  });

  it('keeps credit scores out of general settings reads and writes', () => {
    const settings = { creditScoreHistory: [newer], includeCreditLimitInStats: true } as SettingsSchema;
    expect(redactKeyMaterial({ settings })).toEqual({ includeCreditLimitInStats: true });
    expect(stripServiceOwnedSlices({ settings })).toEqual({ includeCreditLimitInStats: true });
  });
});
