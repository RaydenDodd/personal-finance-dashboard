import { discoverQuarterRules } from './discover-calendar';

export const purchaseCategories = {
  groceries: { label: 'Grocery stores', mcc: ['5411'], names: /^(groceries|grocery stores?|supermarkets?)$/i },
  gas: { label: 'Gas stations', mcc: ['5541', '5542'], names: /^(gas|fuel|gas stations?)$/i },
  onlineRetail: { label: 'Online retail', mcc: [], names: /^online (retail|shopping)$/i },
  dining: {
    label: 'Dining',
    mcc: ['5812', '5813', '5814'],
    names: /^(dining|restaurants?(?:,\s*fast[- ]food)?|fast[- ]food|caf[eé]s?|bars?|pubs?|eating out)$/i,
  },
  transit: {
    label: 'Public transit',
    mcc: ['4111', '4112', '4131'],
    names: /^(public transit|public transport(?:ation)?|transit|rail|train|bus)$/i,
  },
  rideshare: { label: 'Taxis & rideshare', mcc: ['4121'], names: /^(rideshare|taxi|taxis)$/i },
  airlines: { label: 'Airlines', mcc: ['4511'], names: /^(airlines?|airfare|flights?|air travel)$/i },
  travel: {
    label: 'Hotels, car rentals & other travel',
    mcc: ['4411', '4722', '7011', '7512'],
    names: /^(?:travel|holiday, trips, hotels|hotels?|lodging|car rentals?|rental cars?|cruises?|travel agencies)$/i,
  },
  aaa: { label: 'AAA purchases', mcc: [], names: /^aaa(?: purchases?| membership)?$/i },
  departmentStores: { label: 'Department stores', mcc: ['5311'], names: /^department stores?$/i },
  amazon: { label: 'Amazon.com', mcc: [], names: /^amazon(?:\.com)?$/i },
  target: { label: 'Target', mcc: [], names: /^target(?:\.com)?$/i },
  walmart: { label: 'Walmart', mcc: [], names: /^wal[ -]?mart(?:\.com)?$/i },
  charging: { label: 'EV charging', mcc: ['5552'], names: /^ev charging$/i },
  thrift: { label: 'Secondhand stores', mcc: ['5931'], names: /^(thrift stores?|secondhand stores?)$/i },
  fitness: { label: 'Fitness', mcc: ['7997'], names: /^(gym|gym memberships?|fitness)$/i },
  selfCare: { label: 'Salons & spas', mcc: ['7230', '7297', '7298'], names: /^(salons?|spas?|haircuts?|massage)$/i },
  recreation: {
    label: 'Sports & recreation',
    mcc: ['5940', '5941', '7032', '7033'],
    names: /^(camping|campgrounds?|sporting goods)$/i,
  },
  entertainment: {
    label: 'Entertainment',
    mcc: ['7832', '7922', '7929', '7941', '7991', '7996', '7998'],
    names: /^(movies?|cinema|concerts?|live entertainment|amusement parks?)$/i,
  },
  pets: { label: 'Pet care', mcc: ['5995', '0752'], names: /^(pet supplies|pet grooming|pet boarding)$/i },
  garden: { label: 'Gardening & florists', mcc: ['5261', '5992'], names: /^(gardening|florists?)$/i },
  wholesale: { label: 'Wholesale clubs', mcc: ['5300'], names: /^wholesale clubs?$/i },
  streaming: { label: 'Streaming', mcc: [], names: /^(streaming|streaming services)$/i },
  homeImprovement: {
    label: 'Home improvement stores',
    mcc: ['5200', '5211', '5251'],
    names: /^home improvement stores?$/i,
  },
  pharmacy: { label: 'Drugstores', mcc: ['5912'], names: /^(drugstores?|pharmacy|pharmacies)$/i },
  utilities: { label: 'Utilities', mcc: ['4900'], names: /^utilities$/i },
} as const;

export type PurchaseCategory = keyof typeof purchaseCategories | 'other';
export type BonusCategory = Exclude<PurchaseCategory, 'other'>;

export interface RewardRule {
  categories: BonusCategory[];
  label: string;
  detail: string;
  rate: number;
  cap?: number;
  quarter?: string;
  quarterlyCap?: boolean;
  capStartsOn?: string;
  domesticOnly?: boolean;
}

export interface PointRedemption {
  id: string;
  method: string;
  centsPerPoint: number;
}

export interface CardProduct {
  name: string;
  match: RegExp;
  art?: string;
  baseRate: number;
  /** First method is the default for the dashboard and purchase comparison. */
  pointRedemptions?: [PointRedemption, ...PointRedemption[]];
  foreignFee: number;
  source: string;
  benefits: string;
  redemptions: Array<{ method: string; value: string }>;
  rules: RewardRule[];
}

const attuneRule = (label: string, categories: BonusCategory[], detail: string): RewardRule => ({
  label,
  categories,
  detail,
  rate: 4,
});
const amexRule = (label: string, category: BonusCategory, detail: string): RewardRule => ({
  label,
  categories: [category],
  detail,
  rate: 3,
  cap: 6000,
  domesticOnly: true,
});

export const cardProducts = {
  aaaTravel: {
    name: 'AAA Travel Advantage Visa Signature',
    match: /\baaa[\s®-]+travel[\s®-]+advantage\b/i,
    art: 'aaa-travel.webp',
    baseRate: 1,
    foreignFee: 0,
    source: 'https://d.comenity.net/advantage/common/Legal/RewardsTermsAndConditionsDisclosure.xhtml',
    benefits:
      'No annual or foreign transaction fees. Cash back expires five years after posting. Purchases through third-party payment accounts such as PayPal and Venmo earn the base rate.',
    redemptions: [
      { method: 'Statement credit or U.S. direct deposit', value: '$1 per $1 in cash back, starting at $5' },
      { method: 'Participating AAA clubs and call centers', value: '$1.05 per $1 on eligible purchases' },
      { method: 'Gift cards and merchandise', value: 'Check the quoted value in the rewards catalog' },
    ],
    rules: [
      {
        label: 'Gas & EV charging',
        categories: ['gas', 'charging'],
        rate: 5,
        cap: 7000,
        detail:
          'Gas stations and EV charging share a $350 cash back maximum each calendar year at 5%. Additional purchases earn 1%.',
      },
      {
        label: 'Grocery stores',
        categories: ['groceries'],
        rate: 3,
        detail: 'Qualifying grocery stores. Estimates exclude superstores, wholesale clubs and drugstores.',
      },
      {
        label: 'Restaurants',
        categories: ['dining'],
        rate: 3,
        detail: 'Qualifying restaurants, cafés and fast food. The merchant code determines eligibility.',
      },
      {
        label: 'Travel',
        categories: ['airlines', 'travel', 'rideshare'],
        rate: 3,
        detail:
          'Includes eligible airfare, lodging and car rentals. Rideshare is estimated as travel. Merchant codes can vary.',
      },
      {
        label: 'AAA purchases',
        categories: ['aaa'],
        rate: 3,
        detail:
          'Eligible purchases directly from participating AAA clubs or AAA.com. Restrictions apply to insurance, extended warranties and third-party services.',
      },
    ],
  },
  attune: {
    name: 'Wells Fargo Attune',
    match: /\battune\b/i,
    art: 'attune.jpg',
    baseRate: 1,
    foreignFee: 3,
    source:
      'https://newsroom.wf.com/news-releases/news-details/2024/Wells-Fargo-Introduces-the-New-Attune-World-Elite-Mastercard/default.aspx',
    benefits:
      'No annual fee. Cell phone protection may apply when you pay the eligible monthly bill with the card. World Elite Mastercard benefits have separate terms.',
    redemptions: [
      { method: 'Statement credit or eligible Wells Fargo deposit account', value: '$1 per $1 in cash rewards' },
      { method: 'Eligible past purchases', value: '$1 per $1 in cash rewards, subject to purchase eligibility' },
      { method: 'Travel, gift cards and PayPal', value: 'Check the quoted value in Wells Fargo Rewards' },
    ],
    rules: [
      attuneRule(
        'Public transit',
        ['transit'],
        'Local and commuter buses, passenger rail, metro and other qualifying public transportation. Taxis, rideshare, tolls and parking are treated separately.',
      ),
      attuneRule(
        'EV charging',
        ['charging'],
        'Public charging stations that code as EV charging. A utility-bill charge may code differently.',
      ),
      attuneRule(
        'Secondhand stores',
        ['thrift'],
        'Qualifying used merchandise and thrift stores. Marketplace sellers may use a different merchant code.',
      ),
      attuneRule('Fitness', ['fitness'], 'Qualifying gyms, fitness memberships and athletic clubs.'),
      attuneRule(
        'Salons, spas & massage',
        ['selfCare'],
        'Qualifying hair and nail salons, spas and massage providers.',
      ),
      attuneRule(
        'Sports & recreation',
        ['recreation'],
        'Qualifying sporting goods, bicycle shops, campgrounds and recreational camps.',
      ),
      attuneRule(
        'Entertainment',
        ['entertainment'],
        'Qualifying cinemas, live performances, sporting events, attractions, amusement parks and aquariums.',
      ),
      attuneRule(
        'Pet care',
        ['pets'],
        'Qualifying pet supply, boarding and grooming merchants. Veterinary services use a separate merchant code.',
      ),
      attuneRule('Garden & floral', ['garden'], 'Qualifying nurseries, garden supply shops and florists.'),
    ],
  },
  discover: {
    name: 'Discover it Cash Back',
    match: /\bdiscover it\b/i,
    art: 'discover-flag.webp',
    baseRate: 1,
    foreignFee: 0,
    source: 'https://www.discover.com/credit-cards/cash-back/cashback-calendar.html',
    benefits:
      'No annual fee. Activate each quarter. Discover applies one $1,500 spending cap across all qualifying categories each quarter. First-year Cashback Match depends on your account offer.',
    redemptions: [
      { method: 'Statement credit or bank deposit', value: '$1 per $1 in Cashback Bonus' },
      { method: 'Amazon or PayPal checkout', value: '$1 per $1 in Cashback Bonus' },
      { method: 'Gift cards', value: 'Value and minimum depend on the gift card' },
    ],
    rules: discoverQuarterRules(),
  },
  blueCash: {
    name: 'Amex Blue Cash Everyday',
    match: /\bblue cash everyday\b/i,
    art: 'blue-cash-everyday.png',
    baseRate: 1,
    foreignFee: 2.7,
    source: 'https://www.americanexpress.com/us/credit-cards/card/blue-cash-everyday/',
    benefits:
      'No annual fee. Enrolled cardmembers may qualify for monthly Disney streaming and Home Chef statement credits. Each 3% category has its own calendar-year spending cap.',
    redemptions: [
      { method: 'Statement credit', value: '$1 per Reward Dollar' },
      { method: 'Amazon checkout', value: 'Check the value shown at checkout' },
    ],
    rules: [
      amexRule(
        'U.S. supermarkets',
        'groceries',
        'Qualifying U.S. supermarkets. Superstores, wholesale clubs and meal-kit delivery services are excluded.',
      ),
      amexRule(
        'U.S. gas stations',
        'gas',
        'Qualifying U.S. gas stations. Fuel sold by superstores and wholesale clubs may be excluded.',
      ),
      amexRule(
        'U.S. online retail',
        'onlineRetail',
        'Qualifying goods bought online from U.S. retailers. The estimate uses Amex import labels, online retail categories and purchases tagged Amex online retail. Restaurants, travel and services are excluded.',
      ),
    ],
  },
  navyCash: {
    name: 'Navy Federal cashRewards Plus',
    match: /\bcashrewards plus\b/i,
    art: 'cash-rewards-plus.png',
    baseRate: 2,
    foreignFee: 0,
    source: 'https://www.navyfederal.org/loans-cards/credit-cards/cash-rewards.html',
    benefits:
      'No annual fee. The Visa Signature version offers eligible rental car collision coverage when the rental is paid with the card.',
    redemptions: [
      { method: 'Statement credit or eligible Navy Federal deposit account', value: '$1 per $1 in cash back' },
    ],
    rules: [],
  },
  altitudeGo: {
    name: 'U.S. Bank Altitude Go',
    match: /\baltitude(?:®)? go\b/i,
    art: 'altitude-go.png',
    baseRate: 1,
    pointRedemptions: [
      { id: 'statement-credit', method: 'Statement credit', centsPerPoint: 0.75 },
      { id: 'bank-deposit', method: 'Eligible U.S. Bank deposit', centsPerPoint: 1 },
    ],
    foreignFee: 3,
    source: 'https://rewards.usbank.com/benefits/card/AltitudeGoBenefits/program-rules',
    benefits:
      'No annual fee. Earn a $15 statement credit after 11 consecutive months of eligible streaming purchases. Check your own agreement for the foreign fee.',
    redemptions: [
      {
        method: 'Bank deposit eligibility',
        value: 'Redeem into an eligible U.S. Bank checking or savings account for the 1¢ rate.',
      },
      {
        method: 'Travel, gift cards, merchandise, Real-Time Rewards and prepaid rewards cards',
        value:
          'Check the Rewards Center for the rate and minimum for each option. A quote at 0.75¢ per point has the same value as the statement-credit estimate above.',
      },
    ],
    rules: [
      {
        label: 'Dining',
        categories: ['dining'],
        rate: 4,
        cap: 2000,
        quarterlyCap: true,
        capStartsOn: '2025-04-14',
        detail:
          'Restaurants, bars, takeout and qualifying restaurant delivery. Earn 4 points per dollar on the first $2,000 each quarter, then 1 point per dollar.',
      },
      {
        label: 'Grocery stores & supermarkets',
        categories: ['groceries'],
        rate: 2,
        detail: 'Qualifying grocery stores and supermarkets. Wholesale clubs and supercenters earn the standard rate.',
      },
      {
        label: 'Gas & EV charging',
        categories: ['gas', 'charging'],
        rate: 2,
        detail:
          'Qualifying gas and charging stations. Grocery-store, warehouse-club and supercenter fuel may earn the standard rate.',
      },
      {
        label: 'Streaming',
        categories: ['streaming'],
        rate: 2,
        detail: 'Qualifying streaming subscriptions such as Netflix, Hulu and Apple Music.',
      },
    ],
  },
} satisfies Record<string, CardProduct>;

export type ProductId = keyof typeof cardProducts;

export function identifyProduct({ name }: { name: string }): ProductId | undefined {
  return (Object.keys(cardProducts) as ProductId[]).find((id) => cardProducts[id].match.test(name));
}
