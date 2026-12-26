import { ROUTES_NAMES } from '@/routes/constants';
import { mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';

import BottomNavbar from './bottom-navbar.vue';

it('marks the account and transaction destinations using the current route metadata', async () => {
  const component = { template: '<div />' };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: ROUTES_NAMES.home, component },
      { path: '/accounts', name: ROUTES_NAMES.accounts, meta: { navItem: 'accountsList' }, component },
      { path: '/transactions', name: ROUTES_NAMES.transactions, meta: { navItem: 'transactionsList' }, component },
      { path: '/review', name: ROUTES_NAMES.review, meta: { navItem: 'review' }, component },
      { path: '/reports', name: ROUTES_NAMES.analyticsNetWorthHistory, component },
    ],
  });
  await router.push('/accounts');
  const wrapper = mount(BottomNavbar, { global: { plugins: [router] } });
  expect(wrapper.findAll('a')).toHaveLength(4);
  expect(wrapper.find('[aria-label="More navigation"]').exists()).toBe(false);
  for (const [path, label] of [
    ['/accounts', 'Accounts'],
    ['/transactions', 'Transactions'],
    ['/review', 'Transactions'],
    ['/reports', 'Reports'],
    ['/', 'Finances'],
  ] as const) {
    await router.push(path);
    const current = wrapper.findAll('a[aria-current="page"]');
    expect(current.map((link) => link.text())).toEqual([label]);
    expect(current[0]!.classes()).toContain('text-primary-text');
  }
  wrapper.unmount();
});
