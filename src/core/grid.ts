import type { Area, FormatId, Grid, GridDims, GridSpec } from './types';

interface FormatDef {
  id: FormatId;
  label: string;
  title: string;
  /** Множители сторон в четвертях N: cols = N·qx/4, rows = N·qy/4. N кратно 4 → всегда целые. */
  qx: number;
  qy: number;
}

export const FORMATS: Record<FormatId, FormatDef> = {
  '1:1': { id: '1:1', label: '1:1', title: 'Квадрат N×N', qx: 4, qy: 4 },
  '2:3': { id: '2:3', label: '2:3', title: 'Вертикальный N×1.5N', qx: 4, qy: 6 },
  '3:2': { id: '3:2', label: '3:2', title: 'Горизонтальный 1.5N×N', qx: 6, qy: 4 },
  '4:5': { id: '4:5', label: '4:5', title: 'Вертикальный N×1.25N', qx: 4, qy: 5 },
  '5:4': { id: '5:4', label: '5:4', title: 'Горизонтальный 1.25N×N', qx: 5, qy: 4 },
  '1:2': { id: '1:2', label: '1:2', title: 'Вертикальный N×2N', qx: 4, qy: 8 },
  '2:1': { id: '2:1', label: '2:1', title: 'Горизонтальный 2N×N (например, билборд 6×3)', qx: 8, qy: 4 },
};

export const FORMAT_ORDER: readonly FormatId[] = ['1:1', '2:3', '3:2', '4:5', '5:4', '1:2', '2:1'];

export function makeGrid(spec: GridSpec): Grid {
  const f = FORMATS[spec.format];
  return {
    n: spec.n,
    format: spec.format,
    margin: spec.margin,
    cols: (spec.n * f.qx) / 4,
    rows: (spec.n * f.qy) / 4,
  };
}

export function workArea(g: GridDims): Area {
  return { x0: g.margin, y0: g.margin, x1: g.cols - g.margin, y1: g.rows - g.margin };
}

/**
 * Максимальная «мин. сторона», при которой валидная композиция ещё существует:
 * две формы со сдвигом на 1 клетку по обеим осям требуют длины L ≥ m + 1.
 */
export function feasibleMinSide(g: GridDims): number {
  const a = workArea(g);
  return Math.max(1, Math.min(a.x1 - a.x0, a.y1 - a.y0) - 1);
}

export function sameDims(p: GridDims, q: GridDims): boolean {
  return p.cols === q.cols && p.rows === q.rows && p.margin === q.margin;
}
