import type { Pair, Rect } from './types';

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const right = (r: Rect): number => r.x + r.w;
export const bottom = (r: Rect): number => r.y + r.h;

export function toRect(r: Rect): Rect {
  return { x: r.x, y: r.y, w: r.w, h: r.h };
}

export function clonePair(p: Pair): Pair {
  return { a: toRect(p.a), b: toRect(p.b) };
}

export function rectEq(p: Rect | null | undefined, q: Rect | null | undefined): boolean {
  if (!p || !q) return p === q;
  return p.x === q.x && p.y === q.y && p.w === q.w && p.h === q.h;
}

export function pairEq(p: Pair, q: Pair): boolean {
  return rectEq(p.a, q.a) && rectEq(p.b, q.b);
}

/** Пересечение с положительной площадью или null (касание краями — не пересечение). */
export function intersect(a: Rect, b: Rect): Rect | null {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  if (x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** outer ⊇ inner (нестрого). */
export function containsRect(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.h <= outer.y + outer.h
  );
}

export function containsPoint(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}
