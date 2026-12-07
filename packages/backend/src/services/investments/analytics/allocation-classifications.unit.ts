import { exposureAssetClass, geographyForCountry, investmentType } from './allocation-classifications';
import { investmentIssuerCountry } from './math';

describe('investment allocation classifications', () => {
  it('uses issuer countries for region and MSCI market status independently', () => {
    expect(geographyForCountry('US')).toEqual({ region: 'North America', market: 'Developed' });
    expect(geographyForCountry('MX')).toEqual({ region: 'Latin America & Caribbean', market: 'Emerging' });
    expect(geographyForCountry(investmentIssuerCountry('Korea (South)'))).toEqual({
      region: 'Asia',
      market: 'Emerging',
    });
    expect(geographyForCountry('VN')).toEqual({ region: 'Asia', market: 'Frontier' });
    expect(geographyForCountry('BA')).toEqual({ region: 'Europe', market: 'Standalone' });
    expect(geographyForCountry('BM')).toEqual({ region: 'North America', market: undefined });
    expect(geographyForCountry(investmentIssuerCountry('Unknown (conflicting classifications)'))).toEqual({});
  });

  it('distinguishes direct instrument types and underlying asset classes', () => {
    expect(investmentType({ isFund: true, symbol: 'QQQ', name: 'Invesco QQQ Trust', assetClass: 'stocks' })).toBe(
      'ETFs and exchange-traded trusts',
    );
    expect(
      investmentType({ isFund: true, symbol: 'FSKAX', name: 'Fidelity Total Market Index Fund', assetClass: 'stocks' }),
    ).toBe('Mutual funds');
    expect(investmentType({ isFund: false, symbol: 'AAPL', name: 'Apple Inc.', assetClass: 'stocks' })).toBe(
      'Individual stocks',
    );
    expect(exposureAssetClass('Equity')).toBe('Stocks');
    expect(exposureAssetClass('fixed_income')).toBe('Bonds and fixed income');
    expect(exposureAssetClass('Commodity')).toBe('Commodities');
    expect(exposureAssetClass(undefined)).toBe('Unknown');
  });
});
