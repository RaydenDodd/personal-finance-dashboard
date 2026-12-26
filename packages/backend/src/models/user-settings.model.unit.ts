import { SUPPORTED_LOCALES } from '@bt/shared/i18n/locales';
import { describe, expect, it } from '@jest/globals';

import { mergeIntoStoredSettings } from '../services/user-settings/service-owned-slices';
import { DEFAULT_SETTINGS, ZodSettingsPatchSchema, ZodSettingsSchema } from './user-settings.model';

describe('page layout settings', () => {
  it('keeps reversible portfolio visibility separate from layouts and accepts restoring all', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    const stored = ZodSettingsSchema.parse({
      ui: { hiddenPortfolioIds: [id], pageLayouts: { income: { widgets: [] } } },
    });
    const incoming = ZodSettingsPatchSchema.parse({ ui: { hiddenPortfolioIds: [] } });
    const merged = ZodSettingsSchema.parse(mergeIntoStoredSettings({ stored, incoming }));
    expect(merged.ui?.hiddenPortfolioIds).toEqual([]);
    expect(merged.ui?.pageLayouts).toEqual(stored.ui?.pageLayouts);
    expect(ZodSettingsPatchSchema.safeParse({ ui: { hiddenPortfolioIds: ['invalid'] } }).success).toBe(false);
  });
  it('accepts independent income and personal layouts using the existing widget schema', () => {
    const settings = ZodSettingsSchema.parse({
      ui: {
        pageLayouts: {
          income: { widgets: [{ widgetId: 'allocation', colSpan: 3 }] },
          personalFinance: { widgets: [{ widgetId: 'history', colSpan: 2 }] },
        },
      },
    });
    expect(settings.ui?.pageLayouts?.income?.widgets?.[0]?.widgetId).toBe('allocation');
    expect(settings.ui?.pageLayouts?.personalFinance?.widgets?.[0]?.colSpan).toBe(2);
  });
  it('patches one page without replacing other layouts or unrelated presentation settings', () => {
    const stored = ZodSettingsSchema.parse({
      dashboard: { widgets: [{ widgetId: 'balance-trend', colSpan: 2 }] },
      ui: {
        transactionsTable: { visibleColumns: ['date'], columnOrder: ['date'] },
        pageLayouts: { income: { widgets: [{ widgetId: 'summary', colSpan: 3 }] } },
      },
    });
    const patch = ZodSettingsPatchSchema.parse({
      ui: { pageLayouts: { personalFinance: { widgets: [{ widgetId: 'history', colSpan: 3 }] } } },
    });
    const merged = ZodSettingsSchema.parse(mergeIntoStoredSettings({ stored, incoming: patch }));
    // The grid backfills a stable ID for a legacy widget even on a page-only patch.
    expect(merged.dashboard).toEqual({ widgets: [{ id: 'balance-trend', widgetId: 'balance-trend', colSpan: 2 }] });
    expect(merged.ui?.transactionsTable).toEqual(stored.ui?.transactionsTable);
    expect(merged.ui?.pageLayouts?.income).toEqual(stored.ui?.pageLayouts?.income);
    expect(merged.ui?.pageLayouts?.personalFinance?.widgets?.[0]?.widgetId).toBe('history');
    expect(ZodSettingsPatchSchema.parse({ ui: {} }).ui).toEqual({});
  });
  it('rejects invalid block sizes before they can reach the stored preferences', () => {
    expect(
      ZodSettingsPatchSchema.safeParse({
        ui: { pageLayouts: { income: { widgets: [{ widgetId: 'allocation', colSpan: 9 }] } } },
      }).success,
    ).toBe(false);
  });
});

describe('credit card cap confirmations', () => {
  it('patches one cap timestamp and clears it without removing a different cap', () => {
    const dining = '00000000-0000-4000-8000-000000000001:2026-Q4:Dining';
    const retail = '00000000-0000-4000-8000-000000000002:2026:U.S. online retail';
    const confirmedAt = '2026-12-07T01:15:21.000Z';
    const stored = ZodSettingsSchema.parse({ creditCardCapConfirmations: { [retail]: confirmedAt } });
    const record = ZodSettingsPatchSchema.parse({ creditCardCapConfirmations: { [dining]: confirmedAt } });
    const saved = ZodSettingsSchema.parse(mergeIntoStoredSettings({ stored, incoming: record }));
    expect(saved.creditCardCapConfirmations).toEqual({ [retail]: confirmedAt, [dining]: confirmedAt });

    const clear = ZodSettingsPatchSchema.parse({ creditCardCapConfirmations: { [dining]: null } });
    const cleared = ZodSettingsSchema.parse(mergeIntoStoredSettings({ stored: saved, incoming: clear }));
    expect(cleared.creditCardCapConfirmations).toEqual({ [retail]: confirmedAt, [dining]: null });
    expect(ZodSettingsPatchSchema.safeParse({ creditCardCapConfirmations: { [dining]: '2026-12-06' } }).success).toBe(
      false,
    );
  });
});

describe('weekly transaction email settings', () => {
  it('supports independent enable and disable preference updates', () => {
    const enabled = ZodSettingsSchema.parse({ weeklyTransactionEmail: true });
    const disabledPatch = ZodSettingsPatchSchema.parse({ weeklyTransactionEmail: false });
    const disabled = ZodSettingsSchema.parse(mergeIntoStoredSettings({ stored: enabled, incoming: disabledPatch }));
    expect(disabled.weeklyTransactionEmail).toBe(false);
    expect(ZodSettingsPatchSchema.parse({ weeklyTransactionEmail: true }).weeklyTransactionEmail).toBe(true);
    expect(DEFAULT_SETTINGS.weeklyTransactionEmail).toBe(true);
  });

  it('uses the account email unless a valid report recipient is selected', () => {
    expect(
      ZodSettingsPatchSchema.parse({ weeklyTransactionEmailRecipient: null }).weeklyTransactionEmailRecipient,
    ).toBeNull();
    expect(
      ZodSettingsPatchSchema.parse({ weeklyTransactionEmailRecipient: 'reports@example.com' })
        .weeklyTransactionEmailRecipient,
    ).toBe('reports@example.com');
    expect(ZodSettingsPatchSchema.safeParse({ weeklyTransactionEmailRecipient: 'not-an-email' }).success).toBe(false);
  });
});

describe('ZodSettingsSchema – locale field', () => {
  it('accepts English locale', () => {
    const result = ZodSettingsSchema.safeParse({ locale: SUPPORTED_LOCALES.ENGLISH });
    expect(result.success).toBe(true);
  });

  it('accepts Ukrainian locale', () => {
    const result = ZodSettingsSchema.safeParse({ locale: SUPPORTED_LOCALES.UKRAINIAN });
    expect(result.success).toBe(true);
  });

  it.each(Object.values(SUPPORTED_LOCALES))('accepts every supported locale (%s)', (locale) => {
    const result = ZodSettingsSchema.safeParse({ locale });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.locale).toBe(locale);
  });

  it('rejects an unsupported locale', () => {
    const result = ZodSettingsSchema.safeParse({ locale: 'xx' });
    expect(result.success).toBe(false);
  });

  it('defaults to English when locale is omitted', () => {
    const result = ZodSettingsSchema.safeParse({});
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.locale).toBe(SUPPORTED_LOCALES.ENGLISH);
  });
});

describe('ZodSettingsPatchSchema – locale field', () => {
  it('accepts English locale', () => {
    const result = ZodSettingsPatchSchema.safeParse({ locale: SUPPORTED_LOCALES.ENGLISH });
    expect(result.success).toBe(true);
  });

  it('accepts Ukrainian locale', () => {
    const result = ZodSettingsPatchSchema.safeParse({ locale: SUPPORTED_LOCALES.UKRAINIAN });
    expect(result.success).toBe(true);
  });

  it.each(Object.values(SUPPORTED_LOCALES))('accepts every supported locale (%s)', (locale) => {
    const result = ZodSettingsPatchSchema.safeParse({ locale });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.locale).toBe(locale);
  });

  it('rejects an unsupported locale', () => {
    const result = ZodSettingsPatchSchema.safeParse({ locale: 'xx' });
    expect(result.success).toBe(false);
  });

  it('omits locale when not provided (patch schema has no default)', () => {
    const result = ZodSettingsPatchSchema.safeParse({});
    expect(result.success).toBe(true);
    // Patch schema intentionally has no default – absent locale stays undefined
    // so the deep-merge preserves the stored value instead of clobbering it
    if (result.success) expect(result.data.locale).toBeUndefined();
  });
});
