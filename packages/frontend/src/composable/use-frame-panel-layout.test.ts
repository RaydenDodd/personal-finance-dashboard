import { ref } from 'vue';

import { useFrameLayout, usePanelLayout } from './use-frame-panel-layout';

const setStoredWidth = ({ width }: { width: number }) => localStorage.setItem('budget-plan:panel-width', String(width));

describe('useFrameLayout', () => {
  it('keeps a landscape phone in the feed without overriding the desktop panel preference', () => {
    const phone = ref(true);
    const element = document.createElement('div');
    Object.defineProperty(element, 'offsetWidth', { value: 844 });
    const frame = useFrameLayout({ frameRef: ref(element), storageKey: 'calendar', forceNarrow: phone });
    frame.panelOpen.value = true;
    expect(frame.isNarrow.value).toBe(true);
    expect(frame.isPanelFloating.value).toBe(false);
    expect(frame.isPanelAttached.value).toBe(false);
    frame.panelOpen.value = false;
    expect(frame.isPanelTab.value).toBe(false);
    phone.value = false;
    expect(frame.isPanelTab.value).toBe(true);
    expect(frame.panelOpen.value).toBe(false);
  });
});

describe('usePanelLayout', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('clamps the stored width between the panel bounds and the available room', () => {
    setStoredWidth({ width: 100 });
    expect(usePanelLayout({ storageKey: 'budget-plan', maxWidth: 1000 }).panelWidth.value).toBe(280);

    setStoredWidth({ width: 900 });
    expect(usePanelLayout({ storageKey: 'budget-plan', maxWidth: 1000 }).panelWidth.value).toBe(480);
    expect(usePanelLayout({ storageKey: 'budget-plan', maxWidth: 400 }).panelWidth.value).toBe(400);

    setStoredWidth({ width: 333.6 });
    expect(usePanelLayout({ storageKey: 'budget-plan', maxWidth: 1000 }).panelWidth.value).toBe(334);

    localStorage.setItem('calendar:panel-width', '300');
    expect(usePanelLayout({ storageKey: 'calendar', maxWidth: 1000 }).panelWidth.value).toBe(300);
  });
});
