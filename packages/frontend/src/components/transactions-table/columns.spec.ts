import { describe, expect, it } from 'vitest';

import { COLUMN_DEFINITIONS_BY_ID, TABLE_COLUMN, clampColumnWidth, fitColumnWidths } from './columns';

describe('clampColumnWidth', () => {
  it('keeps widths within the bounds the settings schema accepts', () => {
    expect(clampColumnWidth({ widthPx: 10 })).toBe(60);
    expect(clampColumnWidth({ widthPx: 150.6 })).toBe(151);
    expect(clampColumnWidth({ widthPx: 9000 })).toBe(5000);
  });
});

describe('fitColumnWidths', () => {
  it.each([320, 375, 390])(
    'fits date, category and amount between the sticky controls at %i px without changing desktop widths',
    (viewport) => {
      const columns = [TABLE_COLUMN.date, TABLE_COLUMN.category, TABLE_COLUMN.amount].map(
        (id) => COLUMN_DEFINITIONS_BY_ID[id],
      );
      const availablePx = viewport - 16 - 2 - 32 - 40;
      const compact = fitColumnWidths({ columns, availablePx, compact: true });
      expect(compact.widths.reduce((total, width) => total + width, 0)).toBeCloseTo(availablePx);
      expect(fitColumnWidths({ columns, availablePx }).widths).toEqual([112, 144, 128]);
    },
  );

  it('preserves explicit widths and allows horizontal overflow on small phones', () => {
    const columns = [
      { ...COLUMN_DEFINITIONS_BY_ID[TABLE_COLUMN.date], widthPx: 175, isResized: true },
      COLUMN_DEFINITIONS_BY_ID[TABLE_COLUMN.amount],
    ];
    const result = fitColumnWidths({ columns, availablePx: 220, compact: true });
    expect(result.widths[0]).toBe(175);
    expect(result.widths[1]).toBeGreaterThanOrEqual(92);
  });

  it('gives spare space to non-resized columns in proportion to their width', () => {
    const result = fitColumnWidths({
      columns: [{ widthPx: 100 }, { widthPx: 300 }, { widthPx: 50, isResized: true }],
      availablePx: 850,
    });
    expect(result).toEqual({ widths: [200, 600, 50], leftoverPx: 0 });
  });

  it('keeps base widths when the container is narrower than the columns', () => {
    const result = fitColumnWidths({
      columns: [{ widthPx: 100 }, { widthPx: 200, isResized: true }],
      availablePx: 150,
    });
    expect(result).toEqual({ widths: [100, 200], leftoverPx: 0 });
  });

  it('returns the spare as leftover when every column is resized', () => {
    const result = fitColumnWidths({
      columns: [
        { widthPx: 100, isResized: true },
        { widthPx: 200, isResized: true },
      ],
      availablePx: 500,
    });
    expect(result).toEqual({ widths: [100, 200], leftoverPx: 200 });
  });
});
