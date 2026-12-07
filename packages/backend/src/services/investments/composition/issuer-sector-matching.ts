import type { InvestmentClassification } from '@bt/shared/types/investment-analytics';

import { baseIssuerName, issuerName, strongId, tickerKey, usVenue, type NativeIdentity } from './identities';

export interface IssuerSectorEntry {
  id: string;
  symbol: string;
  name: string;
  currencyCode: string;
  exchange?: string;
  sector: string;
  country?: string;
}
export interface IssuerSectorCatalog {
  sourceUrl: string;
  identityUrl: string;
  asOf: string;
  sha256: string;
  entries: IssuerSectorEntry[];
}

/** Only enrich known companies. Catalog holdings never contribute quantities or dollars. */
export function applyIssuerSectors(
  rows: (Pick<InvestmentClassification, 'sector' | 'country' | 'classificationSources'> & { id: string })[],
  securities: NativeIdentity[],
  catalogs: IssuerSectorCatalog[],
) {
  type Match = { entry: IssuerSectorEntry; catalog: IssuerSectorCatalog };
  const byId = new Map<string, Match>();
  const byTicker = new Map<string, Map<string, Match>>();
  // Newer observations win for the same instrument. Use source order for equal dates.
  for (const catalog of catalogs.toSorted((a, b) => a.asOf.localeCompare(b.asOf))) {
    for (const entry of catalog.entries) {
      const match = { entry, catalog };
      byId.set(entry.id, match);
      const key = tickerKey(entry.symbol);
      const matches = byTicker.get(key) ?? new Map<string, Match>();
      matches.set(entry.id, match);
      byTicker.set(key, matches);
    }
  }
  const native = new Map(securities.map((s) => [s.id, s]));
  const confirmedIdentities = new Map<string, string>();
  for (const row of rows) {
    const security = native.get(row.id);
    const id = security ? strongId(security) : row.id;
    let match = id ? byId.get(id) : undefined;
    if (
      !match &&
      !id &&
      security &&
      !security.cusip &&
      !security.isin &&
      security.name &&
      security.currencyCode === 'USD' &&
      (usVenue(security.exchangeMic) || usVenue(security.exchangeAcronym))
    ) {
      const candidates = [...(byTicker.get(tickerKey(security.symbol))?.values() ?? [])].filter(
        ({ entry }) =>
          entry.currencyCode === 'USD' &&
          usVenue(entry.exchange) &&
          (/\bCLASS\s+[A-Z]\b/i.test(security.name!)
            ? issuerName(entry.name) === issuerName(security.name!)
            : baseIssuerName(entry.name) === baseIssuerName(security.name!)),
      );
      if (candidates.length === 1) match = candidates[0];
    }
    if (!match) continue;
    confirmedIdentities.set(row.id, match.entry.id);
    // The current chart uses the same issuer observation for direct and indirect exposure.
    // Original issuer classifications and weights remain in their dated snapshots.
    row.sector = `iShares sector · ${match.entry.sector}`;
    const detail = `iShares · as of ${match.catalog.asOf} · ${match.catalog.sourceUrl} · identifier reference ${match.catalog.identityUrl}`;
    row.classificationSources = {
      ...row.classificationSources,
      sector: detail,
    };
    if (!row.country && match.entry.country) {
      row.country = match.entry.country;
      row.classificationSources.country = detail;
    }
  }
  return confirmedIdentities;
}
