import { describe, expect, it } from 'vitest';
import { REFERENCE_SIGNS } from '../src/core/presets';
import { exportSVG } from '../src/export/svg';
import { edgesOf, intersectEdges, polysToD, rectMinus } from '../src/render/outline';
import { shapePrims } from '../src/render/scene';
import { sampleTween, makeTween } from '../src/render/tween';
import { DEFAULT_DOC } from '../src/state/defaults';
import type { Doc } from '../src/core/types';

const docWith = (patch: Partial<Doc>): Doc => ({ ...structuredClone(DEFAULT_DOC), ...patch });

describe('outline: A∖I', () => {
  it('Ref 1: A минус пересечение — L-образный контур из 6 вершин', () => {
    const { a, b } = REFERENCE_SIGNS[0];
    const I = intersectEdges(edgesOf(a), edgesOf(b));
    const polys = rectMinus(edgesOf(a), I);
    expect(polys).toHaveLength(1);
    expect(polys[0]).toHaveLength(6);
    expect(polysToD(polys)).toBe('M0 0H3V2H2V4H0Z');
  });

  it('вложение даёт рамку: внешний контур + дырка', () => {
    const outer = edgesOf({ x: 1, y: 1, w: 6, h: 6 });
    const inner = edgesOf({ x: 2, y: 2, w: 3, h: 3 });
    const polys = rectMinus(outer, intersectEdges(outer, inner));
    expect(polys).toHaveLength(2);
    // Вложенная форма целиком вырезается.
    expect(rectMinus(inner, intersectEdges(outer, inner))).toHaveLength(0);
  });

  it('крест: A распадается на две части', () => {
    const a = edgesOf({ x: 0, y: 2, w: 8, h: 3 });
    const b = edgesOf({ x: 2, y: 0, w: 3, h: 8 });
    expect(rectMinus(a, intersectEdges(a, b))).toHaveLength(2);
  });

  it('дробные координаты не дают щелей', () => {
    const a = { x: 0.1, y: 0.2, w: 2.9, h: 3.3 };
    const b = { x: 1.7, y: 1.3, w: 4.1, h: 3.7 };
    const polys = rectMinus(edgesOf(a), intersectEdges(edgesOf(a), edgesOf(b)));
    expect(polys).toHaveLength(1);
    expect(polys[0]).toHaveLength(6);
  });
});

describe('scene modes', () => {
  const pair = { a: REFERENCE_SIGNS[1].a, b: REFERENCE_SIGNS[1].b };
  it('exclude: два evenodd-пути', () => {
    const p = shapePrims(docWith({ mode: 'exclude' }), pair, 10);
    expect(p.map((x) => `${x.kind}:${x.id}`)).toEqual(['path:A', 'path:B']);
  });
  it('overlay: два прямоугольника, порядок слоёв переключается', () => {
    expect(shapePrims(docWith({ mode: 'overlay', top: 'b' }), pair, 10).map((x) => x.id)).toEqual(['A', 'B']);
    expect(shapePrims(docWith({ mode: 'overlay', top: 'a' }), pair, 10).map((x) => x.id)).toEqual(['B', 'A']);
  });
  it('intersect: A∖I, B∖I и I третьим цветом', () => {
    const p = shapePrims(docWith({ mode: 'intersect' }), pair, 10);
    expect(p.map((x) => x.id)).toEqual(['A', 'B', 'I']);
    expect(p[2].fill).toBe(DEFAULT_DOC.ic);
  });
});

describe('SVG export', () => {
  it('чистая геометрия: фон, сетка группой, два evenodd-пути, без масок/фильтров', () => {
    const svg = exportSVG(DEFAULT_DOC, { cell: 40, transparent: false });
    expect(svg).toContain('<rect id="background" width="320" height="320" fill="#000000"/>');
    expect(svg).toContain('<g id="grid">');
    expect(svg.match(/<path id="[AB]"[^>]*fill-rule="evenodd"/g)).toHaveLength(2);
    expect(svg).toContain('d="M0 0H120V80H80V160H0Z"');
    expect(svg).not.toMatch(/mask|filter|clipPath/);
  });
  it('прозрачный фон и выключенная сетка не попадают в файл', () => {
    const doc = docWith({ grid: { ...DEFAULT_DOC.grid, show: false } });
    const svg = exportSVG(doc, { cell: 40, transparent: true });
    expect(svg).not.toContain('background');
    expect(svg).not.toContain('id="grid"');
  });
});

describe('tween', () => {
  const settings = { duration: 1000, easing: 'linear' as const, stepped: false, delayB: 200, sequence: 'together' as const };
  const from = { a: { x: 0, y: 0, w: 2, h: 2 }, b: { x: 4, y: 4, w: 2, h: 2 } };
  const to = { a: { x: 4, y: 0, w: 4, h: 2 }, b: { x: 0, y: 4, w: 2, h: 4 } };
  it('середина — дробные координаты; B отстаёт на задержку', () => {
    const p = sampleTween(makeTween(from, to, settings), 500);
    expect(p.a.x).toBeCloseTo(2);
    expect(p.b.x).toBeCloseTo(4 - 4 * 0.3);
  });
  it('конец — ровно целевое состояние', () => {
    expect(sampleTween(makeTween(from, to, settings), 1200)).toEqual(to);
  });
  it('по клеткам — только целые', () => {
    const p = sampleTween(makeTween(from, to, { ...settings, stepped: true }), 333);
    for (const r of [p.a, p.b]) expect([r.x, r.y, r.w, r.h].every(Number.isInteger)).toBe(true);
  });
  it('сначала сдвиг, потом ресайз', () => {
    const tw = makeTween(from, to, { ...settings, delayB: 0, sequence: 'move-resize' });
    const mid = sampleTween(tw, 500);
    expect(mid.a.x).toBe(4);
    expect(mid.a.w).toBe(2);
  });
});
