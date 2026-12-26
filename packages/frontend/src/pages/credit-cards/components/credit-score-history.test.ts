import { addCreditScores, loadCreditScores } from '@/api/credit-scores';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { flushPromises, mount } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';

import CreditScoreHistory from './credit-score-history.vue';

vi.mock('@/api/credit-scores', () => ({
  addCreditScores: vi.fn(),
  loadCreditScores: vi.fn(),
  deleteCreditScore: vi.fn(),
}));

it('keeps a lender disclosure separate from the default FICO source when adding missing details', async () => {
  const notice = {
    source: 'lender-ff540c75-f648-4390-aeae-20016c78c8d1',
    issuer: 'Example Bank',
    date: '2026-04-01',
    score: 777,
  } as const;
  const provider = { source: 'amex', date: '2026-03-15', score: 713 } as const;
  vi.mocked(loadCreditScores).mockResolvedValue([provider, notice]);
  vi.mocked(addCreditScores).mockResolvedValue([provider, { ...notice, model: 'Model X' }]);
  const queryClient = new QueryClient();
  const wrapper = mount(CreditScoreHistory, {
    props: { userId: 1 },
    global: {
      plugins: [[VueQueryPlugin, { queryClient }]],
      mocks: { $t: (key: string) => key },
      stubs: {
        ResponsiveDialog: { props: ['open'], template: '<div v-if="open"><slot/></div>' },
        CreditScoreGauge: {
          props: ['observation'],
          template: '<div>{{ observation.source }} {{ observation.score }}</div>',
        },
        SelectField: true,
        DateField: true,
        TextareaField: true,
      },
    },
  });
  try {
    await flushPromises();
    expect(wrapper.get('#fico-score').text()).toContain('amex 713');
    expect(wrapper.get('#fico-score').text()).not.toContain('777');
    const section = wrapper.get('#lender-scores');
    expect(section.text()).toContain('Official reports');
    expect(section.text()).toContain('Recorded Apr 1, 2026');
    expect(section.text()).not.toContain('unknown');
    const picker = wrapper.getComponent({ name: 'SelectField' });
    picker.vm.$emit('update:modelValue', { value: 'reports', label: 'Official reports' });
    await flushPromises();
    expect(wrapper.get('#fico-score').text()).not.toContain('amex 713');
    expect(section.text()).toContain('777');
    picker.vm.$emit('update:modelValue', { value: 'amex' });
    await flushPromises();
    await section.get('[aria-label="Edit score from Example Bank"]').trigger('click');
    await wrapper.get('input[maxlength="100"]').setValue('Example Bank');
    await wrapper.findAll('input[maxlength="100"]')[1]!.setValue('Model X');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(vi.mocked(addCreditScores).mock.calls[0]?.[0]).toEqual([{ ...notice, model: 'Model X' }]);
    expect(section.text()).toContain('Model X');
    expect(section.text()).not.toContain('unknown');
    expect(wrapper.get('#fico-score').text()).toContain('amex 713');
  } finally {
    wrapper.unmount();
    queryClient.clear();
  }
});
