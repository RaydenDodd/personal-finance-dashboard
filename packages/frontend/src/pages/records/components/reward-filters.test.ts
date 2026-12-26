import { mount } from '@vue/test-utils';

import RewardFilters from './reward-filters.vue';

it('updates cash-back ranges independently of order, rejects reversed limits and follows Reset', async () => {
  const wrapper = mount(RewardFilters, {
    props: { modelValue: {}, sort: '' },
    global: { mocks: { $t: (key: string) => key } },
  });
  await wrapper.get('button').trigger('click');
  const inputs = wrapper.findAll('input');
  await inputs[0]!.setValue('1.25');
  expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([{ amountMin: 1.25 }]);
  await inputs[1]!.setValue('1');
  expect(wrapper.find('[role=alert]').exists()).toBe(true);
  expect(wrapper.emitted('update:modelValue')).toHaveLength(1);
  await inputs[1]!.setValue('2');
  await inputs[2]!.setValue('0');
  expect(wrapper.find('[role=alert]').exists()).toBe(false);
  expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([{ amountMin: 1.25, amountMax: 2, rateMin: 0 }]);
  await wrapper.get('select').setValue('rate');
  expect(wrapper.emitted('update:sort')).toEqual([['rate']]);
  await wrapper.setProps({ modelValue: {} });
  expect(inputs.map(({ element }) => element.value)).toEqual(['', '', '', '']);
  wrapper.unmount();
});
