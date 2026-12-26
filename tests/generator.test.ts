import { describe, expect, it } from 'vitest';
import { generate, mutate } from '../src/core/generator';
import { pairEq } from '../src/core/geometry';
import { FORMAT_ORDER, feasibleMinSide, makeGrid } from '../src/core/grid';
import { REFERENCE_GRID, REFERENCE_SIGNS } from '../src/core/presets';
import { repair, rescalePair } from '../src/core/rescale';
import { Rng, randomSeed } from '../src/core/rng';
import { MARGINS, MODULES, type Pair, type Rules } from '../src/core/types';
import { validate } from '../src/core/validate';

const rules: Rules = { minSide: 2, allowNesting: false };
const g8 = makeGrid({ n: 8, format: '1:1', margin: 0 });

describe('сетка', () => {
  it('все модули × форматы дают целое число клеток', () => {
    for (const n of MODULES)
      for (const format of FORMAT_ORDER) {
        const g = makeGrid({ n, format, margin: 0 });
        expect(Number.isInteger(g.cols) && Number.isInteger(g.rows)).toBe(true);
        expect(Math.min(g.cols, g.rows)).toBe(n);
      }
  });
});

describe('форматы 2:1 и 1:2', () => {
  it('2:1 — 2N×N, 1:2 — N×2N для всех модулей', () => {
    for (const n of MODULES) {
      const wide = makeGrid({ n, format: '2:1', margin: 0 });
      const tall = makeGrid({ n, format: '1:2', margin: 0 });
      expect([wide.cols, wide.rows]).toEqual([2 * n, n]);
      expect([tall.cols, tall.rows]).toEqual([n, 2 * n]);
    }
  });
});

describe('generate', () => {
  it('1000 генераций подряд (8×8, по умолчанию) — ни одной невалидной', () => {
    for (let i = 0; i < 1000; i++) {
      const res = generate({ grid: g8, rules, seed: `S${i}` });
      expect(res.ok).toBe(true);
      const v = validate(res.pair.a, res.pair.b, g8, rules);
      if (!v.ok) throw new Error(`seed S${i}: ${v.violations.map((x) => x.message).join('; ')}`);
    }
  });

  it('1000 генераций со случайными seed — валидны', () => {
    for (let i = 0; i < 1000; i++) {
      const res = generate({ grid: g8, rules, seed: randomSeed() });
      expect(validate(res.pair.a, res.pair.b, g8, rules).ok).toBe(true);
    }
  });

  it('все модули × форматы × поля × вложение — 100 генераций на конфигурацию', () => {
    for (const n of MODULES)
      for (const format of FORMAT_ORDER)
        for (const margin of MARGINS)
          for (const allowNesting of [false, true]) {
            const grid = makeGrid({ n, format, margin });
            const r = { minSide: 2, allowNesting };
            for (let i = 0; i < 100; i++) {
              const res = generate({ grid, rules: r, seed: `${n}${format}${margin}${allowNesting}${i}` });
              const v = validate(res.pair.a, res.pair.b, grid, r);
              if (!res.ok || !v.ok) throw new Error(`${n} ${format} m${margin}: ${res.reason ?? v.violations[0]?.message}`);
            }
          }
  });

  it('предельная мин. сторона тоже генерируется', () => {
    for (const n of MODULES)
      for (const margin of MARGINS) {
        const grid = makeGrid({ n, format: '1:1', margin });
        const r = { minSide: feasibleMinSide(grid), allowNesting: false };
        const res = generate({ grid, rules: r, seed: 'EDGE' });
        expect(res.ok).toBe(true);
        expect(validate(res.pair.a, res.pair.b, grid, r).ok).toBe(true);
      }
  });

  it('тот же seed + те же настройки → тот же результат', () => {
    const grid = makeGrid({ n: 16, format: '2:3', margin: 1 });
    for (const seed of ['K3F9Q2', 'HELLO', 'A']) {
      const a = generate({ grid, rules, seed });
      const b = generate({ grid, rules, seed });
      expect(pairEq(a.pair, b.pair)).toBe(true);
    }
  });

  it('разные seed дают разнообразие', () => {
    const set = new Set<string>();
    for (let i = 0; i < 50; i++) set.add(JSON.stringify(generate({ grid: g8, rules, seed: `V${i}` }).pair));
    expect(set.size).toBeGreaterThan(40);
  });

  it('замок: заблокированная форма не меняется', () => {
    const current: Pair = { a: { x: 0, y: 0, w: 3, h: 4 }, b: { x: 2, y: 2, w: 6, h: 4 } };
    for (let i = 0; i < 200; i++) {
      const res = generate({ grid: g8, rules, seed: `L${i}`, locks: { a: true }, current });
      expect(res.ok).toBe(true);
      expect(res.pair.a).toEqual(current.a);
      expect(validate(res.pair.a, res.pair.b, g8, rules).ok).toBe(true);
    }
  });

  it('обе формы заблокированы — ничего не делаем', () => {
    const current: Pair = { a: { x: 0, y: 0, w: 3, h: 4 }, b: { x: 2, y: 2, w: 6, h: 4 } };
    const res = generate({ grid: g8, rules, seed: 'X', locks: { a: true, b: true }, current });
    expect(res.ok).toBe(false);
    expect(res.pair).toEqual(current);
  });
});

describe('mutate', () => {
  it('сохраняет валидность и меняет одну форму на 1–2 клетки', () => {
    const rng = new Rng('mut');
    let pair = generate({ grid: g8, rules, seed: 'BASE' }).pair;
    for (let i = 0; i < 500; i++) {
      const next = mutate({ grid: g8, rules, pair, rng });
      expect(next).not.toBeNull();
      expect(validate(next!.a, next!.b, g8, rules).ok).toBe(true);
      const changed = (['a', 'b'] as const).filter((id) => JSON.stringify(next![id]) !== JSON.stringify(pair[id]));
      expect(changed).toHaveLength(1);
      const id = changed[0];
      const d = Math.max(
        Math.abs(next![id].x - pair[id].x),
        Math.abs(next![id].y - pair[id].y),
        Math.abs(next![id].w - pair[id].w),
        Math.abs(next![id].h - pair[id].h),
      );
      expect(d).toBeGreaterThanOrEqual(1);
      expect(d).toBeLessThanOrEqual(2);
      pair = next!;
    }
  });

  it('уважает замок', () => {
    const rng = new Rng('lock');
    const pair = REFERENCE_SIGNS[1];
    for (let i = 0; i < 100; i++) {
      const next = mutate({ grid: g8, rules, pair, locks: { b: true }, rng });
      expect(next!.b).toEqual(pair.b);
    }
  });
});

describe('rescale + repair', () => {
  it('референсы переносятся на любую сетку и остаются валидными', () => {
    const from = makeGrid(REFERENCE_GRID);
    for (const n of MODULES)
      for (const format of FORMAT_ORDER)
        for (const margin of MARGINS) {
          const to = makeGrid({ n, format, margin });
          for (const s of REFERENCE_SIGNS) {
            const res = rescalePair(s, from, to, rules);
            if (res.status !== 'failed') expect(validate(res.pair.a, res.pair.b, to, rules).ok).toBe(true);
          }
        }
  });

  it('8 → 16 → 8 возвращает исходный знак', () => {
    const g16 = makeGrid({ n: 16, format: '1:1', margin: 0 });
    for (const s of REFERENCE_SIGNS) {
      const up = rescalePair(s, g8, g16, rules);
      expect(up.status).toBe('exact');
      const down = rescalePair(up.pair, g16, g8, rules);
      expect(down.pair).toEqual({ a: s.a, b: s.b });
    }
  });

  it('случайные композиции 24 → 8 после ремонта валидны', () => {
    const g24 = makeGrid({ n: 24, format: '3:2', margin: 0 });
    const g8m = makeGrid({ n: 8, format: '3:2', margin: 1 });
    let failed = 0;
    for (let i = 0; i < 300; i++) {
      const p = generate({ grid: g24, rules, seed: `R${i}` }).pair;
      const res = rescalePair(p, g24, g8m, rules);
      if (res.status === 'failed') failed++;
      else expect(validate(res.pair.a, res.pair.b, g8m, rules).ok).toBe(true);
    }
    expect(failed).toBeLessThan(15);
  });

  it('repair минимально чинит совпавший край', () => {
    const broken: Pair = { a: { x: 1, y: 0, w: 3, h: 4 }, b: { x: 1, y: 2, w: 5, h: 4 } };
    const fixed = repair(broken, g8, rules)!;
    expect(validate(fixed.a, fixed.b, g8, rules).ok).toBe(true);
    const cost =
      Math.abs(fixed.a.x - broken.a.x) + Math.abs(fixed.a.x + fixed.a.w - (broken.a.x + broken.a.w)) +
      Math.abs(fixed.b.x - broken.b.x) + Math.abs(fixed.b.x + fixed.b.w - (broken.b.x + broken.b.w)) +
      Math.abs(fixed.a.y - broken.a.y) + Math.abs(fixed.b.y - broken.b.y) +
      Math.abs(fixed.a.y + fixed.a.h - (broken.a.y + broken.a.h)) + Math.abs(fixed.b.y + fixed.b.h - (broken.b.y + broken.b.h));
    expect(cost).toBe(1);
  });
});
