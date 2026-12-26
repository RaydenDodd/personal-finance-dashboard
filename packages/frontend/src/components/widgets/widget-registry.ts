import type { PlacedDashboardWidget } from '@/api/user-settings';
import { ensureChunkLoaded } from '@/i18n';
import type { Component } from 'vue';

import { INVESTMENT_WIDGET_DEFINITIONS } from './investment-widgets';

export interface WidgetSize {
  colSpan: number;
  rowSpan: number;
  label: string;
}
import AssetsLiabilitiesSkeleton from './skeletons/assets-liabilities-skeleton.vue';
import BalanceTrendSkeleton from './skeletons/balance-trend-skeleton.vue';
import BudgetSkeleton from './skeletons/budget-skeleton.vue';
import CashAccountsSkeleton from './skeletons/cash-accounts-skeleton.vue';
import CashFlowSkeleton from './skeletons/cash-flow-skeleton.vue';
import CategorySpendingTrackerSkeleton from './skeletons/category-spending-tracker-skeleton.vue';
import CreditUtilizationSkeleton from './skeletons/credit-utilization-skeleton.vue';
import FireProgressSkeleton from './skeletons/fire-progress-skeleton.vue';
import GoalsSkeleton from './skeletons/goals-skeleton.vue';
import LatestRecordsSkeleton from './skeletons/latest-records-skeleton.vue';
import NetWorthSkeleton from './skeletons/net-worth-skeleton.vue';
import PlannedOverviewSkeleton from './skeletons/planned-overview-skeleton.vue';
import SpendingCategoriesSkeleton from './skeletons/spending-categories-skeleton.vue';
import SpendingPaceSkeleton from './skeletons/spending-pace-skeleton.vue';
import SubscriptionsOverviewSkeleton from './skeletons/subscriptions-overview-skeleton.vue';
import TagAnalysisSkeleton from './skeletons/tag-analysis-skeleton.vue';
import TaxesSkeleton from './skeletons/taxes-skeleton.vue';
import TrackedSecuritiesSkeleton from './skeletons/tracked-securities-skeleton.vue';
import TrackersSkeleton from './skeletons/trackers-skeleton.vue';

export interface WidgetConfigOption {
  key: string;
  label: string;
  defaultValue?: string;
  choices: { value: string; label: string }[];
}

export interface WidgetLayoutDefinition {
  id: string;
  name: string;
  description: string;
  defaultColSpan: number;
  defaultRowSpan: number;
  allowedSizes: WidgetSize[];
  configOptions?: WidgetConfigOption[];
  /** Page blocks supply their content through slots rather than the main widget registry. */
  literalLabels?: boolean;
  /** Allow independent instances without changing legacy single-widget layouts. */
  allowMultiple?: boolean;
}

export interface WidgetDefinition extends WidgetLayoutDefinition {
  component: () => Promise<{ default: Component }>;
  needsPeriod: boolean;
}
interface GridWidgetDefinition extends Partial<WidgetLayoutDefinition> {
  id: string;
  name: string;
  description: string;
  /** Grid cells, not pixels. */
  defaultW: number;
  defaultH: number;
  /** Lower below `DEFAULT_WIDGET_MIN_SIZE` only once the widget has a layout for that size. */
  minW?: number;
  minH?: number;
  component: () => Promise<{ default: Component }>;
  /** Shown while the widget chunk loads; the widget renders the same one while its data loads. */
  skeleton: Component;
  needsPeriod: boolean;
  configOptions?: WidgetConfigOption[];
  /** Can be added more than once, each copy with its own config. */
  multiInstance?: boolean;
}

export const FIRE_WIDGET_ID = 'fire-progress';

export const DEFAULT_WIDGET_MIN_SIZE = { w: 3, h: 4 };

const gridWidgets: Record<string, GridWidgetDefinition> = {
  'balance-trend': {
    id: 'balance-trend',
    skeleton: BalanceTrendSkeleton,
    name: 'dashboard.widgets.registry.balanceTrend.name',
    description: 'dashboard.widgets.registry.balanceTrend.description',
    defaultW: 8,
    defaultH: 6,
    component: () => import('@/components/widgets/balance-trend.vue'),
    needsPeriod: true,
  },
  'spending-pace': {
    id: 'spending-pace',
    skeleton: SpendingPaceSkeleton,
    name: 'dashboard.widgets.registry.spendingPace.name',
    description: 'dashboard.widgets.registry.spendingPace.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/spending-pace-widget/index.vue'),
    needsPeriod: true,
  },
  'spending-categories': {
    id: 'spending-categories',
    skeleton: SpendingCategoriesSkeleton,
    name: 'dashboard.widgets.registry.spendingCategories.name',
    description: 'dashboard.widgets.registry.spendingCategories.description',
    defaultW: 4,
    defaultH: 6,
    minW: 2,
    component: () => import('@/components/widgets/expenses-structure/index.vue'),
    needsPeriod: true,
  },
  'tag-analysis': {
    id: 'tag-analysis',
    skeleton: TagAnalysisSkeleton,
    name: 'dashboard.widgets.registry.tagAnalysis.name',
    description: 'dashboard.widgets.registry.tagAnalysis.description',
    defaultW: 4,
    defaultH: 6,
    minW: 2,
    component: () => import('@/components/widgets/tag-analysis/index.vue'),
    needsPeriod: true,
    multiInstance: true,
  },
  'latest-records': {
    id: 'latest-records',
    skeleton: LatestRecordsSkeleton,
    name: 'dashboard.widgets.registry.latestRecords.name',
    description: 'dashboard.widgets.registry.latestRecords.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/latest-records.vue'),
    needsPeriod: false,
  },
  'category-spending-tracker': {
    id: 'category-spending-tracker',
    skeleton: CategorySpendingTrackerSkeleton,
    name: 'dashboard.widgets.registry.categoryTracker.name',
    description: 'dashboard.widgets.registry.categoryTracker.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/category-spending-tracker/index.vue'),
    needsPeriod: true,
  },
  'cash-flow': {
    id: 'cash-flow',
    skeleton: CashFlowSkeleton,
    name: 'dashboard.widgets.registry.cashFlow.name',
    description: 'dashboard.widgets.registry.cashFlow.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/cash-flow-widget/index.vue'),
    needsPeriod: true,
  },
  taxes: {
    id: 'taxes',
    skeleton: TaxesSkeleton,
    name: 'dashboard.widgets.registry.taxes.name',
    description: 'dashboard.widgets.registry.taxes.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/taxes-widget/index.vue'),
    needsPeriod: false,
  },
  'net-worth': {
    id: 'net-worth',
    skeleton: NetWorthSkeleton,
    name: 'dashboard.widgets.registry.netWorth.name',
    description: 'dashboard.widgets.registry.netWorth.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/net-worth-widget/index.vue'),
    needsPeriod: true,
  },
  'cash-accounts': {
    id: 'cash-accounts',
    skeleton: CashAccountsSkeleton,
    name: 'dashboard.widgets.registry.cashAccounts.name',
    description: 'dashboard.widgets.registry.cashAccounts.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/cash-accounts-widget/index.vue'),
    needsPeriod: false,
  },
  'assets-liabilities': {
    id: 'assets-liabilities',
    skeleton: AssetsLiabilitiesSkeleton,
    name: 'dashboard.widgets.registry.assetsLiabilities.name',
    description: 'dashboard.widgets.registry.assetsLiabilities.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/assets-liabilities-widget/index.vue'),
    needsPeriod: false,
  },
};
const pageWidgets: Record<string, WidgetDefinition> = {
  'fico-score': {
    id: 'fico-score',
    name: 'dashboard.widgets.registry.ficoScore.name',
    description: 'dashboard.widgets.registry.ficoScore.description',
    defaultColSpan: 1,
    defaultRowSpan: 1,
    allowedSizes: [
      { colSpan: 1, rowSpan: 1, label: '1×1' },
      { colSpan: 2, rowSpan: 1, label: '2×1' },
      { colSpan: 1, rowSpan: 2, label: '1×2' },
    ],
    needsPeriod: false,
    component: () => import('./fico-score-widget.vue'),
  },
  'fico-score-history': {
    id: 'fico-score-history',
    name: 'dashboard.widgets.registry.ficoScoreHistory.name',
    description: 'dashboard.widgets.registry.ficoScoreHistory.description',
    defaultColSpan: 2,
    defaultRowSpan: 1,
    allowedSizes: [
      { colSpan: 1, rowSpan: 1, label: '1×1' },
      { colSpan: 2, rowSpan: 1, label: '2×1' },
      { colSpan: 1, rowSpan: 2, label: '1×2' },
    ],
    needsPeriod: false,
    component: () => import('./fico-score-history-widget.vue'),
  },
  'credit-card-rewards': {
    id: 'credit-card-rewards',
    name: 'dashboard.widgets.registry.creditCardRewards.name',
    description: 'dashboard.widgets.registry.creditCardRewards.description',
    defaultColSpan: 1,
    defaultRowSpan: 1,
    allowedSizes: [
      { colSpan: 1, rowSpan: 1, label: '1×1' },
      { colSpan: 2, rowSpan: 1, label: '2×1' },
      { colSpan: 1, rowSpan: 2, label: '1×2' },
    ],
    needsPeriod: false,
    component: () => import('./credit-card-rewards-widget.vue'),
  },
  'credit-card-purchase': {
    id: 'credit-card-purchase',
    name: 'dashboard.widgets.registry.creditCardPurchase.name',
    description: 'dashboard.widgets.registry.creditCardPurchase.description',
    defaultColSpan: 1,
    defaultRowSpan: 1,
    allowedSizes: [
      { colSpan: 1, rowSpan: 1, label: '1×1' },
      { colSpan: 2, rowSpan: 1, label: '2×1' },
      { colSpan: 1, rowSpan: 2, label: '1×2' },
    ],
    needsPeriod: false,
    component: () => import('./credit-card-purchase-widget.vue'),
  },
};
Object.assign(gridWidgets, {
  'credit-utilization': {
    id: 'credit-utilization',
    skeleton: CreditUtilizationSkeleton,
    name: 'dashboard.widgets.registry.creditUtilization.name',
    description: 'dashboard.widgets.registry.creditUtilization.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/credit-utilization-widget.vue'),
    needsPeriod: false,
  },
  'planned-overview': {
    id: 'planned-overview',
    skeleton: PlannedOverviewSkeleton,
    name: 'dashboard.widgets.registry.plannedOverview.name',
    description: 'dashboard.widgets.registry.plannedOverview.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/planned-overview.vue'),
    needsPeriod: false,
  },
  'subscriptions-overview': {
    id: 'subscriptions-overview',
    skeleton: SubscriptionsOverviewSkeleton,
    name: 'dashboard.widgets.registry.subscriptions.name',
    description: 'dashboard.widgets.registry.subscriptions.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/subscriptions-overview.vue'),
    needsPeriod: false,
  },
  budget: {
    id: 'budget',
    skeleton: BudgetSkeleton,
    name: 'dashboard.widgets.registry.budget.name',
    description: 'dashboard.widgets.registry.budget.description',
    defaultW: 4,
    defaultH: 6,
    // The line rows reuse budget page components, whose copy lives outside the dashboard chunk.
    component: () =>
      Promise.all([import('@/components/widgets/budget-widget.vue'), ensureChunkLoaded('pages/budget-plans')]).then(
        ([component]) => component,
      ),
    needsPeriod: false,
  },
  trackers: {
    id: 'trackers',
    skeleton: TrackersSkeleton,
    name: 'dashboard.widgets.registry.trackers.name',
    description: 'dashboard.widgets.registry.trackers.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/trackers-widget/index.vue'),
    needsPeriod: false,
  },
  goals: {
    id: 'goals',
    skeleton: GoalsSkeleton,
    name: 'dashboard.widgets.registry.goals.name',
    description: 'dashboard.widgets.registry.goals.description',
    defaultW: 4,
    defaultH: 6,
    // Status and timing copy comes from the goals page chunk.
    component: () =>
      Promise.all([import('@/components/widgets/goals-widget/index.vue'), ensureChunkLoaded('pages/goals')]).then(
        ([component]) => component,
      ),
    needsPeriod: false,
  },
  'tracked-securities': {
    id: 'tracked-securities',
    skeleton: TrackedSecuritiesSkeleton,
    name: 'dashboard.widgets.registry.trackedSecurities.name',
    description: 'dashboard.widgets.registry.trackedSecurities.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/tracked-securities-widget/index.vue'),
    needsPeriod: false,
  },
  [FIRE_WIDGET_ID]: {
    id: FIRE_WIDGET_ID,
    skeleton: FireProgressSkeleton,
    name: 'dashboard.widgets.registry.fireProgress.name',
    description: 'dashboard.widgets.registry.fireProgress.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/fire-progress-widget/index.vue'),
    needsPeriod: false,
    configOptions: [
      {
        key: 'style',
        label: 'widgets.fireProgress.config.style.label',
        defaultValue: 'ring',
        choices: [
          { value: 'ring', label: 'widgets.fireProgress.config.style.ring' },
          { value: 'numbers', label: 'widgets.fireProgress.config.style.numbers' },
        ],
      },
    ],
  },
} satisfies Record<string, GridWidgetDefinition>);

// Optional payroll widgets use the same components as Actual/Projected Income.
// Adding registry entries does not modify an existing or default dashboard layout.
for (const [id, name, description] of [
  ['payroll-summary', 'Actual Income and Compensation', 'Actual payroll earnings, withholding and retirement.'],
  ['payroll-salary-history', 'Salary history', 'Recorded regular compensation rates and salary events.'],
  ['payroll-received-income', 'Received income', 'Actual payroll allocation bars and gross earnings line.'],
  ['payroll-growth', 'Salary growth', 'Actual base salary progression.'],
  ['payroll-bonuses', 'Bonuses and additional compensation', 'Actual bonuses, awards and other earnings.'],
  ['payroll-retirement', 'Actual retirement contributions', 'Employee and employer payroll contributions.'],
  ['payroll-taxes', 'Actual payroll taxes', 'Actual withholding, separate from projected tax liability.'],
  ['projected-income-summary', 'Projected income summary', 'Your saved planning assumptions and allocations.'],
  ['projected-income-allocation', 'Projected income allocation', 'Existing allocation doughnut and flow diagram.'],
]) {
  const projected = id!.startsWith('projected-');
  pageWidgets[id!] = {
    id: id!,
    name: name!,
    description: description!,
    literalLabels: true,
    allowMultiple: true,
    defaultColSpan: id === 'payroll-salary-history' || id === 'payroll-received-income' ? 2 : 1,
    defaultRowSpan: 1,
    allowedSizes: [
      { colSpan: 1, rowSpan: 1, label: '1×1' },
      { colSpan: 2, rowSpan: 1, label: '2×1' },
      { colSpan: 3, rowSpan: 2, label: '3×2' },
    ],
    needsPeriod: false,
    component: () => import('@/components/widgets/payroll-widget.vue'),
    configOptions: projected
      ? [
          {
            key: 'period',
            label: 'Planning period',
            defaultValue: 'yearly',
            choices: [
              { value: 'biweekly', label: 'Biweekly' },
              { value: 'monthly', label: 'Monthly' },
              { value: 'yearly', label: 'Yearly' },
            ],
          },
          ...(id === 'projected-income-allocation'
            ? [
                {
                  key: 'view',
                  label: 'Allocation view',
                  defaultValue: 'donut',
                  choices: [
                    { value: 'donut', label: 'Doughnut' },
                    { value: 'flow', label: 'Flow diagram' },
                  ],
                },
              ]
            : []),
        ]
      : id === 'payroll-salary-history' || id === 'payroll-received-income'
        ? []
        : [
            {
              key: 'year',
              label: 'Actual payroll year',
              defaultValue: 'current',
              choices: [
                { value: 'current', label: 'This year' },
                { value: 'previous', label: 'Previous year' },
              ],
            },
          ],
  };
}

// Optional investment widgets share the Investments panels and analytics query.
// Registration leaves every existing dashboard and the default layout untouched.
Object.assign(pageWidgets, INVESTMENT_WIDGET_DEFINITIONS);

// Read-only calendars follow the shared dashboard period through injection.
for (const [id, name, description] of [
  [
    'financial-activity-calendar',
    'Income & Contributions Calendar',
    'Recorded paydays, investment funding and savings deposits by day.',
  ],
  ['spending-calendar', 'Spending Calendar', 'Daily spending by category with clickable amounts and purchase records.'],
] as const) {
  pageWidgets[id] = {
    id,
    name,
    description,
    literalLabels: true,
    allowMultiple: true,
    defaultColSpan: 2,
    defaultRowSpan: 2,
    allowedSizes: [
      { colSpan: 1, rowSpan: 1, label: '1×1' },
      { colSpan: 1, rowSpan: 2, label: '1×2' },
      { colSpan: 2, rowSpan: 2, label: '2×2' },
      { colSpan: 3, rowSpan: 2, label: '3×2' },
    ],
    needsPeriod: false,
    component: () => import('./finance-calendar-widget.vue'),
  };
}

export const WIDGET_REGISTRY: Record<string, GridWidgetDefinition> = { ...gridWidgets };
for (const [id, widget] of Object.entries(pageWidgets)) {
  WIDGET_REGISTRY[id] = {
    ...widget,
    defaultW: 4 * widget.defaultColSpan,
    defaultH: 6 * widget.defaultRowSpan,
    multiInstance: widget.allowMultiple,
    skeleton: LatestRecordsSkeleton,
  };
}
export const PAGE_WIDGET_REGISTRY: Record<string, WidgetDefinition> = { ...pageWidgets };
for (const [id, widget] of Object.entries(gridWidgets)) {
  PAGE_WIDGET_REGISTRY[id] = {
    ...widget,
    defaultColSpan: Math.ceil(widget.defaultW / 4),
    defaultRowSpan: Math.ceil(widget.defaultH / 6),
    allowMultiple: widget.multiInstance,
    allowedSizes: [
      { colSpan: 1, rowSpan: 1, label: '1x1' },
      { colSpan: 2, rowSpan: 1, label: '2x1' },
      { colSpan: 1, rowSpan: 2, label: '1x2' },
      { colSpan: 2, rowSpan: 2, label: '2x2' },
    ],
  };
}
export const DEFAULT_PAGE_LAYOUT = [
  { widgetId: 'balance-trend', colSpan: 2 },
  { widgetId: 'latest-records', colSpan: 1, rowSpan: 2 },
  { widgetId: 'subscriptions-overview', colSpan: 1 },
  { widgetId: 'spending-categories', colSpan: 1 },
];
export const DEFAULT_DASHBOARD_LAYOUT: PlacedDashboardWidget[] = [
  { widgetId: 'balance-trend', id: 'balance-trend', x: 0, y: 0, w: 8, h: 6 },
  { widgetId: 'latest-records', id: 'latest-records', x: 8, y: 0, w: 4, h: 12 },
  { widgetId: 'subscriptions-overview', id: 'subscriptions-overview', x: 0, y: 6, w: 4, h: 6 },
  { widgetId: 'spending-categories', id: 'spending-categories', x: 4, y: 6, w: 4, h: 6 },
];
