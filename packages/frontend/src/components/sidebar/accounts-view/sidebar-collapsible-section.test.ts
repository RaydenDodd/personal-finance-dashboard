import { WalletIcon } from '@lucide/vue';
import { mount } from '@vue/test-utils';

import SidebarCollapsibleSection from './sidebar-collapsible-section.vue';

describe('account section navigation', () => {
  const section = (offsets: { topClass?: string; bottomClass?: string }) =>
    mount(SidebarCollapsibleSection, {
      props: { icon: WalletIcon, label: 'Accounts', open: false, ...offsets },
    });

  it('leaves mobile headers in the scroll flow and exposes the expanded state', async () => {
    const wrapper = section({});
    const header = wrapper.get('button');
    expect(header.classes()).not.toContain('sticky');
    expect(header.attributes('aria-expanded')).toBe('false');
    await header.trigger('click');
    expect(wrapper.emitted('update:open')).toEqual([[true]]);
    await wrapper.setProps({ open: true });
    expect(header.attributes('aria-expanded')).toBe('true');
    wrapper.unmount();
  });

  it('retains the desktop stack when the sidebar supplies offsets', () => {
    const wrapper = section({ topClass: 'top-0', bottomClass: 'bottom-0' });
    expect(wrapper.get('button').classes()).toEqual(expect.arrayContaining(['sticky', 'top-0', 'bottom-0']));
    wrapper.unmount();
  });
});
