import { clamp, clonePair } from './geometry';
import { workArea } from './grid';
import type { Area, GridDims, Locks, Pair, Rect, Rules } from './types';
import { validate } from './validate';

/** Пропорциональный перенос рёбер из одной рабочей области в другую с округлением до клеток. */
export function remapRect(r: Rect, from: Area, to: Area): Rect {
  const sx = (to.x1 - to.x0) / (from.x1 - from.x0);
  const sy = (to.y1 - to.y0) / (from.y1 - from.y0);
  const l = Math.round(to.x0 + (r.x - from.x0) * sx);
  const rr = Math.round(to.x0 + (r.x + r.w - from.x0) * sx);
  const t = Math.round(to.y0 + (r.y - from.y0) * sy);
  const b = Math.round(to.y0 + (r.y + r.h - from.y0) * sy);
  return { x: l, y: t, w: rr - l, h: b - t };
}

/** Вписать в область: размер в [m, область], позиция внутри. */
export function fitInto(r: Rect, area: Area, m: number): Rect {
  const W = area.x1 - area.x0;
  const H = area.y1 - area.y0;
  const w = clamp(r.w, Math.min(m, W), W);
  const h = clamp(r.h, Math.min(m, H), H);
  return {
    x: clamp(r.x, area.x0, area.x1 - w),
    y: clamp(r.y, area.y0, area.y1 - h),
    w,
    h,
  };
}

type EdgeVec = [number, number, number, number, number, number, number, number];

function toEdges(p: Pair): EdgeVec {
  return [p.a.x, p.a.x + p.a.w, p.a.y, p.a.y + p.a.h, p.b.x, p.b.x + p.b.w, p.b.y, p.b.y + p.b.h];
}

function fromEdges(e: number[]): Pair {
  return {
    a: { x: e[0], y: e[2], w: e[1] - e[0], h: e[3] - e[2] },
    b: { x: e[4], y: e[6], w: e[5] - e[4], h: e[7] - e[6] },
  };
}

/** Перебор векторов сдвигов рёбер с L1-нормой ровно `cost` по индексам `free`. */
function searchCost(base: EdgeVec, free: number[], cost: number, test: (e: number[]) => boolean): number[] | null {
  const e = base.slice();
  const rec = (k: number, rem: number): boolean => {
    if (k === free.length) return rem === 0 && test(e);
    if (k === free.length - 1) {
      // Последняя координата забирает весь остаток.
      for (const d of rem === 0 ? [0] : [-rem, rem]) {
        e[free[k]] = base[free[k]] + d;
        if (test(e)) return true;
      }
      e[free[k]] = base[free[k]];
      return false;
    }
    for (let mag = 0; mag <= rem; mag++) {
      for (const d of mag === 0 ? [0] : [-mag, mag]) {
        e[free[k]] = base[free[k]] + d;
        if (rec(k + 1, rem - mag)) return true;
      }
    }
    e[free[k]] = base[free[k]];
    return false;
  };
  return rec(0, cost) ? e.slice() : null;
}

/**
 * Минимальный ремонт: ищем ближайшую валидную композицию по суммарному сдвигу рёбер (L1).
 * Сначала двигаем только незаблокированные формы, потом — обе.
 */
export function repair(pair: Pair, grid: GridDims, rules: Rules, locks?: Partial<Locks>, maxCost = 6): Pair | null {
  const test = (e: number[]) => {
    const p = fromEdges(e);
    return validate(p.a, p.b, grid, rules).ok;
  };
  const base = toEdges(pair);
  if (test(base)) return clonePair(pair);

  const freeSets: number[][] = [];
  const aFree = !locks?.a;
  const bFree = !locks?.b;
  if (aFree !== bFree) freeSets.push(aFree ? [0, 1, 2, 3] : [4, 5, 6, 7]);
  freeSets.push([0, 1, 2, 3, 4, 5, 6, 7]);

  for (const free of freeSets) {
    for (let cost = 1; cost <= maxCost; cost++) {
      const found = searchCost(base, free, cost, test);
      if (found) return fromEdges(found);
    }
  }
  return null;
}

export type RescaleStatus = 'exact' | 'repaired' | 'failed';

export interface RescaleResult {
  pair: Pair;
  status: RescaleStatus;
}

/** Смена модуля/формата/поля: пропорциональное масштабирование → вписывание → ремонт. */
export function rescalePair(pair: Pair, from: GridDims, to: GridDims, rules: Rules, locks?: Partial<Locks>): RescaleResult {
  const fa = workArea(from);
  const ta = workArea(to);
  const m = Math.max(1, rules.minSide);
  const scaled: Pair = {
    a: fitInto(remapRect(pair.a, fa, ta), ta, m),
    b: fitInto(remapRect(pair.b, fa, ta), ta, m),
  };
  if (validate(scaled.a, scaled.b, to, rules).ok) return { pair: scaled, status: 'exact' };
  const fixed = repair(scaled, to, rules, locks);
  if (fixed) return { pair: fixed, status: 'repaired' };
  return { pair: scaled, status: 'failed' };
}

/**
 * Где старая картинка окажется на новом артборде, если вписать её целиком (равномерный масштаб,
 * центрирование). Дробные клетки — стартовое состояние анимации при смене сетки.
 */
export function visualMap(r: Rect, from: { cols: number; rows: number }, to: { cols: number; rows: number }): Rect {
  const s = Math.min(to.cols / from.cols, to.rows / from.rows);
  const ox = (to.cols - from.cols * s) / 2;
  const oy = (to.rows - from.rows * s) / 2;
  return { x: ox + r.x * s, y: oy + r.y * s, w: r.w * s, h: r.h * s };
}

export function visualMapPair(p: Pair, from: { cols: number; rows: number }, to: { cols: number; rows: number }): Pair {
  return { a: visualMap(p.a, from, to), b: visualMap(p.b, from, to) };
}
