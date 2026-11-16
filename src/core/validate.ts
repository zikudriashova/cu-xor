import { containsRect, intersect } from './geometry';
import { workArea } from './grid';
import type { GridDims, Rect, Rules, ShapeId } from './types';

export const DEFAULT_RULES: Rules = { minSide: 2, allowNesting: false };

export type ViolationCode =
  | 'integer'
  | 'bounds'
  | 'min-side'
  | 'no-overlap'
  | 'shared-edge'
  | 'nested';

export interface Violation {
  code: ViolationCode;
  /** Какие формы виноваты — для подсветки. */
  shapes: ShapeId[];
  message: string;
}

export interface Validation {
  ok: boolean;
  violations: Violation[];
}

const L = (id: ShapeId) => id.toUpperCase();

/**
 * Единственное место, где живут правила композиции.
 * Генератор, мутация, ремонт после масштабирования и ручная правка вызывают только её.
 */
export function validate(a: Rect, b: Rect, grid: GridDims, rules: Rules = DEFAULT_RULES): Validation {
  const v: Violation[] = [];
  const area = workArea(grid);
  const shapes: [ShapeId, Rect][] = [
    ['a', a],
    ['b', b],
  ];

  for (const [id, r] of shapes) {
    if (![r.x, r.y, r.w, r.h].every(Number.isInteger)) {
      v.push({ code: 'integer', shapes: [id], message: `${L(id)}: координаты не в целых клетках` });
    }
    // 4. Каждая сторона не меньше minSide.
    if (r.w < rules.minSide || r.h < rules.minSide) {
      v.push({ code: 'min-side', shapes: [id], message: `${L(id)}: сторона меньше ${rules.minSide} кл.` });
    }
    // 1. Целиком внутри рабочей области (касаться краёв можно).
    if (r.x < area.x0 || r.y < area.y0 || r.x + r.w > area.x1 || r.y + r.h > area.y1) {
      v.push({ code: 'bounds', shapes: [id], message: `${L(id)} выходит за рабочую область` });
    }
  }

  // 2. Пересечение обязательно, не меньше 1×1 клетки.
  const I = intersect(a, b);
  if (!I || I.w < 1 || I.h < 1) {
    v.push({ code: 'no-overlap', shapes: ['a', 'b'], message: 'Формы не пересекаются (нужно ≥ 1×1)' });
  }

  // 3. Нет совпадающих рёбер.
  const edges: [string, number, number][] = [
    ['левые', a.x, b.x],
    ['правые', a.x + a.w, b.x + b.w],
    ['верхние', a.y, b.y],
    ['нижние', a.y + a.h, b.y + b.h],
  ];
  for (const [name, ea, eb] of edges) {
    if (ea === eb) v.push({ code: 'shared-edge', shapes: ['a', 'b'], message: `Совпадают ${name} края` });
  }

  // 5. Вложение (у вложенной формы нет хвоста за пределами пересечения).
  if (I && !rules.allowNesting) {
    if (containsRect(a, b)) v.push({ code: 'nested', shapes: ['b'], message: 'B целиком внутри A' });
    else if (containsRect(b, a)) v.push({ code: 'nested', shapes: ['a'], message: 'A целиком внутри B' });
  }

  return { ok: v.length === 0, violations: v };
}

export function isValid(a: Rect, b: Rect, grid: GridDims, rules: Rules = DEFAULT_RULES): boolean {
  return validate(a, b, grid, rules).ok;
}
