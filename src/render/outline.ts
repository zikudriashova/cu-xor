import type { Rect } from '../core/types';

/** Прямоугольник через рёбра. Пересечение считается по рёбрам — без потери точности x+w. */
export interface Edges {
  l: number;
  t: number;
  r: number;
  b: number;
}

export type Pt = [number, number];
export type Poly = Pt[];

const EPS = 1e-9;

export function edgesOf(r: Rect): Edges {
  return { l: r.x, t: r.y, r: r.x + r.w, b: r.y + r.h };
}

export function scaleEdges(e: Edges, k: number): Edges {
  return { l: e.l * k, t: e.t * k, r: e.r * k, b: e.b * k };
}

export function intersectEdges(p: Edges, q: Edges): Edges | null {
  const l = Math.max(p.l, q.l);
  const r = Math.min(p.r, q.r);
  const t = Math.max(p.t, q.t);
  const b = Math.min(p.b, q.b);
  return r - l > EPS && b - t > EPS ? { l, t, r, b } : null;
}

export function edgesPoly(e: Edges): Poly {
  return [
    [e.l, e.t],
    [e.r, e.t],
    [e.r, e.b],
    [e.l, e.b],
  ];
}

function uniq(vals: number[]): number[] {
  vals.sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of vals) if (!out.length || v - out[out.length - 1] > EPS) out.push(v);
  return out;
}

/**
 * Контур области «прямоугольник минус дырка» (дырка — пересечение, она внутри прямоугольника).
 * Результат — замкнутые полигоны: внешний контур по часовой, внутренний (рамка при вложении) — против.
 * Работает и с fill-rule evenodd, и с nonzero; в Figma дырка становится вырезом в контуре.
 */
export function rectMinus(o: Edges, hole: Edges | null): Poly[] {
  if (o.r - o.l <= EPS || o.b - o.t <= EPS) return [];
  if (!hole) return [edgesPoly(o)];
  const h: Edges = {
    l: Math.max(hole.l, o.l),
    r: Math.min(hole.r, o.r),
    t: Math.max(hole.t, o.t),
    b: Math.min(hole.b, o.b),
  };
  if (h.r - h.l <= EPS || h.b - h.t <= EPS) return [edgesPoly(o)];

  const xs = uniq([o.l, o.r, h.l, h.r]);
  const ys = uniq([o.t, o.b, h.t, h.b]);
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  const filled = (i: number, j: number): boolean => {
    if (i < 0 || j < 0 || i >= nx || j >= ny) return false;
    const cx = (xs[i] + xs[i + 1]) / 2;
    const cy = (ys[j] + ys[j + 1]) / 2;
    return !(cx > h.l && cx < h.r && cy > h.t && cy < h.b);
  };
  return traceCells(xs, ys, nx, ny, filled);
}

/** Обход границы заполненных ячеек сжатой сетки; заполненная область всегда справа по ходу. */
function traceCells(xs: number[], ys: number[], nx: number, ny: number, filled: (i: number, j: number) => boolean): Poly[] {
  const W = nx + 1;
  const next = new Map<number, number[]>();
  const add = (i0: number, j0: number, i1: number, j1: number) => {
    const k = j0 * W + i0;
    const v = j1 * W + i1;
    const arr = next.get(k);
    if (arr) arr.push(v);
    else next.set(k, [v]);
  };
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (!filled(i, j)) continue;
      if (!filled(i, j - 1)) add(i, j, i + 1, j);
      if (!filled(i + 1, j)) add(i + 1, j, i + 1, j + 1);
      if (!filled(i, j + 1)) add(i + 1, j + 1, i, j + 1);
      if (!filled(i - 1, j)) add(i, j + 1, i, j);
    }
  }
  const polys: Poly[] = [];
  while (next.size) {
    const start = next.keys().next().value as number;
    const loop: number[] = [start];
    let cur = start;
    for (let guard = 0; guard < 4096; guard++) {
      const outs = next.get(cur);
      if (!outs) break;
      const to = outs.pop()!;
      if (!outs.length) next.delete(cur);
      if (to === start) break;
      loop.push(to);
      cur = to;
    }
    polys.push(simplify(loop.map((k): Pt => [xs[k % W], ys[Math.floor(k / W)]])));
  }
  return polys;
}

/** Убираем вершины посреди прямой. */
function simplify(p: Poly): Poly {
  let pts = p;
  let changed = true;
  while (changed && pts.length > 4) {
    changed = false;
    const out: Poly = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i - 1 + pts.length) % pts.length];
      const b = pts[i];
      const c = pts[(i + 1) % pts.length];
      if ((a[0] === b[0] && b[0] === c[0]) || (a[1] === b[1] && b[1] === c[1])) {
        changed = true;
        continue;
      }
      out.push(b);
    }
    pts = out;
  }
  return pts;
}

export function fmt(n: number): string {
  if (Number.isInteger(n)) return String(n);
  return String(Math.round(n * 1000) / 1000);
}

/** Полигоны → атрибут d (только H/V для ортогональных отрезков). */
export function polysToD(polys: Poly[]): string {
  let d = '';
  for (const poly of polys) {
    if (!poly.length) continue;
    d += `M${fmt(poly[0][0])} ${fmt(poly[0][1])}`;
    for (let i = 1; i < poly.length; i++) {
      const [x, y] = poly[i];
      const [px, py] = poly[i - 1];
      if (y === py) d += `H${fmt(x)}`;
      else if (x === px) d += `V${fmt(y)}`;
      else d += `L${fmt(x)} ${fmt(y)}`;
    }
    d += 'Z';
  }
  return d;
}
