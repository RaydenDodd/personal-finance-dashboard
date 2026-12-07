import { mount } from '@vue/test-utils';
import { expect, it } from 'vitest';
import { nextTick } from 'vue';

import CreditScoreChart from './credit-score-chart.vue';

it('snaps the cursor and guide to the nearest dated score as the pointer moves', async () => {
  const wrapper = mount(CreditScoreChart, {
    props: {
      observations: [
        { source: 'amex', date: '2026-04-01', score: 785 },
        { source: 'amex', date: '2026-01-01', score: 701 },
        { source: 'amex', date: '2026-02-01', score: 738 },
      ],
    },
  });
  try {
    const graph = wrapper.get('svg');
    const [firstX, middleX, lastX] = graph.findAll('circle[r="2.5"]').map((point) => Number(point.attributes('cx')));
    const move = async (clientX: number) => {
      graph.element.dispatchEvent(new MouseEvent('pointermove', { clientX, clientY: 60, bubbles: true }));
      await nextTick();
    };

    await move(firstX! + 4);
    expect(wrapper.get('p strong').text()).toBe('701');
    await move(middleX! + 4);
    expect(wrapper.get('p strong').text()).toBe('738');
    expect(graph.get('line[stroke-dasharray="3 3"]').attributes('x1')).toBe(String(middleX));
    await move(lastX! - 4);
    expect(wrapper.get('p strong').text()).toBe('785');
    await graph.trigger('pointerdown');
    expect(graph.classes()).not.toContain('focus-visible:ring-1');
    await graph.trigger('keydown', { key: 'ArrowLeft' });
    expect(wrapper.get('p strong').text()).toBe('738');
    expect(graph.classes()).toContain('focus-visible:ring-1');
  } finally {
    wrapper.unmount();
  }
});
