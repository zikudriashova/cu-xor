import { clonePair, toRect } from './geometry';
import { workArea } from './grid';
import { Rng } from './rng';
import type { Area, GridDims, Locks, Pair, Rect, Rules, ShapeId } from './types';
import { validate } from './validate';

const MAX_ATTEMPTS = 4000;

export interface GenerateInput {
  grid: GridDims;
  rules: Rules;
  seed: string;
  /** Заблокированные формы берутся из current без изменений. */
  locks?: Partial<Locks>;
  current?: Pair;
}

export interface GenerateResult {
  pair: Pair;
  ok: boolean;
  reason?: string;
}

/** Длина стороны: треугольное распределение на [m, L] — средние размеры чаще крайних. */
function sampleLen(rng: Rng, L: number, m: number): number {
  if (L <= m) return L;
  const t = (rng.next() + rng.next()) / 2;
  return m + Math.floor(t * (L - m + 1));
}

function sampleRect(rng: Rng, area: Area, m: number): Rect {
  const W = area.x1 - area.x0;
  const H = area.y1 - area.y0;
  const w = sampleLen(rng, W, m);
  const h = sampleLen(rng, H, m);
  return { x: area.x0 + rng.int(0, W - w), y: area.y0 + rng.int(0, H - h), w, h };
}

function allRects(area: Area, m: number): Rect[] {
  const out: Rect[] = [];
  const W = area.x1 - area.x0;
  const H = area.y1 - area.y0;
  for (let w = m; w <= W; w++)
    for (let h = m; h <= H; h++)
      for (let x = area.x0; x + w <= area.x1; x++)
        for (let y = area.y0; y + h <= area.y1; y++) out.push({ x, y, w, h });
  return out;
}

/**
 * Случайная валидная композиция. Детерминирована: тот же seed + те же настройки
 * (сетка, поле, правила, заблокированная форма) → тот же результат.
 */
export function generate(input: GenerateInput): GenerateResult {
  const { grid, rules, current } = input;
  const lockA = !!(input.locks?.a && current);
  const lockB = !!(input.locks?.b && current);
  const fallbackPair = current ? clonePair(current) : { a: { x: 0, y: 0, w: 2, h: 2 }, b: { x: 1, y: 1, w: 2, h: 2 } };

  if (lockA && lockB) return { pair: fallbackPair, ok: false, reason: 'Обе формы заблокированы' };

  const rng = new Rng(input.seed);
  const area = workArea(grid);
  const m = Math.max(1, rules.minSide);
  if (area.x1 - area.x0 < m || area.y1 - area.y0 < m) {
    return { pair: fallbackPair, ok: false, reason: 'Рабочая область меньше минимальной стороны' };
  }

  const fixedA = lockA ? toRect(current!.a) : null;
  const fixedB = lockB ? toRect(current!.b) : null;

  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    const a = fixedA ?? sampleRect(rng, area, m);
    const b = fixedB ?? sampleRect(rng, area, m);
    if (validate(a, b, grid, rules).ok) return { pair: { a, b }, ok: true };
  }

  // Запасной путь: полный перебор (на практике почти не нужен).
  const all = rng.shuffle(allRects(area, m));
  if (fixedA || fixedB) {
    for (const r of all) {
      const a = fixedA ?? r;
      const b = fixedB ?? r;
      if (validate(a, b, grid, rules).ok) return { pair: { a: toRect(a), b: toRect(b) }, ok: true };
    }
    return { pair: fallbackPair, ok: false, reason: 'Для заблокированной формы нет валидной пары' };
  }
  const tries = Math.min(all.length, 300);
  for (let i = 0; i < tries; i++) {
    for (const r of all) {
      if (validate(all[i], r, grid, rules).ok) return { pair: { a: toRect(all[i]), b: toRect(r) }, ok: true };
    }
  }
  return { pair: fallbackPair, ok: false, reason: 'Нет валидной композиции при текущих настройках' };
}

type MutOp = 'move-x' | 'move-y' | 'left' | 'right' | 'top' | 'bottom';
const MUT_OPS: MutOp[] = ['move-x', 'move-y', 'left', 'right', 'top', 'bottom'];

export function applyMutation(r: Rect, op: MutOp, d: number): Rect {
  const o = toRect(r);
  switch (op) {
    case 'move-x': o.x += d; break;
    case 'move-y': o.y += d; break;
    case 'left': o.x += d; o.w -= d; break;
    case 'right': o.w += d; break;
    case 'top': o.y += d; o.h -= d; break;
    case 'bottom': o.h += d; break;
  }
  return o;
}

export interface MutateInput {
  grid: GridDims;
  rules: Rules;
  pair: Pair;
  locks?: Partial<Locks>;
  rng: Rng;
}

/** Сдвиг или ресайз одной незаблокированной формы на 1–2 клетки с сохранением валидности. */
export function mutate(input: MutateInput): Pair | null {
  const ids = (['a', 'b'] as ShapeId[]).filter((id) => !input.locks?.[id]);
  const cands: [ShapeId, MutOp, number][] = [];
  for (const id of ids) for (const op of MUT_OPS) for (const d of [-2, -1, 1, 2]) cands.push([id, op, d]);
  input.rng.shuffle(cands);
  for (const [id, op, d] of cands) {
    const next = clonePair(input.pair);
    next[id] = applyMutation(next[id], op, d);
    if (validate(next.a, next.b, input.grid, input.rules).ok) return next;
  }
  return null;
}
