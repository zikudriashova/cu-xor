import type { App } from '../app';
import { containsPoint, rectEq, toRect } from '../core/geometry';
import { workArea } from '../core/grid';
import type { Pair, Rect, ShapeId } from '../core/types';
import type { Validation } from '../core/validate';
import { fmt, polysToD } from '../render/outline';
import { type ImagePrim, type ShapePrim, gridD, gridPrim, patternMatrix, shapePrims } from '../render/scene';
import { assetSize, getAsset } from '../state/assets';
import { h, svgEl } from './dom';

type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

const CURSORS: Record<Handle, string> = {
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
};

interface Drag {
  id: ShapeId;
  kind: 'move' | 'resize';
  handle: Handle | null;
  sx: number;
  sy: number;
  orig: Rect;
  attempt: Rect;
  changed: boolean;
}

const HANDLE_HIT = 7;
const PAD = 44;

function resizeByHandle(o: Rect, hd: Handle, dx: number, dy: number): Rect {
  let l = o.x;
  let r = o.x + o.w;
  let t = o.y;
  let b = o.y + o.h;
  if (hd.includes('w')) l = Math.min(l + dx, r - 1);
  if (hd.includes('e')) r = Math.max(r + dx, l + 1);
  if (hd.includes('n')) t = Math.min(t + dy, b - 1);
  if (hd.includes('s')) b = Math.max(b + dy, t + 1);
  return { x: l, y: t, w: r - l, h: b - t };
}

/**
 * Главный холст. Слои: фон → сетка (под) → формы → сетка (над) → поле → UI (выделение, ручки).
 * Формы перерисовываются на каждом кадре анимации; сетка — только при смене размеров/стиля.
 */
export class CanvasView {
  readonly el: HTMLDivElement;
  private svg: SVGSVGElement;
  private bg: SVGRectElement;
  private imageFill: ImageFill;
  private gridUnder: SVGPathElement;
  private gridOver: SVGPathElement;
  private shapesG: SVGGElement;
  private marginRect: SVGRectElement;
  private marginBand: SVGPathElement;
  private uiG: SVGGElement;
  private cell = 32;
  private gridKey = '';
  private valid: Validation;
  private drag: Drag | null = null;

  constructor(private readonly app: App) {
    this.svg = svgEl('svg', { class: 'artboard', overflow: 'visible' });
    this.bg = svgEl('rect', { x: 0, y: 0 });
    this.gridUnder = svgEl('path', { class: 'grid-lines', 'shape-rendering': 'crispEdges', fill: 'none' });
    this.gridOver = svgEl('path', { class: 'grid-lines', 'shape-rendering': 'crispEdges', fill: 'none' });
    this.shapesG = svgEl('g', { class: 'shapes' });
    this.marginRect = svgEl('rect', { class: 'margin-guide', fill: 'none' });
    this.marginBand = svgEl('path', { class: 'margin-band', 'fill-rule': 'evenodd' });
    this.uiG = svgEl('g', { class: 'ui' });
    const defs = svgEl('defs');
    this.imageFill = new ImageFill(defs);
    this.svg.append(defs, this.bg, this.gridUnder, this.shapesG, this.gridOver, this.marginBand, this.marginRect, this.uiG);
    this.el = h('div', { class: 'canvas', tabIndex: -1 }, this.svg);
    this.valid = app.validation();

    app.onFrame((p) => this.renderShapes(p));
    app.on((k) => {
      if (k.has('doc') || k.has('grid') || k.has('prefs')) this.valid = app.validation();
      if (k.has('grid')) this.layout();
      else if (k.has('doc') || k.has('prefs')) this.renderStatic();
      if (k.has('doc') || k.has('grid') || k.has('selection') || k.has('flash') || k.has('prefs')) this.renderShapes(app.display);
    });

    this.el.addEventListener('pointerdown', this.onDown);
    this.el.addEventListener('pointermove', this.onMove);
    this.el.addEventListener('pointerup', this.onUp);
    this.el.addEventListener('pointercancel', this.onUp);
    new ResizeObserver(() => this.layout()).observe(this.el);
  }

  // ---------- рендер ----------

  layout(): void {
    const g = this.app.grid;
    const box = this.el.getBoundingClientRect();
    if (!box.width || !box.height) return;
    // Целый размер клетки → рёбра форм ложатся ровно на пиксели.
    this.cell = Math.max(4, Math.floor(Math.min((box.width - PAD * 2) / g.cols, (box.height - PAD * 2) / g.rows)));
    const W = g.cols * this.cell;
    const H = g.rows * this.cell;
    this.svg.setAttribute('width', String(W));
    this.svg.setAttribute('height', String(H));
    this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    this.renderStatic();
    this.renderShapes(this.app.display);
  }

  private renderStatic(): void {
    const d = this.app.doc;
    const g = this.app.grid;
    const W = g.cols * this.cell;
    const H = g.rows * this.cell;
    this.bg.setAttribute('width', String(W));
    this.bg.setAttribute('height', String(H));
    this.bg.setAttribute('fill', d.bg);

    const key = `${g.cols}x${g.rows}@${this.cell}`;
    if (key !== this.gridKey) {
      const path = gridD(gridPrim(g.cols, g.rows, this.cell, d.grid, 1));
      this.gridUnder.setAttribute('d', path);
      this.gridOver.setAttribute('d', path);
      this.gridKey = key;
    }
    for (const [el, above] of [
      [this.gridUnder, false],
      [this.gridOver, true],
    ] as const) {
      el.style.display = d.grid.show && d.grid.above === above ? '' : 'none';
      el.setAttribute('stroke', d.grid.color);
      el.setAttribute('stroke-opacity', String(d.grid.opacity));
    }

    const a = workArea(g);
    const c = this.cell;
    const showMargin = g.margin > 0 && this.app.prefs.showMargin;
    this.marginBand.style.display = showMargin ? '' : 'none';
    this.marginBand.setAttribute('d', `M0 0H${W}V${H}H0Z M${a.x0 * c} ${a.y0 * c}V${a.y1 * c}H${a.x1 * c}V${a.y0 * c}Z`);
    this.marginRect.style.display = showMargin ? '' : 'none';
    this.marginRect.setAttribute('x', String(a.x0 * this.cell + 0.5));
    this.marginRect.setAttribute('y', String(a.y0 * this.cell + 0.5));
    this.marginRect.setAttribute('width', String((a.x1 - a.x0) * this.cell - 1));
    this.marginRect.setAttribute('height', String((a.y1 - a.y0) * this.cell - 1));
  }

  private renderShapes(pair: Pair): void {
    const g = this.app.grid;
    const prims = shapePrims(this.app.doc, pair, this.cell, { assetSize, artboard: { w: g.cols * this.cell, h: g.rows * this.cell } });
    syncPrims(this.shapesG, prims, this.imageFill);
    this.renderUI(pair);
  }

  private renderUI(pair: Pair): void {
    const c = this.cell;
    const app = this.app;
    const R = (r: Rect) => ({ x: fmt(r.x * c), y: fmt(r.y * c), w: fmt(r.w * c), h: fmt(r.h * c) });
    const parts: string[] = [];

    // Постоянная подсветка нарушений (когда строгий режим выключен).
    if (!this.valid.ok) {
      const bad = new Set(this.valid.violations.flatMap((v) => v.shapes));
      for (const id of bad) {
        const r = R(pair[id]);
        parts.push(`<rect class="bad-outline" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}"/>`);
      }
    }

    for (const id of ['a', 'b'] as ShapeId[]) {
      if (!app.prefs.locks[id]) continue;
      const r = pair[id];
      parts.push(lockBadge(r.x * c + r.w * c - 22, r.y * c + 4));
    }

    const sel = app.selected;
    if (sel) {
      const r = pair[sel];
      parts.push(`<rect class="sel-outline" x="${fmt(r.x * c)}" y="${fmt(r.y * c)}" width="${fmt(r.w * c)}" height="${fmt(r.h * c)}"/>`);
    }

    // Отклонённое действие: «призрак» попытки + красная обводка (поверх выделения).
    if (app.flash) {
      const g = R(app.flash.rect);
      const r = R(pair[app.flash.id]);
      parts.push(`<rect class="ghost" x="${g.x}" y="${g.y}" width="${g.w}" height="${g.h}"/>`);
      parts.push(`<rect class="bad-outline flash" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}"/>`);
    }

    if (sel) {
      const r = pair[sel];
      const L = r.x * c;
      const T = r.y * c;
      const Rr = (r.x + r.w) * c;
      const B = (r.y + r.h) * c;
      const mx = (L + Rr) / 2;
      const my = (T + B) / 2;
      const tagY = T < 18 ? B + 4 : T - 18;
      parts.push(`<g class="sel-tag" transform="translate(${fmt(L)} ${fmt(tagY)})"><rect width="18" height="14" rx="2"/><text x="9" y="10.5">${sel.toUpperCase()}</text></g>`);
      for (const [hx, hy] of [
        [L, T], [mx, T], [Rr, T], [Rr, my], [Rr, B], [mx, B], [L, B], [L, my],
      ]) {
        parts.push(`<rect class="handle" x="${fmt(hx - 4)}" y="${fmt(hy - 4)}" width="8" height="8"/>`);
      }
    }
    this.uiG.innerHTML = parts.join('');
  }

  // ---------- ввод ----------

  private toCell(e: PointerEvent) {
    const r = this.svg.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    return { px, py, x: px / this.cell, y: py / this.cell };
  }

  private handleAt(px: number, py: number): Handle | null {
    const id = this.app.selected;
    if (!id) return null;
    const r = this.app.display[id];
    const c = this.cell;
    const L = r.x * c;
    const T = r.y * c;
    const R = (r.x + r.w) * c;
    const B = (r.y + r.h) * c;
    const pts: [Handle, number, number][] = [
      ['nw', L, T], ['ne', R, T], ['se', R, B], ['sw', L, B],
      ['n', (L + R) / 2, T], ['e', R, (T + B) / 2], ['s', (L + R) / 2, B], ['w', L, (T + B) / 2],
    ];
    for (const [hd, x, y] of pts) if (Math.abs(px - x) <= HANDLE_HIT && Math.abs(py - y) <= HANDLE_HIT) return hd;
    // Края выделенной формы тоже тянутся.
    const inY = py > T && py < B;
    const inX = px > L && px < R;
    if (inY && Math.abs(px - L) <= 4) return 'w';
    if (inY && Math.abs(px - R) <= 4) return 'e';
    if (inX && Math.abs(py - T) <= 4) return 'n';
    if (inX && Math.abs(py - B) <= 4) return 's';
    return null;
  }

  private shapeAt(x: number, y: number): ShapeId | null {
    const p = this.app.display;
    const sel = this.app.selected;
    if (sel && containsPoint(p[sel], x, y)) return sel;
    const order: ShapeId[] = this.app.doc.top === 'b' ? ['b', 'a'] : ['a', 'b'];
    for (const id of order) if (containsPoint(p[id], x, y)) return id;
    return null;
  }

  private onDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    this.el.focus({ preventScroll: true });
    this.app.pauseAutoplay();
    this.app.stopLoop();
    const c = this.toCell(e);
    const handle = this.handleAt(c.px, c.py);
    const id = handle ? this.app.selected : this.shapeAt(c.x, c.y);
    this.app.select(id);
    if (!id) return;
    if (this.app.animator.animating) this.app.animator.jumpTo(this.app.target);
    const orig = toRect(this.app.doc[id]);
    this.drag = { id, kind: handle ? 'resize' : 'move', handle, sx: c.x, sy: c.y, orig, attempt: orig, changed: false };
    this.el.setPointerCapture(e.pointerId);
    this.el.classList.add('dragging');
    e.preventDefault();
  };

  private onMove = (e: PointerEvent): void => {
    const c = this.toCell(e);
    const d = this.drag;
    if (!d) {
      const hd = this.handleAt(c.px, c.py);
      this.el.style.cursor = hd ? CURSORS[hd] : this.shapeAt(c.x, c.y) ? 'move' : '';
      return;
    }
    const dx = Math.round(c.x - d.sx);
    const dy = Math.round(c.y - d.sy);
    const cand = d.kind === 'move' ? { ...d.orig, x: d.orig.x + dx, y: d.orig.y + dy } : resizeByHandle(d.orig, d.handle!, dx, dy);
    if (rectEq(cand, d.attempt)) return;
    d.attempt = cand;
    if (this.app.tryEdit(d.id, cand)) d.changed = !rectEq(this.app.doc[d.id], d.orig);
  };

  private onUp = (e: PointerEvent): void => {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.el.classList.remove('dragging');
    if (this.el.hasPointerCapture(e.pointerId)) this.el.releasePointerCapture(e.pointerId);
    this.app.clearFlash();
    if (d.changed) this.app.commit(`${d.kind === 'move' ? 'Перемещение' : 'Размер'} ${d.id.toUpperCase()}`);
  };
}

function lockBadge(x: number, y: number): string {
  return `<g class="lock-badge" transform="translate(${fmt(x)} ${fmt(y)})"><rect width="18" height="18" rx="3"/><g transform="translate(1 1)" fill="none" stroke-width="1.4"><rect x="4.5" y="8" width="7" height="5" rx=".8"/><path d="M6 8V6.4a2 2 0 0 1 4 0V8"/></g></g>`;
}

/**
 * Заливка картинкой на холсте: pattern в объектных единицах прямоугольника I.
 * На каждом кадре меняется только матрица — картинка едет вместе с пересечением.
 */
class ImageFill {
  readonly id = 'cv-img-pattern';
  private pattern: SVGPatternElement;
  private image: SVGImageElement;
  private href = '';

  constructor(defs: SVGDefsElement) {
    this.pattern = svgEl('pattern', { id: this.id, patternContentUnits: 'objectBoundingBox', width: 1, height: 1 });
    this.image = svgEl('image', { preserveAspectRatio: 'none' });
    this.pattern.append(this.image);
    defs.append(this.pattern);
  }

  update(p: ImagePrim): string {
    const asset = getAsset(p.asset);
    if (!asset) return 'none';
    if (this.href !== asset.url) {
      this.href = asset.url;
      this.image.setAttribute('href', asset.url);
      this.image.setAttribute('width', String(p.natural.width));
      this.image.setAttribute('height', String(p.natural.height));
    }
    const [a, d, tx, ty] = patternMatrix(p);
    this.image.setAttribute('transform', `matrix(${a} 0 0 ${d} ${tx} ${ty})`);
    return `url(#${this.id})`;
  }
}

/** Переиспользуем узлы: на каждом кадре меняются только атрибуты. */
function syncPrims(g: SVGGElement, prims: ShapePrim[], imageFill: ImageFill): void {
  for (let i = 0; i < prims.length; i++) {
    const p = prims[i];
    const tag = p.kind === 'path' ? 'path' : 'rect';
    let el = g.children[i] as SVGElement | undefined;
    if (!el || el.tagName !== tag) {
      const n = svgEl(tag);
      if (el) g.replaceChild(n, el);
      else g.appendChild(n);
      el = n;
    }
    if (p.kind === 'path') {
      el.setAttribute('d', polysToD(p.polys));
      el.setAttribute('fill-rule', 'evenodd');
    } else {
      el.setAttribute('x', fmt(p.x));
      el.setAttribute('y', fmt(p.y));
      el.setAttribute('width', fmt(p.w));
      el.setAttribute('height', fmt(p.h));
    }
    const fill = p.kind === 'image' ? imageFill.update(p) : p.fill;
    const opacity = p.kind === 'image' ? 1 : p.opacity;
    el.setAttribute('fill', fill);
    if (opacity < 1) el.setAttribute('fill-opacity', fmt(opacity));
    else el.removeAttribute('fill-opacity');
    el.dataset.id = p.id;
  }
  while (g.children.length > prims.length) g.lastChild!.remove();
}
