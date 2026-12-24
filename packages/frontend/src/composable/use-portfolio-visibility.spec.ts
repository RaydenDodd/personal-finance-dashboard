import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';

import { usePortfolioVisibility } from './use-portfolio-visibility';

const patchAsync = vi.fn();
const invalidateQueries = vi.fn();
const data = ref<{ ui: { hiddenPortfolioIds: string[] }; effectiveHiddenPortfolioIds?: string[] }>();
vi.mock('@/composable/data-queries/user-settings', () => ({
  useUserSettings: () => ({ data, patchAsync, isPatching: false }),
}));
vi.mock('@tanstack/vue-query', () => ({ useQueryClient: () => ({ invalidateQueries }) }));

describe('portfolio visibility', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    data.value = undefined;
  });

  it('waits for settings and reflects exclusions linked to native accounts', () => {
    const { ready, isHidden } = usePortfolioVisibility();
    expect(ready.value).toBe(false);
    data.value = { ui: { hiddenPortfolioIds: ['first'] } };
    expect(ready.value && isHidden('first')).toBe(true);
    data.value.effectiveHiddenPortfolioIds = ['first', 'linked'];
    expect(isHidden('linked')).toBe(true);
    expect(isHidden('other')).toBe(false);
  });

  it('refreshes account-backed reports without copying derived exclusions into user preferences', async () => {
    data.value = { ui: { hiddenPortfolioIds: ['first'] }, effectiveHiddenPortfolioIds: ['first', 'linked'] };
    await usePortfolioVisibility().setHidden('first', false);
    expect(patchAsync).toHaveBeenCalledWith({ ui: { hiddenPortfolioIds: [] } });
    expect(invalidateQueries).toHaveBeenCalledOnce();
  });
});
