import { makeGrid } from '../core/grid';
import type { TypeResult } from '../core/typeset';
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

/**
 * Заливка картинкой. Контур — polys (A∖I, B∖I) или прямоугольник x,y,w,h (I, формы в Overlay).
 * x,y,w,h — всегда габарит контура: от него считается pattern в Figma-формате.
 * placement — где лежит сама картинка (cover относительно формы или артборда).
 */
export interface ImagePrim {
  kind: 'image';
  id: string;
  polys?: Poly[];
  x: number;
  y: number;
  w: number;
  h: number;
  asset: string;
  natural: { width: number; height: number };
  placement: { x: number; y: number; w: number; h: number };
}

/** Форма с картинкой: цвет-подложка + картинка, прозрачность — общая на группу (как в Figma). */
export interface GroupPrim {
  kind: 'group';
  id: string;
  opacity: number;
  children: (PathPrim | RectPrim | ImagePrim)[];
}

export type LeafPrim = PathPrim | RectPrim | ImagePrim;
export type ShapePrim = LeafPrim | GroupPrim;

/** Все картинки сцены, включая вложенные в группы. */
export function imagePrims(nodes: ShapePrim[]): ImagePrim[] {
  return nodes.flatMap((n) => (n.kind === 'group' ? n.children : [n])).filter((n): n is ImagePrim => n.kind === 'image');
}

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

/** Текст: строки с началом на базовой линии, px сцены. */
export interface TextPrim {
  id: 'title' | 'info';
  size: number;
  fill: string;
  lines: { text: string; x: number; y: number }[];
}

export interface LogoPrim {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Типографика поверх форм: тексты и лого. null — выключена или не помещается. */
export interface TypeLayer {
  texts: TextPrim[];
  logo: LogoPrim | null;
}

export interface Scene {
  width: number;
  height: number;
  background: RectPrim | null;
  grid: GridPrim | null;
  shapes: ShapePrim[];
  type: TypeLayer | null;
}

/** Раскладка из core/typeset (референсные px) → px сцены с клеткой cell. */
export function typeLayerOf(result: TypeResult & { ok: true }, cell: number, color: string): TypeLayer {
  const s = cell / result.refCell;
  const r = (v: number) => Math.round(v * s * 100) / 100;
  return {
    texts: result.texts.map((t) => ({ id: t.role, size: r(t.size), fill: color, lines: t.lines.map((l) => ({ text: l.text, x: r(l.x), y: r(l.y) })) })),
    logo: result.logo ? { x: r(result.logo.x), y: r(result.logo.y), w: r(result.logo.w), h: r(result.logo.h) } : null,
  };
}

export interface ShapeStyle {
  mode: Mode;
  top: ShapeId;
  ic: string;
  icImage?: string;
  icFit?: ImageFit;
  a: ShapeFill;
  b: ShapeFill;
}

export interface ShapeFill {
  color: string;
  opacity: number;
  image?: string;
  fit?: ImageFit;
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

function polysBox(polys: Poly[]): { x: number; y: number; w: number; h: number } {
  let l = Infinity;
  let t = Infinity;
  let r = -Infinity;
  let b = -Infinity;
  for (const poly of polys)
    for (const [x, y] of poly) {
      l = Math.min(l, x);
      t = Math.min(t, y);
      r = Math.max(r, x);
      b = Math.max(b, y);
    }
  return { x: l, y: t, w: r - l, h: b - t };
}

const boxOf = (e: Edges) => ({ x: e.l, y: e.t, w: e.r - e.l, h: e.b - e.t });

/**
 * Одна заливаемая область (A, B или I). Без картинки — как раньше, один примитив с id формы.
 * С картинкой — группа: цвет-подложка (виден сквозь прозрачные места) + картинка по тому же контуру.
 * frame — прямоугольник, который картинка заполняет в режиме «Заполнить»: вся форма целиком
 * (а не только видимый остаток A∖I), поэтому вырез просто закрывает часть картинки.
 */
function fillArea(
  id: string,
  shape: { polys?: Poly[]; rect: Edges },
  fill: ShapeFill,
  opacity: number,
  frame: Edges,
  opts: ShapePrimOpts,
): ShapePrim {
  const base: PathPrim | RectPrim = shape.polys
    ? { kind: 'path', id, polys: shape.polys, fill: fill.color, opacity }
    : rectPrim(id, shape.rect, fill.color, opacity);
  const nat = fill.image ? opts.assetSize?.(fill.image) : undefined;
  if (!nat || !fill.image) return base;
  const box = shape.polys ? polysBox(shape.polys) : boxOf(shape.rect);
  const target = fill.fit === 'window' && opts.artboard ? { x: 0, y: 0, w: opts.artboard.w, h: opts.artboard.h } : boxOf(frame);
  const image: ImagePrim = { kind: 'image', id: `${id}-image`, polys: shape.polys, ...box, asset: fill.image, natural: nat, placement: coverPlacement(target, nat) };
  return { kind: 'group', id, opacity, children: [{ ...base, id: `${id}-color`, opacity: 1 }, image] };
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
      out.push(fillArea(id.toUpperCase(), { rect: e }, s, op, e, opts));
    } else {
      const polys = rectMinus(e, I);
      if (polys.length) out.push(fillArea(id.toUpperCase(), { polys, rect: e }, s, op, e, opts));
    }
  }
  if (style.mode === 'intersect' && I) {
    out.push(fillArea('I', { rect: I }, { color: style.ic, opacity: 1, image: style.icImage, fit: style.icFit }, 1, I, opts));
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
  /** Готовая раскладка типографики и цвет текста. */
  type?: { result: TypeResult & { ok: true }; color: string } | null;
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
    type: opts.type ? typeLayerOf(opts.type.result, opts.cell, opts.type.color) : null,
  };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function typeToSVG(t: TypeLayer, opts: SvgOpts): string[] {
  const out = ['  <g id="type">'];
  for (const p of t.texts) {
    const family = esc(opts.fontFamily ?? 'serif');
    const spans = p.lines.map((l) => `<tspan x="${fmt(l.x)}" y="${fmt(l.y)}">${esc(l.text)}</tspan>`).join('');
    out.push(`    <text id="${p.id}" font-family="${family}" font-size="${fmt(p.size)}" fill="${p.fill}" xml:space="preserve">${spans}</text>`);
  }
  const logo = t.logo && opts.logo?.();
  if (t.logo && logo) {
    const [vx, vy, vw, vh] = logo.viewBox;
    const sx = t.logo.w / vw;
    const sy = t.logo.h / vh;
    out.push(`    <g id="logo" transform="matrix(${fmtM(sx)} 0 0 ${fmtM(sy)} ${fmtM(t.logo.x - vx * sx)} ${fmtM(t.logo.y - vy * sy)})">${logo.inner}</g>`);
  }
  out.push('  </g>');
  return out;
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
  /** Имя шрифта в <text> и содержимое SVG лого (вставляется векторами). */
  fontFamily?: string;
  logo?: () => { viewBox: [number, number, number, number]; inner: string } | null;
}

/**
 * Чистый SVG: фон отдельным rect, сетка отдельной группой, формы — evenodd-пути. Без масок и фильтров.
 * Заливка картинкой — pattern в формате Figma (image fill); форма с картинкой — группа «цвет + картинка».
 * Одинаковые картинки встраиваются один раз, заливки ссылаются на них через <use>.
 */
export function sceneToSVG(scene: Scene, opts: SvgOpts = {}): string {
  const W = fmt(scene.width);
  const H = fmt(scene.height);
  const pre = opts.idPrefix ?? '';
  const sources = new Map<string, { n: number; href: string; natural: ImagePrim['natural'] }>();
  const patterns = new Map<ImagePrim, number>();
  for (const p of imagePrims(scene.shapes)) {
    const href = opts.href?.(p.asset);
    if (!href || p.w <= 0 || p.h <= 0) continue;
    if (!sources.has(p.asset)) sources.set(p.asset, { n: sources.size, href, natural: p.natural });
    patterns.set(p, patterns.size);
  }
  const xlink = patterns.size ? ' xmlns:xlink="http://www.w3.org/1999/xlink"' : '';
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg"${xlink} width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none">`];
  if (patterns.size) {
    out.push('  <defs>');
    for (const [p, n] of patterns) {
      const [a, d, tx, ty] = patternMatrix(p);
      out.push(`    <pattern id="${pre}pattern${n}" patternContentUnits="objectBoundingBox" width="1" height="1">`);
      out.push(`      <use xlink:href="#${pre}image${sources.get(p.asset)!.n}" transform="matrix(${fmtM(a)} 0 0 ${fmtM(d)} ${fmtM(tx)} ${fmtM(ty)})"/>`);
      out.push('    </pattern>');
    }
    for (const src of sources.values()) {
      out.push(`    <image id="${pre}image${src.n}" width="${src.natural.width}" height="${src.natural.height}" preserveAspectRatio="none" xlink:href="${src.href}"/>`);
    }
    out.push('  </defs>');
  }
  if (scene.background) out.push(`  <rect id="background" width="${W}" height="${H}" fill="${scene.background.fill}"/>`);
  if (scene.grid && !scene.grid.above) out.push(gridToSVG(scene.grid));
  out.push('  <g id="shapes">');
  const emit = (p: ShapePrim, indent: string): void => {
    if (p.kind === 'group') {
      const op = p.opacity < 1 ? ` opacity="${fmt(p.opacity)}"` : '';
      out.push(`${indent}<g id="${p.id}"${op}>`);
      for (const c of p.children) emit(c, `${indent}  `);
      out.push(`${indent}</g>`);
    } else if (p.kind === 'image') {
      const n = patterns.get(p);
      if (n == null) return;
      const fill = `url(#${pre}pattern${n})`;
      out.push(
        p.polys
          ? `${indent}<path id="${p.id}" d="${polysToD(p.polys)}" fill="${fill}" fill-rule="evenodd"/>`
          : `${indent}<rect id="${p.id}" x="${fmt(p.x)}" y="${fmt(p.y)}" width="${fmt(p.w)}" height="${fmt(p.h)}" fill="${fill}"/>`,
      );
    } else {
      out.push(primToSVG(p, indent));
    }
  };
  for (const p of scene.shapes) emit(p, '    ');
  out.push('  </g>');
  if (scene.type) out.push(...typeToSVG(scene.type, opts));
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
  /** CSS-имя загруженного шрифта и картинка лого. */
  fontFamily?: string;
  logo?: CanvasImageSource | null;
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
  for (const p of scene.shapes) drawNode(ctx, p, opts);
  if (scene.type) drawType(ctx, scene.type, opts);
  if (scene.grid && scene.grid.above) drawGrid(scene.grid);
}

function drawType(ctx: Ctx2D, t: TypeLayer, opts: DrawOpts): void {
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  for (const p of t.texts) {
    ctx.font = `${p.size}px "${opts.fontFamily ?? 'serif'}"`;
    ctx.fillStyle = p.fill;
    for (const l of p.lines) ctx.fillText(l.text, l.x, l.y);
  }
  if (t.logo && opts.logo) ctx.drawImage(opts.logo, t.logo.x, t.logo.y, t.logo.w, t.logo.h);
  ctx.restore();
}

function tracePolys(ctx: Ctx2D, polys: Poly[]): void {
  ctx.beginPath();
  for (const poly of polys) {
    poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }
}

function drawNode(ctx: Ctx2D, p: ShapePrim, opts: DrawOpts): void {
  if (p.kind === 'group') {
    if (p.opacity >= 1) {
      for (const c of p.children) drawNode(ctx, c, opts);
      return;
    }
    // Прозрачность группы целиком: рисуем слои на отдельном холсте и кладём его с общей альфой —
    // как <g opacity> в SVG, цвет-подложка не просвечивает сквозь картинку.
    const layer = new OffscreenCanvas(ctx.canvas.width, ctx.canvas.height);
    const lctx = layer.getContext('2d');
    if (!lctx) return;
    lctx.setTransform(ctx.getTransform());
    for (const c of p.children) drawNode(lctx, c, opts);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = p.opacity;
    ctx.drawImage(layer, 0, 0);
    ctx.restore();
    return;
  }
  ctx.save();
  if (p.kind === 'image') {
    const img = opts.image?.(p.asset);
    if (img && p.w > 0 && p.h > 0) {
      if (p.polys) tracePolys(ctx, p.polys);
      else {
        ctx.beginPath();
        ctx.rect(p.x, p.y, p.w, p.h);
      }
      ctx.clip('evenodd');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, p.placement.x, p.placement.y, p.placement.w, p.placement.h);
    }
  } else {
    ctx.globalAlpha = p.opacity;
    ctx.fillStyle = p.fill;
    if (p.kind === 'rect') ctx.fillRect(p.x, p.y, p.w, p.h);
    else {
      tracePolys(ctx, p.polys);
      ctx.fill('evenodd');
    }
  }
  ctx.restore();
}
