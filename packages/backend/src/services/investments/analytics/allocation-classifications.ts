import { allocationLabel } from '@bt/shared/types/investment-allocation-labels';
import { planFundCode } from '@bt/shared/types/investment-plan-funds';
import { ASSET_CLASS } from '@bt/shared/types/investments';

import { definitionFor } from '../composition/registry';

// UN M49 geographic groupings, plus Taiwan (East Asia). Separate Northern America
// from Latin America and the Caribbean as defined by the M49 statistical grouping.
const regions = {
  Africa:
    'BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW IO KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO SS ST SZ TD TF TG TN TZ UG YT ZA ZM ZW AO',
  Asia: 'AE AF AM AZ BD BH BN BT CN CY GE HK ID IL IN IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TJ TL TM TR TW UZ VN YE',
  Europe:
    'AD AL AT AX BA BE BG BY CH CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM UA VA',
  'Latin America & Caribbean':
    'AG AI AR AW BB BL BO BQ BR BS BV BZ CL CO CR CU CW DM DO EC FK GD GF GP GS GT GY HN HT JM KN KY LC MF MQ MS MX NI PA PE PR PY SR SV SX TC TT UY VC VE VG VI',
  'North America': 'BM CA GL PM US',
  Oceania: 'AS AU CC CK CX FJ FM GU HM KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV UM VU WF WS',
};
const regionByCountry = new Map(
  Object.entries(regions).flatMap(([region, ids]) => ids.split(' ').map((id) => [id, region] as const)),
);

// MSCI market classification, verified against the November 2026 index review.
// A country absent from the listed equity index groups is not assumed to be emerging.
const developed = new Set('AT AU BE CA CH DE DK ES FI FR GB HK IE IL IT JP NL NO NZ PT SE SG US'.split(' '));
const emerging = new Set('AE BR CL CN CO CZ EG GR HU ID IN KR KW MX MY PE PH PL QA SA TH TR TW ZA'.split(' '));
const frontier = new Set(
  'BD BH BF BJ CI EE GW HR IS JO KE KZ LK LT LV MA ML MU NE OM PK RO RS SI SN TG TN VN'.split(' '),
);
const standalone = new Set('AR BA BG BW JM LB MT NG PA PS TT UA ZW'.split(' '));

export function geographyForCountry(country: string | null) {
  if (!country) return {};
  return {
    region: regionByCountry.get(country),
    market: developed.has(country)
      ? 'Developed'
      : emerging.has(country)
        ? 'Emerging'
        : frontier.has(country)
          ? 'Frontier'
          : standalone.has(country)
            ? 'Standalone'
            : undefined,
  };
}

export function investmentType(holding: { isFund: boolean; symbol: string; name: string; assetClass?: string }) {
  if (holding.isFund) {
    if (planFundCode(holding.symbol)) return 'Retirement plan funds';
    if (['FSKAX', 'VWNAX', 'VWNFX'].includes(holding.symbol) || /\bmutual fund\b/i.test(holding.name))
      return 'Mutual funds';
    if (/\betf\b|exchange.traded fund/i.test(holding.name) || definitionFor(holding.symbol))
      return 'ETFs and exchange-traded trusts';
    return 'Other funds';
  }
  switch (holding.assetClass) {
    case ASSET_CLASS.stocks:
      return 'Individual stocks';
    case ASSET_CLASS.crypto:
      return 'Crypto';
    case ASSET_CLASS.fixed_income:
      return 'Individual fixed income';
    case ASSET_CLASS.options:
      return 'Options';
    case ASSET_CLASS.cash:
      return 'Cash';
    default:
      return 'Other instruments';
  }
}

export function exposureAssetClass(assetClass: string | undefined) {
  const type = assetClass?.trim().toLowerCase().replaceAll('_', ' ') ?? '';
  if (/^(stocks?|equity|equities)$/.test(type)) return 'Stocks';
  if (/fixed income|bond|debt/.test(type)) return 'Bonds and fixed income';
  if (/cash|money market|repurchase/.test(type)) return 'Cash';
  if (/commodity|gold/.test(type)) return 'Commodities';
  if (/derivative|option/.test(type)) return 'Derivatives';
  if (type === 'crypto') return 'Crypto';
  if (/liabilit/.test(type)) return 'Liabilities';
  return assetClass ?? 'Unknown';
}

export function exposureBucket(
  mode: string,
  label: string,
  exposure: { unknown: boolean; sector?: string; symbol: string },
) {
  if (label === 'Diversified (plan mandate)')
    return mode === 'industry'
      ? 'Industries outside the published list'
      : mode === 'sector'
        ? 'Sectors outside the published list'
        : 'Mixed holdings';
  if (label === 'Developed ex-US') return 'International · country undisclosed';
  if (/^unknown\b/i.test(label) && mode === 'industry' && exposure.sector && !/^unknown\b/i.test(exposure.sector)) {
    return allocationLabel('sector', exposure.sector) + ' · industry undisclosed';
  }
  if (/^(unknown|n\/a)$/i.test(label) && exposure.unknown) return 'Remaining fund assets';
  return allocationLabel(mode, label);
}
