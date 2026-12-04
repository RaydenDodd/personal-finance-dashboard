// @vitest-environment jsdom
import { mount, flushPromises } from '@vue/test-utils';
import { it, expect } from 'vitest';
import { h } from 'vue';

import Controls from './widget-header-controls.vue';
import Wrapper from './widget-wrapper.vue';
it('keeps controls beside the title instead of consuming chart-body rows', async () => {
  const w = mount(Wrapper, {
    slots: {
      title: 'Value vs. Invested Capital',
      default: () => h(Controls, null, { default: () => h('button', { 'aria-label': 'Choose period' }, '1M') }),
    },
  });
  await flushPromises();
  expect(w.get('[data-widget-header-controls] button').text()).toBe('1M');
  w.unmount();
});

it('stacks investment titles and actions on narrow screens without truncating the title', () => {
  const title = 'Investment performance across the selected dashboard period';
  const w = mount(Wrapper, {
    props: { mobileStackHeader: true },
    slots: {
      title,
      action: () => h('div', { 'aria-label': 'Investment period' }, h('button', {}, '1D')),
    },
  });

  const heading = w.get('h3');
  expect(heading.text()).toBe(title);
  expect(heading.classes()).toContain('max-sm:whitespace-normal');
  expect(heading.classes()).toContain('max-sm:break-words');
  expect(heading.element.parentElement?.parentElement?.className).toContain('max-sm:flex-col');
  expect(w.get('[aria-label="Investment period"]').element.parentElement?.className).toContain('max-sm:w-full');
  w.unmount();
});
