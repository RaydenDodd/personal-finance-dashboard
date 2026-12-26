import { useUserSettings } from '@/composable/data-queries/user-settings';
import { ROUTES_NAMES } from '@/routes/constants';
import { useUserStore } from '@/stores/user';
import type { SidebarNavPageId } from '@bt/shared/types';
import { BanknoteIcon, CreditCardIcon, TrendingUpIcon, WalletIcon } from '@lucide/vue';
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { type SidebarNavItem, BOTTOM_NAV_TREE, buildNavItems, resolveNavTree } from './nav-tree';
import { useShownSidebarSettings } from './use-sidebar-editor';

declare module 'vue-router' {
  interface RouteMeta {
    /** Sidebar page this route highlights. Inherited from parent routes. */
    navItem?: SidebarNavPageId;
  }
}

export const useSidebarNav = () => {
  const route = useRoute();
  const { data: userSettings, isPending, failureCount, errorUpdateCount, isPaused } = useUserSettings();
  const shownSettings = useShownSidebarSettings();

  const isLayoutLoaded = computed(() => !!userSettings.value);
  // A failing or offline request shows the default menu at once: retries take seconds, and the user needs links.
  const isLayoutPending = computed(
    () => isPending.value && !failureCount.value && !errorUpdateCount.value && !isPaused.value,
  );

  const router = useRouter();
  // Keep private routes out of the persisted upstream menu schema and its layout editor.
  const navItems = computed(() => {
    const items = buildNavItems({
      tree: resolveNavTree({ layout: shownSettings.value?.sidebarNavLayout }),
      visibility: shownSettings.value?.sidebarNav,
      activePage: route.meta.navItem,
    });
    const financeItems: SidebarNavItem[] = [];
    if (router.hasRoute(ROUTES_NAMES.personalFinance) && useUserStore().user?.canAccessPersonalFinance === true) {
      financeItems.push({
        id: 'personalNetWorth',
        labelKey: 'navigation.personalNetWorth',
        icon: WalletIcon,
        routeName: ROUTES_NAMES.personalFinance,
        isActive: route.name === ROUTES_NAMES.personalFinance,
      });
    }
    if (router.hasRoute(ROUTES_NAMES.creditCards)) {
      financeItems.push({
        id: 'creditCards',
        labelKey: 'navigation.creditCards',
        icon: CreditCardIcon,
        routeName: ROUTES_NAMES.creditCards,
        isActive: route.name === ROUTES_NAMES.creditCards,
      });
    }
    const group = (
      id: 'income' | 'investmentAnalytics',
      icon: SidebarNavItem['icon'],
      pages: (keyof typeof ROUTES_NAMES)[],
    ) => {
      const children: SidebarNavItem[] = pages
        .filter((key) => router.hasRoute(ROUTES_NAMES[key]))
        .map((key) => ({
          id: ('finance-' + key) as SidebarNavItem['id'],
          routeName: ROUTES_NAMES[key],
          labelKey: 'navigation.' + key,
          icon,
          isActive: route.name === ROUTES_NAMES[key],
        }));
      if (children[0])
        financeItems.push({
          id,
          icon,
          routeName: children[0].routeName,
          labelKey: 'navigation.' + id,
          isActive: children.some((page) => page.isActive) || route.meta.navSection === id,
          children,
        });
    };
    group('income', BanknoteIcon, ['actualIncome', 'projectedIncome']);
    group('investmentAnalytics', TrendingUpIcon, [
      'investmentOverview',
      'investmentPerformance',
      'investmentHoldings',
      'investmentAllocation',
      'investmentDividends',
    ]);
    const accounts = items.findIndex(({ id }) => id === 'accounts' || id === 'accountsList');
    items.splice(accounts < 0 ? items.length : accounts, 0, ...financeItems);
    return items;
  });
  const bottomNavItems = computed(() => buildNavItems({ tree: BOTTOM_NAV_TREE, activePage: route.meta.navItem }));

  return { navItems, bottomNavItems, isLayoutLoaded, isLayoutPending };
};
