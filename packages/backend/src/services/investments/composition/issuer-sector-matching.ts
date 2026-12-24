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

// Some issuer files abbreviate or truncate the legal name. This key is only
// for a company's sector and country, never a security identity or a price.
function companyName(name: string) {
  return baseIssuerName(
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/^THE\s+/, '')
      .replace(/\bPPTYS\b/g, 'PROPERTIES')
      .replace(/\b(?:COR|PBC|COS|COMPANIES|REIT)\b/g, '')
      .replace(/\.COM\b/g, '')
      .replace(/\bAND\b/g, ''),
  ).replace(/(HOLDINGS|GROUP)$/, '');
}

type Match = { entry: IssuerSectorEntry; catalog: IssuerSectorCatalog };
type Company = { id: string; name?: string; symbol?: string; country?: string };
type NativeCompany = NativeIdentity & {
  companyClassifications?: { observedAt?: string | null; providerSymbol?: string | null } | null;
};

function issuerOnly(row: Company, security: NativeCompany | undefined, matches: Match[]) {
  const name = security?.name ?? row.name;
  if (!name || !matches.length) return;
  if (security) {
    if (security.cusip || security.isin || security.currencyCode !== 'USD') return;
    const profile = security.companyClassifications;
    const confirmedSymbol =
      !security.exchangeMic &&
      !security.exchangeAcronym &&
      profile?.observedAt &&
      profile.providerSymbol === security.symbol;
    if (!usVenue(security.exchangeMic) && !usVenue(security.exchangeAcronym) && !confirmedSymbol) return;
  } else {
    // A constituent with its own identifier must already have an issuer country.
    // A different CUSIP disqualifies even a same-name, same-ticker listing.
    if (
      row.country !== 'US' ||
      !strongId(row) ||
      matches.some(({ entry }) => strongId(entry) && strongId(entry) !== strongId(row))
    )
      return;
  }
  const key = companyName(name);
  if (!key || matches.some(({ entry }) => companyName(entry.name) !== key)) return;
  const first = matches[0]!.entry;
  if (!first.country || (!security && first.country !== 'United States')) return;
  if (matches.some(({ entry }) => entry.country !== first.country || entry.sector !== first.sector)) return;
  return matches.toSorted((a, b) => b.catalog.asOf.localeCompare(a.catalog.asOf))[0];
}

/** Only enrich known companies. Catalog holdings never contribute quantities or dollars. */
export function applyIssuerSectors(
  rows: (Pick<InvestmentClassification, 'sector' | 'country' | 'classificationSources'> & Company)[],
  securities: NativeCompany[],
  catalogs: IssuerSectorCatalog[],
) {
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
    if (!match) {
      if (row.country && row.sector) continue;
      const key = tickerKey(security?.symbol ?? row.symbol);
      const issuer = key && issuerOnly(row, security, [...(byTicker.get(key)?.values() ?? [])]);
      if (!issuer) continue;
      const source = 'iShares · issuer name and ticker · ' + issuer.catalog.asOf + ' · ' + issuer.catalog.sourceUrl;
      row.classificationSources ??= {};
      if (!row.country && issuer.entry.country) {
        row.country = issuer.entry.country;
        row.classificationSources.country = source;
      }
      if (!row.sector) {
        row.sector = 'iShares sector · ' + issuer.entry.sector;
        row.classificationSources.sector = source;
      }
      continue;
    }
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
