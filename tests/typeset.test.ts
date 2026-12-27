import { describe, expect, it } from 'vitest';
import { DEFAULT_TITLE_SIZES, type Measure, type TypeInput, bands, containers, typeset, wrapWords } from '../src/core/typeset';
import { generate, mutate } from '../src/core/generator';
import { makeGrid } from '../src/core/grid';
import { Rng } from '../src/core/rng';
import type { FormatId, Pair } from '../src/core/types';
import { validate } from '../src/core/validate';

/**
 * Узкий антиквенный шрифт без браузера: ширина ~0.39 em на знак, пробел 0.2 em.
 * Подобрано по реальным размерам CU Serif Condensed из макетов Figma («Центральный» при 50 px ≈ 213 px).
 */
const fakeMeasure: Measure = (text, size) => {
  let w = 0;
  for (const ch of text) w += ch === ' ' ? 0.2 : 0.39;
  return { left: 0, right: w * size, ascent: 0.72 * size, descent: /[дрфуцщДЦЩ]/.test(text) ? 0.22 * size : 0 };
};

const TITLE = 'День открытых дверей 2027';
const INFO = 'Центральный Телеграф\n25.12 15:00';

const input = (format: FormatId, patch: Partial<TypeInput> = {}): TypeInput => ({
  title: TITLE,
  info: INFO,
  titleSize: DEFAULT_TITLE_SIZES[format],
  infoSize: DEFAULT_TITLE_SIZES[format] / 2,
  pad: 24,
  minPad: 12,
  logo: { aspect: 424 / 180, corner: 'auto' },
  ...patch,
});

const doc = (format: FormatId) => ({ n: 24 as const, format, margin: 0 as const, mode: 'exclude' as const, top: 'b' as const });

interface Case {
  name: string;
  format: FormatId;
  pair: Pair;
}

// Геометрия снята с макетов в Figma (Section 1, модуль 24, клетка 40 px).
const GOOD: Case[] = [
  { name: '2:1 #1', format: '2:1', pair: { a: { x: 3, y: 3, w: 19, h: 7 }, b: { x: 10, y: 9, w: 31, h: 12 } } },
  { name: '2:1 #2', format: '2:1', pair: { a: { x: 15, y: 4, w: 28, h: 19 }, b: { x: 1, y: 6, w: 24, h: 10 } } },
  { name: '2:3 #1', format: '2:3', pair: { a: { x: 3, y: 12, w: 17, h: 22 }, b: { x: 8, y: 6, w: 14, h: 20 } } },
  { name: '2:3 #2', format: '2:3', pair: { a: { x: 1, y: 4, w: 20, h: 24 }, b: { x: 8, y: 11, w: 12, h: 22 } } },
  { name: '1:2', format: '1:2', pair: { a: { x: 6, y: 10, w: 15, h: 32 }, b: { x: 3, y: 2, w: 12, h: 15 } } },
  { name: '1:1', format: '1:1', pair: { a: { x: 2, y: 8, w: 14, h: 13 }, b: { x: 6, y: 4, w: 15, h: 10 } } },
];
const EDGE: Case[] = [
  { name: 'edge 1:1', format: '1:1', pair: { a: { x: 12, y: 16, w: 8, h: 5 }, b: { x: 1, y: 1, w: 13, h: 21 } } },
  { name: 'edge 3:2', format: '3:2', pair: { a: { x: 3, y: 10, w: 23, h: 11 }, b: { x: 12, y: 4, w: 6, h: 13 } } },
];
const BAD: Case[] = [
  { name: 'X 2:1 полоса в 1 клетку', format: '2:1', pair: { a: { x: 8, y: 6, w: 34, h: 9 }, b: { x: 1, y: 4, w: 40, h: 14 } } },
  { name: 'X 2:1 обрезок 5×4', format: '2:1', pair: { a: { x: 7, y: 7, w: 23, h: 11 }, b: { x: 2, y: 12, w: 12, h: 4 } } },
  { name: 'X 2:3 полоса 5×2', format: '2:3', pair: { a: { x: 5, y: 6, w: 5, h: 20 }, b: { x: 4, y: 8, w: 15, h: 26 } } },
  { name: 'X 2:3 полоса 9×2', format: '2:3', pair: { a: { x: 9, y: 12, w: 9, h: 23 }, b: { x: 1, y: 1, w: 19, h: 32 } } },
  { name: 'X 1:2 колонна 4 клетки', format: '1:2', pair: { a: { x: 6, y: 3, w: 14, h: 38 }, b: { x: 2, y: 7, w: 6, h: 39 } } },
];

describe('typeset: контейнеры', () => {
  it('прямоугольник минус дырка — до четырёх полос', () => {
    expect(bands({ x: 0, y: 0, w: 10, h: 10 }, { x: 3, y: 3, w: 4, h: 4 })).toHaveLength(4);
    expect(bands({ x: 0, y: 0, w: 10, h: 10 }, { x: 0, y: 0, w: 4, h: 4 })).toEqual([
      { x: 4, y: 0, w: 6, h: 10 },
      { x: 0, y: 4, w: 10, h: 6 },
    ]);
    expect(bands({ x: 0, y: 0, w: 4, h: 4 }, null)).toEqual([{ x: 0, y: 0, w: 4, h: 4 }]);
  });

  it('вложенная форма в Exclude целиком вырезана — контейнера нет', () => {
    const c = containers('exclude', 'b', { a: { x: 0, y: 0, w: 10, h: 10 }, b: { x: 2, y: 2, w: 3, h: 3 } });
    expect(c.b).toHaveLength(0);
    expect(c.a).toHaveLength(4);
  });

  it('в Overlay верхняя форма видна целиком', () => {
    const c = containers('overlay', 'b', { a: { x: 0, y: 0, w: 6, h: 6 }, b: { x: 3, y: 3, w: 6, h: 6 } });
    expect(c.b).toEqual([{ x: 3, y: 3, w: 6, h: 6 }]);
    expect(c.a).toHaveLength(2);
  });
});

describe('typeset: перенос', () => {
  it('только по словам, явные переводы строки сохраняются', () => {
    expect(wrapWords(INFO, 10000, 50, fakeMeasure)).toEqual(['Центральный Телеграф', '25.12 15:00']);
    expect(wrapWords(INFO, 240, 50, fakeMeasure)).toEqual(['Центральный', 'Телеграф', '25.12 15:00']);
  });

  it('слово длиннее строки — не помещается (по буквам не переносим)', () => {
    expect(wrapWords(INFO, 150, 50, fakeMeasure)).toBeNull();
  });
});

describe('typeset: макеты из Figma', () => {
  for (const c of [...GOOD, ...EDGE]) {
    it(`${c.name}: заголовок, подпись и лого помещаются`, () => {
      const r = typeset(doc(c.format), c.pair, input(c.format), fakeMeasure);
      expect(r.ok, r.ok ? '' : r.reason).toBe(true);
      if (!r.ok) return;
      expect(r.texts.map((t) => t.role)).toEqual(['title', 'info']);
      // Тексты — в разных формах и целиком внутри своих контейнеров.
      expect(r.texts[0].shape).not.toBe(r.texts[1].shape);
      for (const t of r.texts) {
        expect(t.ink.x).toBeGreaterThanOrEqual(t.box.x + t.pad - 1e-6);
        expect(t.ink.x + t.ink.w).toBeLessThanOrEqual(t.box.x + t.box.w - t.pad + 1e-6);
        expect(t.ink.y + t.ink.h).toBeLessThanOrEqual(t.box.y + t.box.h - t.pad + 1e-6);
      }
      expect(r.logo).not.toBeNull();
    });
  }

  for (const c of BAD) {
    it(`${c.name}: не помещается → ни текста, ни лого`, () => {
      const r = typeset(doc(c.format), c.pair, input(c.format), fakeMeasure);
      expect(r.ok).toBe(false);
    });
  }

  it('2:1 #1: заголовок встаёт в B, подпись — в A (как в макете)', () => {
    const r = typeset(doc('2:1'), GOOD[0].pair, input('2:1'), fakeMeasure);
    if (!r.ok) throw new Error(r.reason);
    expect(r.texts.find((t) => t.role === 'title')!.shape).toBe('b');
    expect(r.texts.find((t) => t.role === 'info')!.shape).toBe('a');
    expect(r.texts.find((t) => t.role === 'title')!.lines.map((l) => l.text)).toEqual(['День открытых', 'дверей 2027']);
  });

  it('edge 3:2: тесный отступ, если он экономит строки — заголовок в одну строку внизу', () => {
    const r = typeset(doc('3:2'), EDGE[1].pair, input('3:2', { titleSize: 96 }), fakeMeasure);
    if (!r.ok) throw new Error(r.reason);
    const title = r.texts.find((t) => t.role === 'title')!;
    expect(title.lines).toHaveLength(1);
    expect(title.box.y).toBe(17 * 40);
  });

  it('кегль больше — тот же макет перестаёт помещаться', () => {
    const r = typeset(doc('1:1'), GOOD[5].pair, input('1:1', { titleSize: 200, infoSize: 100 }), fakeMeasure);
    expect(r.ok).toBe(false);
  });

  it('лого: Авто — первый свободный угол, занятый угол — отказ', () => {
    const auto = typeset(doc('1:1'), GOOD[5].pair, input('1:1'), fakeMeasure);
    if (!auto.ok) throw new Error(auto.reason);
    expect(auto.logo!.corner).toBe('tr');
    // Форма A занимает нижний левый угол — лого туда не встаёт, и весь слой не ставится.
    const tight = typeset(doc('1:1'), { a: { x: 0, y: 8, w: 16, h: 16 }, b: { x: 6, y: 4, w: 15, h: 10 } }, input('1:1', { logo: { aspect: 2.35, corner: 'bl' } }), fakeMeasure);
    expect(tight.ok).toBe(false);
  });

  it('без текста и лого — пустой слой, но ok', () => {
    const r = typeset(doc('1:1'), GOOD[5].pair, input('1:1', { title: '', info: ' ', logo: null }), fakeMeasure);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.texts).toHaveLength(0);
  });

  it('один текст — встаёт туда, где ему лучше', () => {
    const r = typeset(doc('2:1'), GOOD[0].pair, input('2:1', { info: '' }), fakeMeasure);
    if (!r.ok) throw new Error(r.reason);
    expect(r.texts).toHaveLength(1);
    expect(r.texts[0].shape).toBe('b');
  });
});

describe('генерация «под текст»', () => {
  const rules = { minSide: 2, allowNesting: false };
  const fits = (format: FormatId, patch: Partial<TypeInput> = {}) => (pair: Pair) =>
    typeset(doc(format), pair, input(format, patch), fakeMeasure).ok;

  it('в каждом формате все сгенерированные композиции вмещают текст и лого', () => {
    for (const format of ['1:1', '2:3', '3:2', '4:5', '5:4', '1:2', '2:1'] as FormatId[]) {
      const grid = makeGrid(doc(format));
      const accept = fits(format);
      for (let i = 0; i < 40; i++) {
        const res = generate({ grid, rules, seed: `FIT${format}${i}`, accept });
        expect(res.ok).toBe(true);
        expect(res.fit, `${format} FIT${i}`).toBeUndefined();
        expect(validate(res.pair.a, res.pair.b, grid, rules).ok).toBe(true);
        expect(accept(res.pair)).toBe(true);
      }
    }
  });

  it('тот же seed → та же композиция и с фильтром', () => {
    const grid = makeGrid(doc('1:2'));
    const a = generate({ grid, rules, seed: 'SAME', accept: fits('1:2') });
    const b = generate({ grid, rules, seed: 'SAME', accept: fits('1:2') });
    expect(a.pair).toEqual(b.pair);
  });

  it('текст не помещается никуда — валидная композиция с пометкой fit: false', () => {
    const grid = makeGrid(doc('2:1'));
    const res = generate({ grid, rules, seed: 'HUGE', accept: fits('2:1', { titleSize: 900 }) });
    expect(res.ok).toBe(true);
    expect(res.fit).toBe(false);
    expect(validate(res.pair.a, res.pair.b, grid, rules).ok).toBe(true);
  });

  it('замок: заблокированная форма остаётся, вторая подбирается под текст', () => {
    const grid = makeGrid(doc('2:1'));
    const current: Pair = { a: { x: 3, y: 3, w: 19, h: 7 }, b: { x: 10, y: 9, w: 31, h: 12 } };
    const accept = fits('2:1');
    for (let i = 0; i < 20; i++) {
      const res = generate({ grid, rules, seed: `LOCK${i}`, locks: { a: true }, current, accept });
      expect(res.pair.a).toEqual(current.a);
      expect(accept(res.pair)).toBe(true);
    }
  });

  it('мутация с фильтром: из композиции, где текст помещается, шаг тоже с текстом', () => {
    const grid = makeGrid(doc('2:1'));
    const accept = fits('2:1');
    let pair: Pair = { a: { x: 3, y: 3, w: 19, h: 7 }, b: { x: 10, y: 9, w: 31, h: 12 } };
    const rng = new Rng('MUT');
    for (let i = 0; i < 30; i++) {
      const next = mutate({ grid, rules, pair, rng, accept });
      expect(next).not.toBeNull();
      expect(accept(next!)).toBe(true);
      pair = next!;
    }
  });

  it('мутация: если шага с текстом нет, берётся любой валидный', () => {
    const grid = makeGrid(doc('2:1'));
    const pair: Pair = { a: { x: 8, y: 6, w: 34, h: 9 }, b: { x: 1, y: 4, w: 40, h: 14 } };
    const next = mutate({ grid, rules, pair, rng: new Rng('M2'), accept: () => false });
    expect(next).not.toBeNull();
    expect(validate(next!.a, next!.b, grid, rules).ok).toBe(true);
  });
});
