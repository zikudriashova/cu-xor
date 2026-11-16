import type { GridSpec, Rect } from './types';

/** Сетка, в которой заданы знаки с references/ref-grid.png. */
export const REFERENCE_GRID: GridSpec = { n: 8, format: '1:1', margin: 0 };

export interface ReferenceSign {
  name: string;
  a: Rect;
  b: Rect;
}

export const REFERENCE_SIGNS: readonly ReferenceSign[] = [
  { name: 'Ref 1', a: { x: 0, y: 0, w: 3, h: 4 }, b: { x: 2, y: 2, w: 6, h: 4 } },
  { name: 'Ref 2', a: { x: 1, y: 1, w: 5, h: 4 }, b: { x: 3, y: 2, w: 4, h: 6 } },
  { name: 'Ref 3', a: { x: 2, y: 1, w: 4, h: 4 }, b: { x: 3, y: 3, w: 4, h: 4 } },
];
