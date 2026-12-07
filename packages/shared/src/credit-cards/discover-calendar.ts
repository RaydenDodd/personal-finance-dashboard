import type { BonusCategory, RewardRule } from './card-catalog';

export const discoverQuarterMonths = ['01', '04', '07', '10'] as const;
const quarterNames = ['January–March', 'April–June', 'July–September', 'October–December'];

export const discoverCalendar = {
  '2024-01': ['dining', 'pharmacy'],
  '2024-04': ['gas', 'charging', 'homeImprovement', 'transit'],
  '2024-07': ['groceries', 'walmart'],
  '2024-10': ['amazon', 'target'],
  '2025-01': ['dining', 'homeImprovement', 'streaming'],
  '2025-04': ['groceries', 'wholesale'],
  '2025-07': ['gas', 'charging', 'transit', 'utilities'],
  '2025-10': ['amazon', 'pharmacy'],
  '2026-01': ['groceries', 'wholesale', 'streaming'],
  '2026-04': ['dining', 'homeImprovement'],
  '2026-07': ['gas', 'charging', 'transit', 'airlines', 'pharmacy'],
  '2026-10': ['dining', 'entertainment', 'utilities'],
  '2027-01': ['groceries', 'homeImprovement', 'departmentStores'],
} satisfies Record<string, readonly BonusCategory[]>;

export type DiscoverCalendarOverrides = Record<string, BonusCategory[]>;
export function activeDiscoverOverrides(saved: DiscoverCalendarOverrides = {}): DiscoverCalendarOverrides {
  return Object.fromEntries(Object.entries(saved).filter(([, categories]) => categories.length));
}

const quarterDetails: Record<string, string> = {
  '2024-07': 'Qualifying grocery stores and eligible Walmart purchases, including in-store and online purchases.',
  '2024-10': 'Qualifying Amazon.com purchases and eligible Target purchases, including in-store and online purchases.',
  '2025-10': 'Qualifying Amazon.com purchases and purchases at eligible drugstores.',
  '2026-01': 'Grocery stores, wholesale clubs and select streaming services.',
  '2026-07':
    'Gas, public EV charging, eligible airlines and public transportation, and drugstores. Taxis, rideshares, parking and tolls are excluded.',
  '2026-10': 'Restaurants, eligible entertainment and utilities, including qualifying internet, cable and phone bills.',
};

export function discoverQuarterRules({
  overrides,
}: {
  overrides?: DiscoverCalendarOverrides;
} = {}): RewardRule[] {
  return Object.entries({ ...discoverCalendar, ...overrides })
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([quarter, categories]) => ({
      quarter,
      categories,
      label: `${quarterNames[Math.floor((Number(quarter.slice(5)) - 1) / 3)]} ${quarter.slice(0, 4)}`,
      detail: overrides?.[quarter] ? '' : (quarterDetails[quarter] ?? ''),
      rate: 5,
      cap: 1500,
      domesticOnly: true,
    }));
}

export function discoverMerchantCategory({
  merchantName,
  note,
}: {
  merchantName?: string | null;
  note?: string | null;
}): BonusCategory | undefined {
  for (const value of [merchantName, note]) {
    const text = value?.trim() ?? '';
    const retailer = text.replace(/^paypal\s*\*\s*/i, '');
    if (
      /^(?:netflix|spotify|hulu|disney\+|disneyplus|paramount\+|peacock|sirius\s*xm|youtube\s+(?:premium|music|tv)|amazon\s+(?:music|prime video)|apple\s+(?:music|tv))(?:[\s.*+]|$)/i.test(
        text,
      )
    )
      return 'streaming';
    if (/^(?:(?:amzn|amazon)\s*(?:mktp|marketplace|retail|prime)|amazon\.com)(?:\s|\*|#|$)/i.test(text))
      return 'amazon';
    if (/^(?:(?:wal[ -]?mart(?:\.com)?|wm\s+supercenter|wm\.com)(?:\s|\*|#|$)|wmt\s*\*)/i.test(retailer))
      return 'walmart';
    if (/^target(?:[. ]com|\s+stores?)?(?:\s*(?:[T#*][\s-]*\d|\d|\*)|$)/i.test(retailer)) return 'target';
    if (/^(?:costco|sam['’]?s\s*club|bj['’]?s\s+(?:wholesale|gas))(?:[\s.*#-]|$)/i.test(retailer)) return 'wholesale';
    if (/^(?:uber[\s*]+trip|lyft|bolt[\s*]+ride)(?:[\s*]|$)/i.test(text)) return 'rideshare';
  }
}
