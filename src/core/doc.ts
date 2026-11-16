import type { Doc, Pair, Rules } from './types';

export const pairOf = (d: Doc): Pair => ({
  a: { x: d.a.x, y: d.a.y, w: d.a.w, h: d.a.h },
  b: { x: d.b.x, y: d.b.y, w: d.b.w, h: d.b.h },
});

export const rulesOf = (d: Doc): Rules => ({ minSide: d.minSide, allowNesting: d.allowNesting });

/** Документ с подменённой геометрией (для превью вариантов и истории). */
export const withPair = (d: Doc, p: Pair): Doc => ({ ...d, a: { ...d.a, ...p.a }, b: { ...d.b, ...p.b } });

export const cloneDoc = (d: Doc): Doc => structuredClone(d);
