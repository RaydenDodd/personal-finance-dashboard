import { useUserSettings } from '@/composable/data-queries/user-settings';
import { useQueryClient } from '@tanstack/vue-query';
import { computed } from 'vue';

/** Settings retain the raw preference so restoring one portfolio never persists derived exclusions. */
export const usePortfolioVisibility = () => {
  const client = useQueryClient();
  const { data, patchAsync, isPatching } = useUserSettings();
  const hiddenIds = computed(
    () => new Set(data.value?.effectiveHiddenPortfolioIds ?? data.value?.ui?.hiddenPortfolioIds ?? []),
  );
  const isHidden = (id: string) => hiddenIds.value.has(id);
  const setHidden = async (id: string, hidden: boolean) => {
    const next = new Set(data.value?.ui?.hiddenPortfolioIds ?? []);
    if (hidden) next.add(id);
    else next.delete(id);
    await patchAsync({ ui: { hiddenPortfolioIds: [...next] } });
    // Membership affects all account-backed queries, including reports that use no explicit IDs.
    await client.invalidateQueries();
  };
  return { hiddenIds, isHidden, setHidden, isPatching, ready: computed(() => !!data.value) };
};
