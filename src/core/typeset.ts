import { intersect } from './geometry';
import { makeGrid } from './grid';
import type { FormatId, GridSpec, LogoCorner, Mode, Pair, Rect, ShapeId } from './types';

/**
 * Типографика поверх композиции: заголовок и подпись встают в видимые части форм A и B,
 * лого — в свободный угол артборда.
 *
 * Все размеры здесь — в «референсных» px: короткая сторона артборда = 960, как в макетах Figma
 * (модуль 24, клетка 40). При рендере всё масштабируется вместе с клеткой.
 *
 * Правило: кегль задан и не подгоняется, перенос — только по словам (по буквам нельзя).
 * Если хотя бы один текст не помещается — типографика и лого не ставятся совсем.
 */
export const REF_SHORT = 960;
export const TITLE_LH = 0.8;
export const INFO_LH = 1;
/** Высота лого и отступ от края артборда — как у «CU Logo» в макетах. */
export const LOGO_H = 97;
export const LOGO_MARGIN = 40;
/** По этой букве выравнивается верх текста: прописная без выносных элементов. */
export const CAP_SAMPLE = 'Н';

/** Кегль заголовка по форматам (подпись — половина). 4:5 и 5:4 — между соседними форматами, в макетах их нет. */
export const DEFAULT_TITLE_SIZES: Record<FormatId, number> = {
  '1:1': 100,
  '2:3': 120,
  '3:2': 100,
  '4:5': 110,
  '5:4': 100,
  '1:2': 160,
  '2:1': 180,
};

export type Corner = Exclude<LogoCorner, 'auto'>;
/** Порядок поиска свободного угла для «Авто». */
export const CORNER_ORDER: readonly Corner[] = ['tr', 'tl', 'br', 'bl'];

/** Чернильные границы строки от точки начала на базовой линии — как TextMetrics.actualBoundingBox*. */
export interface Ink {
  left: number;
  right: number;
  ascent: number;
  descent: number;
}
export type Measure = (text: string, size: number) => Ink;

export type TextRole = 'title' | 'info';

export interface TypeInput {
  title: string;
  info: string;
  titleSize: number;
  infoSize: number;
  /** Обычный отступ текста от края контейнера и минимальный — для тесных мест. */
  pad: number;
  minPad: number;
  /** Пропорция лого (ширина / высота) и угол; null — без лого. */
  logo: { aspect: number; corner: LogoCorner } | null;
}

export interface PlacedLine {
  text: string;
  /** Начало строки на базовой линии. */
  x: number;
  y: number;
}

export interface PlacedText {
  role: TextRole;
  shape: ShapeId;
  size: number;
  lineHeight: number;
  lines: PlacedLine[];
  /** Контейнер (полоса видимой части формы) и чернильный габарит текста. */
  box: Rect;
  ink: Rect;
  pad: number;
}

export interface PlacedLogo extends Rect {
  corner: Corner;
}

interface Base {
  /** Размер клетки в референсных px и артборд. */
  refCell: number;
  width: number;
  height: number;
}
export type TypeResult = (Base & { ok: true; texts: PlacedText[]; logo: PlacedLogo | null }) | (Base & { ok: false; reason: string });

// ---------- контейнеры ----------

/**
 * Прямоугольник минус дырка = до четырёх полос (слева, справа, сверху, снизу от дырки).
 * Это ровно все максимальные прямоугольники, которые помещаются в остаток.
 */
export function bands(r: Rect, hole: Rect | null): Rect[] {
  const I = hole ? intersect(r, hole) : null;
  if (!I) return [r];
  const R = r.x + r.w;
  const B = r.y + r.h;
  const IR = I.x + I.w;
  const IB = I.y + I.h;
  const out: Rect[] = [];
  if (I.x > r.x) out.push({ x: r.x, y: r.y, w: I.x - r.x, h: r.h });
  if (IR < R) out.push({ x: IR, y: r.y, w: R - IR, h: r.h });
  if (I.y > r.y) out.push({ x: r.x, y: r.y, w: r.w, h: I.y - r.y });
  if (IB < B) out.push({ x: r.x, y: IB, w: r.w, h: B - IB });
  return out;
}

/**
 * Видимые части форм — контейнеры для текста. Пересечение текстом не занимается:
 * в Exclude это вырез, в Intersect — третий цвет. В Overlay верхняя форма видна целиком.
 */
export function containers(mode: Mode, top: ShapeId, pair: Pair): Record<ShapeId, Rect[]> {
  const I = intersect(pair.a, pair.b);
  const out: Record<ShapeId, Rect[]> = { a: bands(pair.a, I), b: bands(pair.b, I) };
  if (mode === 'overlay') out[top] = [pair[top]];
  return out;
}

// ---------- набор ----------

/** Перенос только по словам. null — какое-то слово длиннее строки. Явные переводы строки сохраняются. */
export function wrapWords(text: string, maxW: number, size: number, measure: Measure): string[] | null {
  const width = (s: string) => {
    const m = measure(s, size);
    return m.left + m.right;
  };
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push('');
      continue;
    }
    let cur = '';
    for (const w of words) {
      const cand = cur ? `${cur} ${w}` : w;
      if (width(cand) <= maxW) {
        cur = cand;
        continue;
      }
      if (!cur || width(w) > maxW) return null;
      lines.push(cur);
      cur = w;
    }
    lines.push(cur);
  }
  while (lines.length && !lines[0]) lines.shift();
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  return lines;
}

interface Spec {
  role: TextRole;
  text: string;
  size: number;
  lineHeight: number;
}

interface Fit {
  lines: PlacedLine[];
  count: number;
  ink: Rect;
}

/** Текст в левом верхнем углу контейнера: верх прописных и левый край — на отступе. */
function place(spec: Spec, box: Rect, pad: number, measure: Measure): Fit | null {
  const maxW = box.w - 2 * pad;
  const maxH = box.h - 2 * pad;
  if (maxW <= 0 || maxH <= 0) return null;
  const lines = wrapWords(spec.text, maxW, spec.size, measure);
  if (!lines || !lines.length) return null;
  const inks = lines.map((l) => measure(l, spec.size));
  const left = Math.max(...inks.map((m, i) => (lines[i] ? m.left : -Infinity)));
  const right = Math.max(...inks.map((m, i) => (lines[i] ? m.right : -Infinity)));
  if (left + right > maxW) return null;
  const pitch = spec.size * spec.lineHeight;
  const x = box.x + pad + left;
  const y0 = box.y + pad + measure(CAP_SAMPLE, spec.size).ascent;
  let top = Infinity;
  let bottom = -Infinity;
  const placed: PlacedLine[] = [];
  lines.forEach((text, i) => {
    if (!text) return;
    const y = y0 + i * pitch;
    top = Math.min(top, y - inks[i].ascent);
    bottom = Math.max(bottom, y + inks[i].descent);
    placed.push({ text, x, y });
  });
  if (bottom > box.y + box.h - pad) return null;
  return { lines: placed, count: lines.length, ink: { x: box.x + pad, y: top, w: left + right, h: bottom - top } };
}

type Score = [number, number, number];
const less = (p: Score, q: Score) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2];

interface Option extends Fit {
  box: Rect;
  pad: number;
  score: Score;
}

/** Тесный отступ «стоит» полторы строки: берём его, только если он экономит две строки и больше или иначе не влезает. */
const TIGHT_PENALTY = 1.5;

/**
 * Лучшее место для текста среди полос одной формы: меньше строк (с учётом штрафа за тесноту) →
 * обычный отступ → полоса крупнее. Так ведут себя макеты: 4 строки с обычным отступом лучше 3 тесных,
 * но одна строка вплотную лучше четырёх.
 */
function bestIn(spec: Spec, boxes: Rect[], pads: number[], measure: Measure): Option | null {
  let best: Option | null = null;
  for (const [pi, pad] of pads.entries()) {
    for (const box of boxes) {
      const fit = place(spec, box, pad, measure);
      if (!fit) continue;
      const score: Score = [fit.count + (pi > 0 ? TIGHT_PENALTY : 0), pi, -box.w * box.h];
      if (!best || less(score, best.score) < 0) best = { ...fit, box, pad, score };
    }
  }
  return best;
}

const overlaps = (p: Rect, q: Rect) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
const scaleRect = (r: Rect, s: number): Rect => ({ x: r.x * s, y: r.y * s, w: r.w * s, h: r.h * s });

export interface TypesetDoc extends GridSpec {
  mode: Mode;
  top: ShapeId;
}

const NAME: Record<TextRole, string> = { title: 'Заголовок', info: 'Подпись' };

export function typeset(doc: TypesetDoc, pair: Pair, input: TypeInput, measure: Measure): TypeResult {
  const g = makeGrid(doc);
  const refCell = REF_SHORT / Math.min(g.cols, g.rows);
  const base: Base = { refCell, width: g.cols * refCell, height: g.rows * refCell };
  const fail = (reason: string): TypeResult => ({ ...base, ok: false, reason });

  const boxes = containers(doc.mode, doc.top, pair);
  const px: Record<ShapeId, Rect[]> = { a: boxes.a.map((r) => scaleRect(r, refCell)), b: boxes.b.map((r) => scaleRect(r, refCell)) };
  const pads = input.minPad < input.pad ? [input.pad, input.minPad] : [input.pad];
  const specs: Spec[] = [];
  if (input.title.trim()) specs.push({ role: 'title', text: input.title, size: input.titleSize, lineHeight: TITLE_LH });
  if (input.info.trim()) specs.push({ role: 'info', text: input.info, size: input.infoSize, lineHeight: INFO_LH });

  const fits = specs.map((s) => ({ a: bestIn(s, px.a, pads, measure), b: bestIn(s, px.b, pads, measure) }));
  const done = (spec: Spec, shape: ShapeId, o: Option): PlacedText => ({
    role: spec.role,
    shape,
    size: spec.size,
    lineHeight: spec.lineHeight,
    lines: o.lines,
    box: o.box,
    ink: o.ink,
    pad: o.pad,
  });

  let texts: PlacedText[] = [];
  for (const [i, f] of fits.entries()) {
    if (!f.a && !f.b) return fail(`${NAME[specs[i].role]} не помещается ни в A, ни в B`);
  }
  if (specs.length === 1) {
    const f = fits[0];
    const shape: ShapeId = !f.b || (f.a && less(f.a.score, f.b.score) <= 0) ? 'a' : 'b';
    texts = [done(specs[0], shape, f[shape]!)];
  } else if (specs.length === 2) {
    // Тексты — в разные формы. Из двух раскладок берём ту, где заголовку удобнее, потом подписи.
    const options = (['a', 'b'] as ShapeId[])
      .map((s) => {
        const o: ShapeId = s === 'a' ? 'b' : 'a';
        const t = fits[0][s];
        const n = fits[1][o];
        return t && n ? { title: s, info: o, t, n } : null;
      })
      .filter((v) => v !== null);
    if (!options.length) return fail('Заголовок и подпись помещаются только в одну и ту же форму');
    options.sort((p, q) => less(p.t.score, q.t.score) || less(p.n.score, q.n.score));
    const best = options[0];
    texts = [done(specs[0], best.title, best.t), done(specs[1], best.info, best.n)];
  }

  let logo: PlacedLogo | null = null;
  if (input.logo) {
    const h = LOGO_H;
    const w = h * input.logo.aspect;
    const m = LOGO_MARGIN;
    const W = base.width;
    const H = base.height;
    const at: Record<Corner, Rect> = {
      tl: { x: m, y: m, w, h },
      tr: { x: W - m - w, y: m, w, h },
      bl: { x: m, y: H - m - h, w, h },
      br: { x: W - m - w, y: H - m - h, w, h },
    };
    const blocked = [scaleRect(pair.a, refCell), scaleRect(pair.b, refCell), ...texts.map((t) => t.ink)];
    const order = input.logo.corner === 'auto' ? CORNER_ORDER : [input.logo.corner];
    const free = order.find((c) => at[c].x >= 0 && at[c].y >= 0 && !blocked.some((r) => overlaps(r, at[c])));
    if (!free) return fail(input.logo.corner === 'auto' ? 'Лого некуда поставить: все углы заняты формами' : 'Выбранный угол для лого занят формой');
    logo = { ...at[free], corner: free };
  }
  return { ...base, ok: true, texts, logo };
}
