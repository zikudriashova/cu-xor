import { makeGrid } from '../core/grid';
import type { Doc, GridStyle, ImageFit, Mode, Pair, ShapeId } from '../core/types';
import { type Edges, type Poly, edgesOf, fmt, intersectEdges, polysToD, rectMinus, scaleEdges } from './outline';

/**
 * Display list — общий для экрана, превью, SVG-экспорта, PNG и видео.
 * Координаты уже в пикселях.
 */
export interface PathPrim {
  kind: 'path';
  id: string;
  polys: Poly[];
  fill: string;
  opacity: number;
}

export interface RectPrim {
  kind: 'rect';
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  opacity: number;
}

/** Картинка в пересечении: прямоугольник I, залитый изображением (placement — где лежит сама картинка). */
export interface ImagePrim {
  kind: 'image';
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  asset: string;
  natural: { width: number; height: number };
  placement: { x: number; y: number; w: number; h: number };
}

export type ShapePrim = PathPrim | RectPrim | ImagePrim;

export type AssetSizeLookup = (id: string) => { width: number; height: number } | undefined;

/** «cover»: заполнить коробку без искажений, лишнее обрезается, по центру. */
export function coverPlacement(box: { x: number; y: number; w: number; h: number }, nat: { width: number; height: number }) {
  const s = Math.max(box.w / nat.width, box.h / nat.height);
  const w = nat.width * s;
  const h = nat.height * s;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

/**
 * Матрица для pattern с patternContentUnits="objectBoundingBox" — ровно так Figma экспортирует
 * заливку картинкой, поэтому при импорте в Figma I остаётся прямоугольником с image fill.
 */
export function patternMatrix(p: ImagePrim): [number, number, number, number] {
  return [
    p.placement.w / (p.natural.width * p.w),
    p.placement.h / (p.natural.height * p.h),
    (p.placement.x - p.x) / p.w,
    (p.placement.y - p.y) / p.h,
  ];
}

export interface GridPrim {
  /** Отрезки [x1, y1, x2, y2]. */
  segs: [number, number, number, number][];
  stroke: string;
  width: number;
  opacity: number;
  above: boolean;
}

export interface Scene {
  width: number;
  height: number;
  background: RectPrim | null;
  grid: GridPrim | null;
  shapes: ShapePrim[];
}

export interface ShapeStyle {
  mode: Mode;
  top: ShapeId;
  ic: string;
  icImage?: string;
  icFit?: ImageFit;
  a: { color: string; opacity: number };
  b: { color: string; opacity: number };
}

const rectPrim = (id: string, e: Edges, fill: string, opacity: number): RectPrim => ({
  kind: 'rect',
  id,
  x: e.l,
  y: e.t,
  w: e.r - e.l,
  h: e.b - e.t,
  fill,
  opacity,
});

/** Прозрачность имеет смысл только там, где формы что-то перекрывают. */
export const modeUsesOpacity = (mode: Mode): boolean => mode !== 'exclude';

/**
 * Формы для режима:
 * - exclude:   A∖I и B∖I (evenodd-пути, пересечение — вырез, сквозь него виден фон);
 * - overlay:   два прямоугольника, порядок по `top`;
 * - intersect: A∖I, B∖I и отдельный прямоугольник I третьим цветом.
 * Пересечение пересчитывается из (возможно дробных) координат на каждом кадре.
 */
export interface ShapePrimOpts {
  /** Размеры загруженных картинок; без неё (или если картинки нет) I — просто цвет. */
  assetSize?: AssetSizeLookup;
  /** Размер артборда в px — для привязки картинки «окно». */
  artboard?: { w: number; h: number };
}

export function shapePrims(style: ShapeStyle, pair: Pair, cell: number, opts: ShapePrimOpts = {}): ShapePrim[] {
  const E: Record<ShapeId, Edges> = {
    a: scaleEdges(edgesOf(pair.a), cell),
    b: scaleEdges(edgesOf(pair.b), cell),
  };
  const I = intersectEdges(E.a, E.b);
  const order: ShapeId[] = style.top === 'b' ? ['a', 'b'] : ['b', 'a'];
  const useOpacity = modeUsesOpacity(style.mode);
  const out: ShapePrim[] = [];
  for (const id of order) {
    const s = style[id];
    const op = useOpacity ? s.opacity : 1;
    const e = E[id];
    if (e.r - e.l <= 0 || e.b - e.t <= 0) continue;
    if (style.mode === 'overlay') {
      out.push(rectPrim(id.toUpperCase(), e, s.color, op));
    } else {
      const polys = rectMinus(e, I);
      if (polys.length) out.push({ kind: 'path', id: id.toUpperCase(), polys, fill: s.color, opacity: op });
    }
  }
  if (style.mode === 'intersect' && I) {
    // Цвет I остаётся подложкой — его видно сквозь прозрачные места картинки.
    out.push(rectPrim('I', I, style.ic, 1));
    const nat = style.icImage ? opts.assetSize?.(style.icImage) : undefined;
    if (nat && style.icImage) {
      const box = { x: I.l, y: I.t, w: I.r - I.l, h: I.b - I.t };
      const frame = style.icFit === 'window' && opts.artboard ? { x: 0, y: 0, w: opts.artboard.w, h: opts.artboard.h } : box;
      out.push({ kind: 'image', id: 'I-image', ...box, asset: style.icImage, natural: nat, placement: coverPlacement(frame, nat) });
    }
  }
  return out;
}

/** Линии сетки. Крайние линии смещены внутрь на полтолщины, чтобы рамка не обрезалась. */
export function gridPrim(cols: number, rows: number, cell: number, style: GridStyle, width = 1): GridPrim {
  const W = cols * cell;
  const H = rows * cell;
  const hw = width / 2;
  const segs: GridPrim['segs'] = [];
  for (let i = 0; i <= cols; i++) {
    const x = i === 0 ? hw : i === cols ? W - hw : i * cell;
    segs.push([x, 0, x, H]);
  }
  for (let j = 0; j <= rows; j++) {
    const y = j === 0 ? hw : j === rows ? H - hw : j * cell;
    segs.push([0, y, W, y]);
  }
  return { segs, stroke: style.color, width, opacity: style.opacity, above: style.above };
}

export function gridD(g: GridPrim): string {
  return g.segs
    .map(([x1, y1, x2, y2]) => (x1 === x2 ? `M${fmt(x1)} ${fmt(y1)}V${fmt(y2)}` : `M${fmt(x1)} ${fmt(y1)}H${fmt(x2)}`))
    .join('');
}

export interface SceneOpts {
  cell: number;
  assetSize?: AssetSizeLookup;
  transparent?: boolean;
  /** По умолчанию — doc.grid.show. */
  grid?: boolean;
  gridWidth?: number;
  gridOpacity?: number;
}

export function buildScene(doc: Doc, pair: Pair, opts: SceneOpts): Scene {
  const g = makeGrid(doc);
  const W = g.cols * opts.cell;
  const H = g.rows * opts.cell;
  const showGrid = opts.grid ?? doc.grid.show;
  const grid = showGrid ? gridPrim(g.cols, g.rows, opts.cell, doc.grid, opts.gridWidth ?? 1) : null;
  if (grid && opts.gridOpacity != null) grid.opacity *= opts.gridOpacity;
  return {
    width: W,
    height: H,
    background: opts.transparent ? null : { kind: 'rect', id: 'background', x: 0, y: 0, w: W, h: H, fill: doc.bg, opacity: 1 },
    grid,
    shapes: shapePrims(doc, pair, opts.cell, { assetSize: opts.assetSize, artboard: { w: W, h: H } }),
  };
}

function primToSVG(p: PathPrim | RectPrim, indent: string): string {
  const op = p.opacity < 1 ? ` fill-opacity="${fmt(p.opacity)}"` : '';
  if (p.kind === 'rect') {
    return `${indent}<rect id="${p.id}" x="${fmt(p.x)}" y="${fmt(p.y)}" width="${fmt(p.w)}" height="${fmt(p.h)}" fill="${p.fill}"${op}/>`;
  }
  return `${indent}<path id="${p.id}" d="${polysToD(p.polys)}" fill="${p.fill}" fill-rule="evenodd"${op}/>`;
}

function gridToSVG(g: GridPrim): string {
  const op = g.opacity < 1 ? ` stroke-opacity="${fmt(g.opacity)}"` : '';
  return `  <g id="grid">\n    <path d="${gridD(g)}" stroke="${g.stroke}" stroke-width="${fmt(g.width)}"${op}/>\n  </g>`;
}

export interface SvgOpts {
  /** Адрес картинки: data: для экспорта (самодостаточный файл), blob: для превью на странице. */
  href?: (assetId: string) => string | undefined;
  /** Префикс id для pattern — несколько SVG на одной странице не должны делить id. */
  idPrefix?: string;
}

/**
 * Чистый SVG: фон отдельным rect, сетка отдельной группой, формы — evenodd-пути. Без масок и фильтров.
 * Картинка в пересечении — прямоугольник с pattern-заливкой в формате Figma (image fill).
 */
export function sceneToSVG(scene: Scene, opts: SvgOpts = {}): string {
  const W = fmt(scene.width);
  const H = fmt(scene.height);
  const pre = opts.idPrefix ?? '';
  const images = scene.shapes
    .filter((p): p is ImagePrim => p.kind === 'image')
    .map((p, i) => ({ p, href: opts.href?.(p.asset), n: i }))
    .filter((x): x is { p: ImagePrim; href: string; n: number } => !!x.href && x.p.w > 0 && x.p.h > 0);
  const xlink = images.length ? ' xmlns:xlink="http://www.w3.org/1999/xlink"' : '';
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg"${xlink} width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none">`];
  if (images.length) {
    out.push('  <defs>');
    for (const { p, href, n } of images) {
      const [a, d, tx, ty] = patternMatrix(p);
      out.push(`    <pattern id="${pre}pattern${n}" patternContentUnits="objectBoundingBox" width="1" height="1">`);
      out.push(`      <use xlink:href="#${pre}image${n}" transform="matrix(${fmtM(a)} 0 0 ${fmtM(d)} ${fmtM(tx)} ${fmtM(ty)})"/>`);
      out.push('    </pattern>');
      out.push(`    <image id="${pre}image${n}" width="${p.natural.width}" height="${p.natural.height}" preserveAspectRatio="none" xlink:href="${href}"/>`);
    }
    out.push('  </defs>');
  }
  if (scene.background) out.push(`  <rect id="background" width="${W}" height="${H}" fill="${scene.background.fill}"/>`);
  if (scene.grid && !scene.grid.above) out.push(gridToSVG(scene.grid));
  out.push('  <g id="shapes">');
  for (const p of scene.shapes) {
    if (p.kind !== 'image') {
      out.push(primToSVG(p, '    '));
      continue;
    }
    const img = images.find((x) => x.p === p);
    if (img) out.push(`    <rect id="${p.id}" x="${fmt(p.x)}" y="${fmt(p.y)}" width="${fmt(p.w)}" height="${fmt(p.h)}" fill="url(#${pre}pattern${img.n})"/>`);
  }
  out.push('  </g>');
  if (scene.grid && scene.grid.above) out.push(gridToSVG(scene.grid));
  out.push('</svg>');
  return out.join('\n');
}

/** Матрица pattern: мелкие коэффициенты требуют больше знаков, чем координаты. */
const fmtM = (n: number): string => String(Math.round(n * 1e7) / 1e7);

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface DrawOpts {
  /** Декодированная картинка по id ассета (для PNG и видео). */
  image?: (assetId: string) => CanvasImageSource | undefined;
}

/** Тот же кадр в canvas — для PNG и будущего WebM (этап 2). */
/** Тот же кадр в canvas — для PNG и видео. */
export function drawScene(ctx: Ctx2D, scene: Scene, opts: DrawOpts = {}): void {
  ctx.clearRect(0, 0, scene.width, scene.height);
  if (scene.background) {
    ctx.fillStyle = scene.background.fill;
    ctx.fillRect(0, 0, scene.width, scene.height);
  }
  const drawGrid = (g: GridPrim) => {
    ctx.save();
    ctx.globalAlpha = g.opacity;
    ctx.strokeStyle = g.stroke;
    ctx.lineWidth = g.width;
    ctx.beginPath();
    for (const [x1, y1, x2, y2] of g.segs) {
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
    ctx.stroke();
    ctx.restore();
  };
  if (scene.grid && !scene.grid.above) drawGrid(scene.grid);
  for (const p of scene.shapes) {
    ctx.save();
    if (p.kind === 'image') {
      const img = opts.image?.(p.asset);
      if (img && p.w > 0 && p.h > 0) {
        ctx.beginPath();
        ctx.rect(p.x, p.y, p.w, p.h);
        ctx.clip();
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, p.placement.x, p.placement.y, p.placement.w, p.placement.h);
      }
      ctx.restore();
      continue;
    }
    ctx.globalAlpha = p.opacity;
    ctx.fillStyle = p.fill;
    if (p.kind === 'rect') {
      ctx.fillRect(p.x, p.y, p.w, p.h);
    } else {
      ctx.beginPath();
      for (const poly of p.polys) {
        poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
      }
      ctx.fill('evenodd');
    }
    ctx.restore();
  }
  if (scene.grid && scene.grid.above) drawGrid(scene.grid);
}
