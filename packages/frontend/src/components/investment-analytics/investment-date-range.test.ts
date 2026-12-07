import PeriodSelector from '@/components/lib/ui/date-selector/period-selector.vue';
import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';

import InvestmentDateRange from './investment-date-range.vue';

afterEach(() => vi.useRealTimers());

describe('investment date controls', () => {
  it('uses one date model for widget shortcuts, custom dates and the calendar presets', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-05T17:00:00Z'));
    const target = document.createElement('div');
    document.body.append(target);
    const wrapper = mount(InvestmentDateRange, {
      props: {
        earliest: '2021-02-01',
        modelValue: { preset: '1m', from: '2026-11-05', through: '2026-12-05' },
        widget: true,
      },
      global: {
        provide: { 'investment-full-page': true, 'investment-period-shortcuts': ref(target) },
        stubs: { PeriodSelector: true },
      },
    });
    try {
      const calendar = wrapper.getComponent(PeriodSelector);
      expect(calendar.props('showPresetsOnDay')).toBe(true);
      const presets = calendar.props('presets')!;
      expect(presets.map(({ label }) => label)).toEqual(['1D', '1W', '1M', '3M', '6M', 'YTD', '1Y', '2Y', '5Y', 'MAX']);
      const shortcuts = target.querySelector('[aria-label="Investment period shortcuts"]')!;
      expect(target.contains(calendar.element)).toBe(true);
      expect(calendar.element.compareDocumentPosition(shortcuts)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      const buttons = [...shortcuts.querySelectorAll('button')];
      expect(buttons.map((button) => button.textContent.trim())).toEqual(['1D', '1W', '1M', 'YTD', 'MAX']);
      buttons.find((button) => button.textContent.trim() === '1W')!.click();
      const week = { preset: '1w' as const, from: '2026-11-29', through: '2026-12-05' };
      expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([week]);
      await wrapper.setProps({ modelValue: week });
      expect(calendar.props('modelValue').from).toEqual(new Date(2026, 10, 29));
      expect(buttons[1]?.getAttribute('aria-pressed')).toBe('true');

      const max = presets.at(-1)!;
      calendar.vm.$emit('update:modelValue', max.getValue(), max);
      expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([
        { preset: 'all', from: '2021-02-01', through: '2026-12-05' },
      ]);
      calendar.vm.$emit('update:modelValue', { from: new Date(2026, 10, 10), to: new Date(2026, 11, 31) });
      expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([
        { preset: 'custom', from: '2026-11-10', through: '2026-12-05' },
      ]);
    } finally {
      wrapper.unmount();
      target.remove();
    }
  });
});
