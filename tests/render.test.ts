import { describe, expect, it } from 'vitest';
import { REFERENCE_SIGNS } from '../src/core/presets';
import { exportSVG } from '../src/export/svg';
import { edgesOf, intersectEdges, polysToD, rectMinus } from '../src/render/outline';
import { type GroupPrim, type ShapePrim, buildScene, coverPlacement, imagePrims, patternMatrix, sceneToSVG, shapePrims } from '../src/render/scene';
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
    expect(p[2].kind === 'rect' && p[2].fill).toBe(DEFAULT_DOC.ic);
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


const nat = { width: 400, height: 200 };
const assetSize = (id: string) => (id === 'img1' || id === 'img2' ? nat : undefined);
const imageById = (prims: ShapePrim[], id: string) => imagePrims(prims).find((p) => p.id === id)!;
// Ref 2: A {1,1,5,4}, B {3,2,4,6} → I = {3,2,3,3} клетки
const ref2 = { a: REFERENCE_SIGNS[1].a, b: REFERENCE_SIGNS[1].b };

describe('картинка в пересечении', () => {
  const doc = (fit: 'cover' | 'window', mode: Doc['mode'] = 'intersect') => docWith({ mode, icImage: 'img1', icFit: fit });

  it('cover: заполняет коробку без искажений, по центру', () => {
    expect(coverPlacement({ x: 0, y: 0, w: 100, h: 100 }, nat)).toEqual({ x: -50, y: 0, w: 200, h: 100 });
  });

  it('Intersect: I — группа «цвет-подложка + картинка»', () => {
    const prims = shapePrims(doc('cover'), ref2, 10, { assetSize, artboard: { w: 80, h: 80 } });
    expect(prims.map((p) => p.id)).toEqual(['A', 'B', 'I']);
    const I = prims[2] as GroupPrim;
    expect(I.kind).toBe('group');
    expect(I.children.map((c) => c.id)).toEqual(['I-color', 'I-image']);
    const img = imageById(prims, 'I-image');
    expect([img.x, img.y, img.w, img.h]).toEqual([30, 20, 30, 30]);
    expect(img.placement).toEqual({ x: 15, y: 20, w: 60, h: 30 });
  });

  it('окно: картинка закреплена за артбордом', () => {
    const img = imageById(shapePrims(doc('window'), ref2, 10, { assetSize, artboard: { w: 80, h: 80 } }), 'I-image');
    expect(img.placement).toEqual({ x: -40, y: 0, w: 160, h: 80 });
  });

  it('в других режимах и без загруженной картинки — только цвет', () => {
    expect(imagePrims(shapePrims(doc('cover', 'exclude'), ref2, 10, { assetSize }))).toHaveLength(0);
    expect(imagePrims(shapePrims(doc('cover', 'overlay'), ref2, 10, { assetSize }))).toHaveLength(0);
    expect(imagePrims(shapePrims(doc('cover'), ref2, 10, { assetSize: () => undefined }))).toHaveLength(0);
  });

  it('матрица pattern переводит пиксели картинки в доли прямоугольника I', () => {
    const [a, d, tx, ty] = patternMatrix(imageById(shapePrims(doc('cover'), ref2, 10, { assetSize }), 'I-image'));
    expect(a * nat.width).toBeCloseTo(2);
    expect(d * nat.height).toBeCloseTo(1);
    expect(tx).toBeCloseTo(-0.5);
    expect(ty).toBeCloseTo(0);
  });

  it('SVG: группа I с image fill в формате Figma, без масок', () => {
    const svg = sceneToSVG(buildScene(doc('cover'), ref2, { cell: 10, assetSize }), { href: () => 'data:image/png;base64,AAAA', idPrefix: 'x-' });
    expect(svg).toContain('xmlns:xlink="http://www.w3.org/1999/xlink"');
    expect(svg).toContain('<pattern id="x-pattern0" patternContentUnits="objectBoundingBox" width="1" height="1">');
    expect(svg).toContain('<use xlink:href="#x-image0" transform="matrix(');
    expect(svg).toContain('<image id="x-image0" width="400" height="200" preserveAspectRatio="none" xlink:href="data:image/png;base64,AAAA"/>');
    expect(svg).toContain('<g id="I">');
    expect(svg).toContain('<rect id="I-color" ');
    expect(svg).toContain('<rect id="I-image" x="30" y="20" width="30" height="30" fill="url(#x-pattern0)"/>');
    expect(svg).not.toMatch(/mask|filter|clipPath/);
  });

  it('SVG без доступной картинки — чистый, как раньше', () => {
    const svg = sceneToSVG(buildScene(doc('cover'), ref2, { cell: 10, assetSize }), { href: () => undefined });
    expect(svg).not.toContain('pattern');
    expect(svg).not.toContain('xlink');
  });
});

describe('картинки в формах A и B', () => {
  const withImages = (patch: Partial<Doc>, a?: string, b?: string, fit: 'cover' | 'window' = 'cover') =>
    docWith({
      ...patch,
      a: { ...DEFAULT_DOC.a, image: a ?? '', fit },
      b: { ...DEFAULT_DOC.b, image: b ?? '', fit },
    });

  it('Exclude: A — группа, картинка повторяет контур A∖I и заполняет всю форму A', () => {
    const prims = shapePrims(withImages({ mode: 'exclude' }, 'img1'), ref2, 10, { assetSize, artboard: { w: 80, h: 80 } });
    expect(prims.map((p) => `${p.kind}:${p.id}`)).toEqual(['group:A', 'path:B']);
    const A = prims[0] as GroupPrim;
    expect(A.children.map((c) => `${c.kind}:${c.id}`)).toEqual(['path:A-color', 'image:A-image']);
    const img = imageById(prims, 'A-image');
    // контур — тот же L-образный A∖I, что и у цвета
    expect(img.polys).toEqual((A.children[0] as { polys: unknown }).polys);
    expect([img.x, img.y, img.w, img.h]).toEqual([10, 10, 50, 40]);
    // cover по всей форме A (50×40), а не по видимому остатку
    expect(img.placement).toEqual({ x: -5, y: 10, w: 80, h: 40 });
  });

  it('Overlay: прозрачность — на всю группу, слои внутри непрозрачные', () => {
    const d = withImages({ mode: 'overlay' }, 'img1', 'img2');
    d.a.opacity = 0.5;
    const prims = shapePrims(d, ref2, 10, { assetSize });
    const A = prims.find((p) => p.id === 'A') as GroupPrim;
    expect(A.opacity).toBe(0.5);
    expect(A.children.map((c) => c.kind === 'image' ? 1 : c.opacity)).toEqual([1, 1]);
    expect(A.children.map((c) => c.kind)).toEqual(['rect', 'image']);
  });

  it('Intersect: картинки у A, B и I одновременно', () => {
    const d = withImages({ mode: 'intersect', icImage: 'img2' }, 'img1', 'img1');
    const ids = imagePrims(shapePrims(d, ref2, 10, { assetSize })).map((p) => p.id);
    expect(ids).toEqual(['A-image', 'B-image', 'I-image']);
  });

  it('SVG: одинаковая картинка встраивается один раз, у каждой формы свой pattern и прозрачность группы', () => {
    const d = withImages({ mode: 'overlay' }, 'img1', 'img1');
    d.b.opacity = 0.4;
    const svg = sceneToSVG(buildScene(d, ref2, { cell: 10, assetSize }), { href: () => 'data:image/png;base64,AAAA' });
    expect(svg.match(/<image /g)).toHaveLength(1);
    expect(svg.match(/<pattern /g)).toHaveLength(2);
    expect(svg).toContain('<g id="B" opacity="0.4">');
    expect(svg).toContain('<rect id="A-image" ');
  });

  it('без картинок — прежний вывод: A и B — простые пути с id A/B', () => {
    const svg = sceneToSVG(buildScene(withImages({ mode: 'exclude' }), ref2, { cell: 10, assetSize }));
    expect(svg).toMatch(/<path id="A" d="[^"]+" fill="#EFEFED" fill-rule="evenodd"\/>/);
    expect(svg).not.toContain('<g id="A"');
  });
});
