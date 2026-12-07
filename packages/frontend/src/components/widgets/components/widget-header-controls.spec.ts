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

it('lets controls wrap based on the widget width while keeping actions at the top right', () => {
  const title = 'Investment performance across the selected dashboard period';
  const w = mount(Wrapper, {
    props: { mobileStackHeader: true },
    slots: {
      title,
      action: () => h('button', { 'aria-label': 'Open Investments page' }, '↗'),
      controls: () => h('div', { 'aria-label': 'Investment period' }, h('button', {}, '1D')),
    },
  });

  const heading = w.get('h3');
  expect(heading.text()).toBe(title);
  expect(heading.classes()).toContain('@max-sm/widget:whitespace-normal');
  expect(heading.classes()).toContain('@max-sm/widget:break-words');
  expect(
    w.get('[aria-label="Open Investments page"]').element.parentElement?.parentElement?.contains(heading.element),
  ).toBe(true);
  const controls = w.get('[aria-label="Investment period"]');
  expect(heading.element.parentElement?.parentElement?.contains(controls.element)).toBe(true);
  expect(controls.element.parentElement?.hasAttribute('data-widget-header-controls')).toBe(true);
  expect(controls.element.parentElement?.className).toContain('@max-sm/widget:basis-full');
  w.unmount();
});
