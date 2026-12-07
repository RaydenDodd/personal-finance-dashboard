import { logger } from '@js/utils/logger';
import { redisClient } from '@root/redis-client';
import { createHash } from 'node:crypto';

import { fetchIssuerFile } from './issuer-sector-catalog';
import { parseStyleConstituents } from './parsers';

const KEY = 'investment:issuer-style:v1';
const GROUPS = [
  { index: '500', size: 'Large cap', growth: 'SPYG', value: 'SPYV' },
  { index: '400', size: 'Mid cap', growth: 'MDYG', value: 'MDYV' },
  { index: '600', size: 'Small cap', growth: 'SLYG', value: 'SLYV' },
] as const;
const fileUrl = (symbol: string) =>
  `https://www.ssga.com/library-content/products/fund-data/etfs/us/holdings-daily-us-en-${symbol.toLowerCase()}.xlsx`;

interface StyleClassification {
  marketCap: string;
  style: 'Growth' | 'Value' | 'Blend';
  evidence: string;
}

type StyleCatalog = Record<string, StyleClassification>;

export async function loadIssuerStyles(): Promise<StyleCatalog> {
  try {
    const data = await redisClient.hget(KEY, 'data');
    return data ? (JSON.parse(data) as StyleCatalog) : {};
  } catch {
    return {};
  }
}

export async function issuerStyleRevision() {
  return (await redisClient.hget(KEY, 'revision').catch(() => null)) ?? '';
}

/** Presence in both same-date funds means blend under the S&P style methodology. */
export function styleMembership(growth: ReadonlySet<string>, value: ReadonlySet<string>) {
  return [...new Set([...growth, ...value])].map(
    (id) =>
      ({
        id,
        style: growth.has(id) ? (value.has(id) ? 'Blend' : 'Growth') : 'Value',
      }) as const,
  );
}

export async function refreshIssuerStyles() {
  try {
    // The source publishes daily and membership rarely changes. Check at most weekly.
    if (!(await redisClient.set(`${KEY}:attempt`, '1', 'EX', 7 * 86400, 'NX'))) return;
    const entries: StyleCatalog = {};
    const conflicts = new Set<string>();
    let oldest = '';
    for (const { index, size, growth, value } of GROUPS) {
      const [g, v] = await Promise.all(
        [growth, value].map(async (symbol, i) =>
          parseStyleConstituents(
            await fetchIssuerFile(fileUrl(symbol)),
            symbol,
            new RegExp(`S&P\\s+${index}.*${i === 0 ? 'Growth' : 'Value'}`, 'i'),
          ),
        ),
      );
      if (g!.asOf !== v!.asOf || g!.ids.size < 100 || v!.ids.size < 100)
        throw new Error(`Incomplete or differently dated source documents for ${size}.`);
      if (!oldest || oldest > g!.asOf) oldest = g!.asOf;
      const evidence = `S&P ${index} style index membership · State Street ${growth}/${value} holdings · ${g!.asOf}`;
      for (const { id, style } of styleMembership(g!.ids, v!.ids)) {
        if (entries[id] && entries[id].marketCap !== size) conflicts.add(id);
        entries[id] = { marketCap: size, style, evidence };
      }
    }
    for (const id of conflicts) delete entries[id];
    if (Object.keys(entries).length < 1200) throw new Error('Style coverage is incomplete.');
    const priorDate = await redisClient.hget(KEY, 'asOf');
    if (priorDate && priorDate > oldest) return;
    const data = JSON.stringify(entries);
    const revision = createHash('sha256').update(data).digest('hex');
    await redisClient.hset(KEY, 'data', data, 'revision', revision, 'asOf', oldest);
    logger.info(`[investment-allocations] Loaded size and style for ${Object.keys(entries).length} public companies.`);
  } catch (error) {
    logger.info('[investment-allocations] Style refresh failed. Retained the last valid catalog.', {
      reason: error instanceof Error ? error.message.slice(0, 160) : 'unknown',
    });
  }
}
