import { easternDate } from '@bt/shared/types/investment-market';
import { logger } from '@js/utils/logger';
import { redisClient } from '@root/redis-client';

import type { IssuerSectorCatalog } from './issuer-sector-matching';
import { parseIssuerSectorFiles } from './parsers';

const SOURCES = {
  IWV: {
    sourceUrl: 'https://www.ishares.com/us/products/239714/ishares-russell-3000-etf/latest-holdings.csv',
    identityUrl: 'https://www.ssga.com/library-content/products/fund-data/etfs/us/holdings-daily-us-en-sptm.xlsx',
  },
  ACWI: {
    sourceUrl: 'https://www.ishares.com/us/products/239600/ishares-msci-acwi-etf/latest-holdings.csv',
    identityUrl: 'https://www.ssga.com/library-content/products/fund-data/etfs/us/holdings-daily-us-en-spgm.xlsx',
  },
} as const;
const symbols = Object.keys(SOURCES) as (keyof typeof SOURCES)[];
const KEY = 'investment:issuer-sector-catalog:v1';
const MAX_BYTES = 2 * 1024 * 1024;
const ATTEMPT_TTL_SECONDS = 36 * 60 * 60;
const dataFields = symbols.map((symbol) => `${symbol}:data`);
const hashFields = symbols.map((symbol) => `${symbol}:hash`);

export async function issuerSectorRevision() {
  try {
    return (await redisClient.hmget(KEY, ...hashFields)).join(':');
  } catch {
    return '';
  }
}

export async function loadIssuerSectorCatalogs(): Promise<IssuerSectorCatalog[]> {
  try {
    const entries = await redisClient.hmget(KEY, ...dataFields);
    return entries.flatMap((entry) => (entry ? [JSON.parse(entry) as IssuerSectorCatalog] : []));
  } catch {
    return [];
  }
}

export async function fetchIssuerFile(url: string) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok || !response.body) throw new Error(`Issuer download returned HTTP ${response.status}.`);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new Error('Issuer download exceeds the size limit.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function refreshIssuerSectorCatalogs() {
  const today = easternDate();
  for (const symbol of symbols) {
    try {
      // Dedupe across restarts/replicas. Failed requests get the same daily backoff.
      if (!(await redisClient.set(`${KEY}:attempt:${symbol}:${today}`, '1', 'EX', ATTEMPT_TTL_SECONDS, 'NX'))) continue;
      const { sourceUrl, identityUrl } = SOURCES[symbol];
      const [classifications, identifiers] = await Promise.all([
        fetchIssuerFile(sourceUrl),
        fetchIssuerFile(identityUrl),
      ]);
      const catalog = {
        ...(await parseIssuerSectorFiles({ classifications, identifiers, symbol })),
        sourceUrl,
        identityUrl,
      };
      if (
        catalog.entries.length < 1000 ||
        catalog.entries.filter((entry) => !entry.id.startsWith('listing:')).length < 500
      )
        throw new Error('Issuer catalog is incomplete.');
      const old = await redisClient.hget(KEY, `${symbol}:data`);
      const previous = old ? (JSON.parse(old) as IssuerSectorCatalog) : null;
      if (previous && (previous.asOf > catalog.asOf || previous.sha256 === catalog.sha256)) continue;
      await redisClient.hset(KEY, `${symbol}:data`, JSON.stringify(catalog), `${symbol}:hash`, catalog.sha256);
      logger.info(
        `[investment-sectors] Refreshed ${symbol} sectors for ${catalog.entries.length} securities as of ${catalog.asOf}.`,
      );
    } catch (error) {
      logger.info(`[investment-sectors] ${symbol} refresh failed. Retained the last valid catalog.`, {
        reason: error instanceof Error ? error.message.slice(0, 150) : 'unknown',
      });
    }
  }
}
