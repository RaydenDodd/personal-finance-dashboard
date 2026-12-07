import { easternDate } from '@bt/shared/types/investment-market';
import { SECURITY_PROVIDER } from '@bt/shared/types/investments';
import { logger } from '@js/utils/logger';
import { redisClient } from '@root/redis-client';
import { setTimeout as sleep } from 'node:timers/promises';

import { dataProviderFactory } from '../data-providers';
import { toProviderSymbol } from '../data-providers/base-provider';
import { usVenue } from './identities';
import type { IssuerSectorCatalog } from './issuer-sector-matching';

const KEY = 'investment:issuer-industries:v1';
const REQUESTS_PER_DAY = 36;
const MAX_SOURCE_LISTINGS = 240;
const DAY = 86400000;

type IndustryProfile = { industry?: string; symbol: string; observedAt?: string; triedAt: number };
type IndustryProfiles = Record<string, IndustryProfile>;

export async function issuerIndustryRevision() {
  return (await redisClient.hget(KEY, 'revision').catch(() => null)) ?? '';
}

export async function loadIssuerIndustries(): Promise<IndustryProfiles> {
  try {
    const data = await redisClient.hget(KEY, 'data');
    return data ? (JSON.parse(data) as IndustryProfiles) : {};
  } catch {
    return {};
  }
}

export async function refreshIssuerIndustries(catalogs: IssuerSectorCatalog[]) {
  try {
    // Query public reference constituents only. Work through missing profiles first.
    const candidates = new Map(
      catalogs.flatMap((catalog) =>
        catalog.entries
          .filter((row) => row.id.startsWith('cusip:') && row.currencyCode === 'USD' && usVenue(row.exchange))
          .slice(0, MAX_SOURCE_LISTINGS / 2)
          .map((row) => [row.id, row] as const),
      ),
    );
    if (!candidates.size) return;
    if (!(await redisClient.set(`${KEY}:attempt:${easternDate()}`, '1', 'EX', 36 * 3600, 'NX'))) return;
    const provider = dataProviderFactory.getProvider(SECURITY_PROVIDER.yahoo);
    const previous = await loadIssuerIndustries();
    const profiles: IndustryProfiles = {};
    const now = Date.now();
    for (const id of candidates.keys()) if (previous[id]) profiles[id] = previous[id];
    const due = [...candidates.values()]
      .filter(({ id }) => now - (profiles[id]?.triedAt ?? 0) >= (profiles[id]?.industry ? 30 : 7) * DAY)
      .toSorted((a, b) => (profiles[a.id]?.triedAt ?? 0) - (profiles[b.id]?.triedAt ?? 0))
      .slice(0, REQUESTS_PER_DAY);
    let added = 0;
    for (const row of due) {
      const symbol = row.symbol.replace(/[ .]/g, '-');
      const profile = { symbol, ...profiles[row.id], triedAt: now };
      profiles[row.id] = profile;
      try {
        const result = await provider.getCompanyClassifications(toProviderSymbol(symbol), {
          usIssuerName: row.name,
        });
        if (result?.industry) {
          profiles[row.id] = { ...profile, symbol, industry: result.industry, observedAt: new Date().toISOString() };
          added++;
        }
      } catch {
        // Stop on a provider error (including throttling) and retain usable profiles.
        break;
      }
      await sleep(600);
    }
    const before = JSON.stringify(Object.entries(previous).map(([id, p]) => [id, p.industry]));
    const after = JSON.stringify(Object.entries(profiles).map(([id, p]) => [id, p.industry]));
    if (before === after) await redisClient.hset(KEY, 'data', JSON.stringify(profiles));
    else await redisClient.hset(KEY, 'data', JSON.stringify(profiles), 'revision', String(now));
    if (due.length) logger.info(`[investment-allocations] Refreshed industry for ${added} public companies.`);
  } catch (error) {
    logger.info('[investment-allocations] Industry refresh incomplete. Retained cached profiles.', {
      reason: error instanceof Error ? error.name : 'unknown',
    });
  }
}
