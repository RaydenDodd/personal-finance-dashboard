import { describe, expect, it } from 'vitest';

import { compactMoneyFlowColumns, fitMoneyFlowBounds, moneyFlowViewport } from './money-flow-fit';

describe('money-flow widget fitting', () => {
  it.each([
    { width: 320, height: 400 },
    { width: 400, height: 260 },
    { width: 800, height: 280 },
    { width: 800, height: 600 },
  ])('matches the tile aspect ratio ($width x $height)', (size) => {
    const viewport = moneyFlowViewport(size, Math.max(440, size.width));
    expect(viewport.width / viewport.height).toBeCloseTo(size.width / size.height);
  });

  it.each([
    { width: 440, height: 460 },
    { width: 440, height: 200 },
    { width: 800, height: 320 },
  ])('centers the entire drawing with maximal uniform scale ($width x $height)', (viewport) => {
    const bounds = { x: -8, y: 12, width: 350, height: 260 };
    const padding = 4;
    const fit = fitMoneyFlowBounds({ bounds, viewport, padding, allowEnlarge: true })!;
    const left = fit.x + bounds.x * fit.scale;
    const right = viewport.width - (left + bounds.width * fit.scale);
    const top = fit.y + bounds.y * fit.scale;
    const bottom = viewport.height - (top + bounds.height * fit.scale);
    expect(left).toBeCloseTo(right);
    expect(top).toBeCloseTo(bottom);
    expect(Math.min(left, top)).toBeCloseTo(padding);
  });

  it('does not enlarge an unbounded page chart', () => {
    expect(fitMoneyFlowBounds({
      bounds: { x: 0, y: 0, width: 100, height: 100 },
      viewport: { width: 440, height: 460 },
      padding: 4,
      allowEnlarge: false,
    })?.scale).toBe(1);
  });

  it('skips a hidden or invalid viewport', () => {
    expect(fitMoneyFlowBounds({
      bounds: { x: 0, y: 0, width: 100, height: 100 },
      viewport: { width: 0, height: 0 },
      padding: 4,
      allowEnlarge: true,
    })).toBeNull();
  });

  it('uses the space before the actual output labels and leaves a ribbon gap', () => {
    const { hub, mid } = compactMoneyFlowColumns({
      width: 440, labelWidth: 128, nodeWidth: 12, hubWidth: 24, labelOffset: 12,
    });
    expect(mid + 24 + 12 + 128).toBe(440);
    expect(mid - (hub + 24)).toBeGreaterThanOrEqual(24);
  });
});
