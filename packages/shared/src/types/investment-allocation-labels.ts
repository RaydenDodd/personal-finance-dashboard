const sectorNames = new Map([
  ['basic materials', 'Materials'],
  ['communication', 'Communication Services'],
  ['communication services', 'Communication Services'],
  ['consumer cyclical', 'Consumer Discretionary'],
  ['consumer defensive', 'Consumer Staples'],
  ['consumer discretionary', 'Consumer Discretionary'],
  ['consumer staples', 'Consumer Staples'],
  ['energy', 'Energy'],
  ['financial services', 'Financials'],
  ['financials', 'Financials'],
  ['health care', 'Health Care'],
  ['healthcare', 'Health Care'],
  ['industrials', 'Industrials'],
  ['information technology', 'Technology'],
  ['materials', 'Materials'],
  ['real estate', 'Real Estate'],
  ['technology', 'Technology'],
  ['utilities', 'Utilities'],
]);

export function sectorName(label: string) {
  const [source, sector, ...extra] = label.split(' · ');
  if (
    extra.length ||
    (sector && !['iShares sector', 'Yahoo Finance', 'GICS', 'Morningstar', 'Stock Analysis', 'ICB'].includes(source!))
  )
    return undefined;
  return sectorNames.get((sector ?? label).trim().toLowerCase());
}

/** Preserve source metadata on holdings. Resolve alternate labels only for allocation buckets. */
export function allocationLabel(mode: string, label: string) {
  if (mode === 'sector') return sectorName(label) ?? label;
  if (mode === 'industry')
    return label.replace(/^(Stock Analysis|Yahoo Finance|Morningstar|iShares industry|GICS|ICB) · /, '');
  if (mode === 'marketCap')
    return (
      new Map([
        ['Giant', 'Large cap'],
        ['Large', 'Large cap'],
        ['Medium', 'Mid cap'],
        ['Mid', 'Mid cap'],
        ['Small', 'Small cap'],
        ['Micro', 'Micro cap'],
      ]).get(label) ?? label
    );
  if (mode === 'region')
    return (
      new Map([
        ['Europe Developed', 'Europe'],
        ['Europe Emerging', 'Europe'],
        ['United Kingdom', 'Europe'],
        ['Asia Developed', 'Asia'],
        ['Asia Emerging', 'Asia'],
        ['Japan', 'Asia'],
        ['Australasia', 'Oceania'],
        ['Latin America', 'Latin America & Caribbean'],
        ['Africa/Middle East', 'Africa & Middle East'],
      ]).get(label) ?? label
    );
  return label;
}
