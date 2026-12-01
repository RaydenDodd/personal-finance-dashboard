interface Size {
  width: number;
  height: number;
}

interface Bounds extends Size {
  x: number;
  y: number;
}

/** Match the actual tile aspect ratio even when labels require a wider logical canvas. */
export function moneyFlowViewport({ width, height }: Size, logicalWidth: number): Size {
  return { width: logicalWidth, height: (height * logicalWidth) / width };
}

/** Fit the whole drawing, including text, with equal padding on both axes. */
export function fitMoneyFlowBounds({
  bounds,
  viewport,
  padding,
  allowEnlarge,
}: {
  bounds: Bounds;
  viewport: Size;
  padding: number;
  allowEnlarge: boolean;
}) {
  if (
    ![bounds.x, bounds.y, bounds.width, bounds.height, viewport.width, viewport.height].every(Number.isFinite) ||
    bounds.width <= 0 ||
    bounds.height <= 0 ||
    viewport.width <= padding * 2 ||
    viewport.height <= padding * 2
  ) return null;

  const scale = Math.min(
    allowEnlarge ? Infinity : 1,
    (viewport.width - padding * 2) / bounds.width,
    (viewport.height - padding * 2) / bounds.height,
  );
  return {
    scale,
    x: (viewport.width - bounds.width * scale) / 2 - bounds.x * scale,
    y: (viewport.height - bounds.height * scale) / 2 - bounds.y * scale,
  };
}

/** Compact diagrams terminate at the middle column: use the real label width instead of reserving an unused leaf column. */
export function compactMoneyFlowColumns({
  width,
  labelWidth,
  nodeWidth,
  hubWidth,
  labelOffset,
}: {
  width: number;
  labelWidth: number;
  nodeWidth: number;
  hubWidth: number;
  labelOffset: number;
}) {
  const mid = Math.max(width * 0.52, width - labelWidth - hubWidth - labelOffset);
  // Reserve more of the left ribbon for the source labels, without closing the hub-to-output gap.
  const hub = Math.max(nodeWidth + labelOffset, Math.min(mid * 0.64, mid - hubWidth - 2 * labelOffset));
  return { hub, mid };
}
