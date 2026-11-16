import { describe, expect, it } from 'vitest';
import { makeGrid } from '../src/core/grid';
import { REFERENCE_SIGNS } from '../src/core/presets';
import type { Rect } from '../src/core/types';
import { validate } from '../src/core/validate';

const g8 = makeGrid({ n: 8, format: '1:1', margin: 0 });
const R = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });
const codes = (a: Rect, b: Rect, grid = g8, rules = { minSide: 2, allowNesting: false }) =>
  validate(a, b, grid, rules).violations.map((v) => v.code);

describe('validate: знаки с ref-grid.png', () => {
  REFERENCE_SIGNS.forEach((s, i) => {
    it(`Ref ${i + 1} — валидная композиция`, () => {
      const res = validate(s.a, s.b, g8);
      expect(res.violations).toEqual([]);
      expect(res.ok).toBe(true);
    });
    it(`Ref ${i + 1} — валидна и при перестановке A/B`, () => {
      expect(validate(s.b, s.a, g8).ok).toBe(true);
    });
  });
});

describe('validate: правило 1 — внутри рабочей области', () => {
  it('выход за правый край', () => expect(codes(R(6, 0, 3, 4), R(5, 2, 2, 4))).toContain('bounds'));
  it('отрицательные координаты', () => expect(codes(R(-1, 0, 3, 4), R(1, 2, 4, 4))).toContain('bounds'));
  it('касание краёв артборда разрешено', () => expect(codes(R(0, 0, 3, 4), R(2, 2, 6, 6))).toEqual([]));
  it('поле 1: форма у края артборда — нарушение', () => {
    const g = makeGrid({ n: 8, format: '1:1', margin: 1 });
    expect(codes(R(0, 1, 3, 3), R(2, 2, 4, 4), g)).toContain('bounds');
    expect(codes(R(1, 1, 3, 3), R(2, 2, 5, 5), g)).toEqual([]);
  });
});

describe('validate: правило 2 — пересечение ≥ 1×1', () => {
  it('не пересекаются', () => expect(codes(R(0, 0, 2, 2), R(4, 4, 2, 2))).toContain('no-overlap'));
  it('касаются краем — не пересечение', () => expect(codes(R(0, 0, 3, 3), R(3, 1, 3, 3))).toContain('no-overlap'));
  it('касаются углом — не пересечение', () => expect(codes(R(0, 0, 3, 3), R(3, 3, 3, 3))).toContain('no-overlap'));
  it('пересечение 1×1 — достаточно', () => expect(codes(R(0, 0, 3, 3), R(2, 2, 3, 3))).toEqual([]));
});

describe('validate: правило 3 — нет совпадающих рёбер', () => {
  it('общий левый край', () => expect(codes(R(1, 0, 3, 4), R(1, 2, 5, 4))).toContain('shared-edge'));
  it('общий правый край', () => expect(codes(R(0, 0, 4, 4), R(2, 2, 2, 4))).toContain('shared-edge'));
  it('общий верхний край', () => expect(codes(R(0, 1, 4, 3), R(2, 1, 4, 5))).toContain('shared-edge'));
  it('общий нижний край', () => expect(codes(R(0, 0, 4, 5), R(2, 2, 4, 3))).toContain('shared-edge'));
  it('сообщает про каждый совпавший край', () => {
    const res = validate(R(1, 1, 4, 4), R(1, 1, 4, 4), g8);
    expect(res.violations.filter((v) => v.code === 'shared-edge')).toHaveLength(4);
  });
});

describe('validate: правило 4 — минимальная сторона', () => {
  it('сторона 1 при min 2', () => expect(codes(R(0, 0, 1, 4), R(0, 2, 4, 3))).toContain('min-side'));
  it('настраивается: min 3', () => {
    expect(codes(R(0, 0, 3, 4), R(2, 2, 6, 4), g8, { minSide: 3, allowNesting: false })).toEqual([]);
    expect(codes(R(0, 0, 2, 4), R(1, 2, 6, 4), g8, { minSide: 3, allowNesting: false })).toContain('min-side');
  });
});

describe('validate: правило 5 — вложение', () => {
  const outer = R(1, 1, 6, 6);
  const inner = R(2, 2, 3, 3);
  it('по умолчанию запрещено', () => {
    expect(codes(outer, inner)).toEqual(['nested']);
    expect(codes(inner, outer)).toEqual(['nested']);
  });
  it('разрешается переключателем', () => {
    expect(codes(outer, inner, g8, { minSide: 2, allowNesting: true })).toEqual([]);
  });
  it('крест (каждая выходит за другую) — не вложение', () => {
    expect(codes(R(0, 2, 8, 3), R(2, 0, 3, 8))).toEqual([]);
  });
});

describe('validate: целые клетки', () => {
  it('дробные координаты — нарушение', () => expect(codes(R(0.5, 0, 3, 4), R(2, 2, 6, 4))).toContain('integer'));
});
