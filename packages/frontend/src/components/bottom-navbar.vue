<template>
  <div
    ref="navbarRef"
    class="finance-bottom-bar bg-card border-border relative z-40 w-full shrink-0 border-t pt-1"
    data-testid="mobile-bottom-bar"
  >
    <nav aria-label="Primary navigation" class="mobile-bottom-navigation grid grid-cols-4 gap-0.5 px-1">
      <RouterLink
        v-for="item in items"
        :key="item.routeName"
        :to="{ name: item.routeName }"
        :aria-current="item.active ? 'page' : undefined"
        :class="[
          'flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-md px-0.5 text-[10px] font-medium',
          'focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none',
          item.active ? 'bg-primary/10 text-primary-text' : 'text-muted-foreground',
        ]"
      >
        <component :is="item.icon" class="size-5" aria-hidden="true" />
        <span class="max-w-full truncate">{{ item.label }}</span>
      </RouterLink>
    </nav>
  </div>
</template>

<script setup lang="ts">
import { useCssVarFromElementSize } from '@/composable/use-css-var-from-element-size';
import { ROUTES_NAMES } from '@/routes/constants';
import { ChartColumnIcon, CreditCardIcon, LayersIcon, WalletIcon } from '@lucide/vue';
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { DEFAULT_NAV_TREE } from './sidebar/nav-tree';

const route = useRoute();
const inGroup = (group: 'accounts' | 'transactions') =>
  DEFAULT_NAV_TREE.find(({ id }) => id === group)?.children?.some(({ id }) => id === route.meta.navItem) ?? false;
const items = computed(() => [
  {
    routeName: ROUTES_NAMES.home,
    label: 'Finances',
    icon: WalletIcon,
    active:
      route.name === ROUTES_NAMES.home ||
      route.name === ROUTES_NAMES.personalFinance ||
      route.path.startsWith('/finances'),
  },
  {
    routeName: ROUTES_NAMES.accounts,
    label: 'Accounts',
    icon: LayersIcon,
    active: inGroup('accounts'),
  },
  {
    routeName: ROUTES_NAMES.transactions,
    label: 'Transactions',
    icon: CreditCardIcon,
    active: inGroup('transactions'),
  },
  {
    routeName: ROUTES_NAMES.analyticsNetWorthHistory,
    label: 'Reports',
    icon: ChartColumnIcon,
    active: route.path.startsWith('/analytics') || route.path.startsWith('/reports'),
  },
]);

const { elementRef: navbarRef } = useCssVarFromElementSize({
  cssVars: [{ cssVarName: '--bottom-navbar-height', sizeSource: 'borderBoxSize' }],
});
</script>
