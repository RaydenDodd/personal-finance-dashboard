import ExcelJS from 'exceljs';

import { applyIssuerSectors, type IssuerSectorCatalog } from './issuer-sector-matching';
import { parseIssuerSectorFiles } from './parsers';

const asOf = '2026-01-10';
const sourceUrl = 'https://example.test/issuer.xlsx';
const entry = {
  id: 'cusip:037833100',
  symbol: 'AAPL',
  name: 'Apple Inc',
  currencyCode: 'USD',
  exchange: 'NASDAQ',
  sector: 'Information Technology',
  country: 'United States',
};
const identityUrl = 'https://example.test/identifiers.xlsx';
const catalog: IssuerSectorCatalog = { asOf, sourceUrl, identityUrl, sha256: 'hash', entries: [entry] };

describe('issuer sector catalog', () => {
  it('classifies both a fund constituent and a direct holding using strong identity', () => {
    const rows = [
      { id: entry.id, sector: 'Unknown (conflicting classifications)', country: 'US', totalValue: '250' },
      { id: 'apple-native', sector: undefined, totalValue: '100' },
      { id: 'unknown:fund', sector: undefined, totalValue: '12' },
    ];
    applyIssuerSectors(rows, [{ id: 'apple-native', isin: 'US0378331005', currencyCode: 'USD' }], [catalog]);
    expect(rows.slice(0, 2)).toEqual([
      expect.objectContaining({ sector: 'iShares sector · Information Technology', country: 'US', totalValue: '250' }),
      expect.objectContaining({
        sector: 'iShares sector · Information Technology',
        country: 'United States',
        totalValue: '100',
      }),
    ]);
    expect(rows[0]).toHaveProperty(
      'classificationSources.sector',
      `iShares · as of ${asOf} · ${sourceUrl} · identifier reference ${identityUrl}`,
    );
    expect(rows[2]).toEqual({ id: 'unknown:fund', sector: undefined, totalValue: '12' });
  });

  it('requires an unambiguous issuer, ticker, currency and US venue when the direct holding lacks strong identity', () => {
    const rows = ['matched', 'different-issuer', 'different-venue', 'different-cusip'].map((id) => ({
      id,
      sector: undefined,
    }));
    const listing = { symbol: 'AAPL', name: 'Apple Inc.', currencyCode: 'USD', exchangeMic: 'XNAS' };
    applyIssuerSectors(
      rows,
      [
        { ...listing, id: 'matched' },
        { ...listing, id: 'different-issuer', name: 'Another Company' },
        { ...listing, id: 'different-venue', exchangeMic: 'XLON' },
        { ...listing, id: 'different-cusip', cusip: '111111111' },
      ],
      [catalog],
    );
    expect(rows.map((row) => row.sector)).toEqual([
      'iShares sector · Information Technology',
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('uses corroborated issuer attributes without joining instruments or overriding an existing sector', () => {
    const rows = [
      { id: 'local', sector: 'Verified sector' },
      { id: 'foreign' },
      { id: 'cusip:222222222', symbol: 'HLT', name: 'Hilton Worldwide', country: 'US' },
    ];
    const identity = applyIssuerSectors(
      rows,
      [
        { id: 'local', name: 'Example Properties Inc.', symbol: 'EX', currencyCode: 'USD', exchangeMic: 'XNYS' },
        { id: 'foreign', name: 'Canadian Example Limited', symbol: 'CA', currencyCode: 'USD', exchangeMic: 'XNYS' },
      ],
      [
        {
          ...catalog,
          entries: [
            { ...entry, id: 'listing:NYSE:USD:EX', symbol: 'EX', name: 'EXAMPLE PPTYS INC' },
            {
              ...entry,
              id: 'listing:TSX:CAD:CA',
              symbol: 'CA',
              name: 'Canadian Example',
              currencyCode: 'CAD',
              country: 'Canada',
              exchange: 'Toronto',
            },
            {
              ...entry,
              id: 'listing:NYSE:USD:HLT',
              symbol: 'HLT',
              name: 'Hilton Worldwide Holdings',
              sector: 'Consumer Discretionary',
            },
          ],
        },
      ],
    );
    expect(identity.size).toBe(0);
    expect(rows[0]).toMatchObject({ country: 'United States', sector: 'Verified sector' });
    expect(rows[1]).toMatchObject({ country: 'Canada' });
    expect(rows[2]).toMatchObject({ sector: 'iShares sector · Consumer Discretionary' });
  });

  it('rejects conflicting issuer observations despite matching abbreviations', () => {
    const rows = [{ id: 'local' }];
    applyIssuerSectors(
      rows,
      [{ id: 'local', name: 'Example Properties Inc.', symbol: 'EX', currencyCode: 'USD', exchangeMic: 'XNYS' }],
      [
        {
          ...catalog,
          entries: ['Canada', 'United States'].map((country) => ({
            ...entry,
            id: 'listing:' + country,
            symbol: 'EX',
            name: 'EXAMPLE PPTYS INC',
            country,
          })),
        },
      ],
    );
    expect(rows).toEqual([{ id: 'local' }]);
  });

  it('joins dated classification and identifier files by ticker, currency and issuer name', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('holdings');
    sheet.addRows([
      ['Fund Name:', 'State Street SPDR Portfolio S&P 1500 Composite Stock Market ETF'],
      ['Ticker Symbol:', 'SPTM'],
      ['Holdings:', `As of ${asOf}`],
      ['Name', 'Ticker', 'Identifier', 'Weight', 'Sector', 'Local Currency'],
      ['Apple Inc', 'AAPL', '037833100', '7', '-', 'USD'],
      ['US DOLLAR', 'USD', '012345678', '1', '-', 'USD'],
    ]);
    const identifiers = Buffer.from(await workbook.xlsx.writeBuffer());
    const classifications = Buffer.from(
      [
        'iShares Russell 3000 ETF',
        `Fund Holdings as of,${asOf}`,
        'Ticker,Name,Sector,Asset Class,Weight (%),Location,Exchange,Market Currency',
        'AAPL,APPLE,Information Technology,Equity,7,United States,NASDAQ,USD',
        'USD,USD CASH,Cash and/or Derivatives,Cash,1,United States,-,USD',
        'AAPL,ANOTHER COMPANY,Energy,Equity,1,United States,NYSE,USD',
      ].join('\n'),
    );
    const result = await parseIssuerSectorFiles({ classifications, identifiers, symbol: 'IWV' });
    expect(result).toMatchObject({
      entries: [
        { ...entry, name: 'APPLE' },
        { id: 'listing:NYSE:USD:AAPL', sector: 'Energy' },
      ],
      asOf,
    });
    await expect(parseIssuerSectorFiles({ classifications, identifiers, symbol: 'ACWI' })).rejects.toThrow(
      /selected fund/i,
    );
  });
});
