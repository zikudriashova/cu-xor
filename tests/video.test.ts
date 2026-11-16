import { describe, expect, it } from 'vitest';
import { REFERENCE_SIGNS } from '../src/core/presets';
import type { AnimSettings, Pair } from '../src/core/types';
import { videoFrameSize } from '../src/export/video';
import { buildTimeline, fitTiming, frameCount, keyIndexAt, pairAt, timelineDuration } from '../src/render/timeline';
import { DEFAULT_DOC } from '../src/state/defaults';
import { MODULES } from '../src/core/types';
import { FORMAT_ORDER } from '../src/core/grid';

const anim: AnimSettings = { duration: 500, easing: 'linear', stepped: false, delayB: 100, sequence: 'together' };
const keys: Pair[] = REFERENCE_SIGNS.map((s) => ({ a: s.a, b: s.b }));

describe('таймлайн видео', () => {
  it('без петли: паузы на каждой композиции, переходы между ними', () => {
    const tl = buildTimeline(keys, anim, 400, false);
    expect(tl.duration).toBe(3 * 400 + 2 * 600);
    expect(tl.duration).toBe(timelineDuration(3, anim, 400, false));
    expect(pairAt(tl, 0)).toEqual(keys[0]);
    expect(pairAt(tl, 399)).toEqual(keys[0]);
    expect(pairAt(tl, 400 + 600 + 10)).toEqual(keys[1]);
    expect(pairAt(tl, tl.duration)).toEqual(keys[2]);
  });

  it('петля: последний переход возвращает к первой композиции', () => {
    const tl = buildTimeline(keys, anim, 400, true);
    expect(tl.duration).toBe(3 * 400 + 3 * 600);
    expect(tl.duration).toBe(timelineDuration(3, anim, 400, true));
    expect(pairAt(tl, tl.duration - 0.001).a.x).toBeCloseTo(keys[0].a.x, 2);
    expect(pairAt(tl, tl.duration)).toEqual(keys[0]);
  });

  it('пауза 0 — непрерывное движение', () => {
    const tl = buildTimeline(keys, anim, 0, false);
    expect(tl.segments.every((s) => s.kind === 'move')).toBe(true);
    expect(tl.duration).toBe(2 * 600);
  });

  it('посередине перехода — дробные координаты', () => {
    const tl = buildTimeline(keys, anim, 0, false);
    const p = pairAt(tl, 250);
    expect(Number.isInteger(p.a.x) && Number.isInteger(p.a.w)).toBe(false);
  });

  it('число кадров: петля без дубля первого кадра, обычный — с финальным', () => {
    const loop = buildTimeline(keys, anim, 400, true);
    const once = buildTimeline(keys, anim, 400, false);
    expect(frameCount(loop, 60)).toBe(Math.round((loop.duration / 1000) * 60));
    expect(frameCount(once, 60)).toBe(Math.round((once.duration / 1000) * 60) + 1);
  });

  it('заданная длина: пауза подстраивается, длина ровно заказанная', () => {
    const tl = buildTimeline(keys, anim, 400, true, 6000);
    expect(tl.duration).toBe(6000);
    expect(tl.move).toBe(600);
    expect(tl.hold).toBeCloseTo((6000 - 3 * 600) / 3);
    expect(tl.segments[tl.segments.length - 1].t1).toBe(6000);
    expect(pairAt(tl, 6000)).toEqual(keys[0]);
    expect(timelineDuration(3, anim, 400, true, 6000)).toBe(6000);
  });

  it('заданная длина короче переходов: переходы ускоряются, пауз нет', () => {
    const fit = fitTiming(3, anim, 400, true, 900);
    expect(fit.holdMs).toBe(0);
    expect(fit.anim.duration + fit.anim.delayB).toBeCloseTo(300);
    const tl = buildTimeline(keys, anim, 400, true, 900);
    expect(tl.duration).toBe(900);
    expect(tl.segments.every((s) => s.kind === 'move')).toBe(true);
  });

  it('индекс текущей композиции для подсветки', () => {
    const tl = buildTimeline(keys, anim, 400, true);
    expect(keyIndexAt(tl, 100)).toBe(0);
    expect(keyIndexAt(tl, 400 + 300)).toBe(1); // переход к k1
    expect(keyIndexAt(tl, tl.duration - 1)).toBe(0); // возврат к первой
  });

  it('меньше двух композиций — ошибка', () => {
    expect(() => buildTimeline([keys[0]], anim, 400, false)).toThrow();
  });
});

describe('размер кадра', () => {
  it('целая клетка и чётные стороны для всех модулей и форматов', () => {
    for (const n of MODULES)
      for (const format of FORMAT_ORDER)
        for (const size of [720, 1080, 1440]) {
          const { cell, width, height } = videoFrameSize({ ...DEFAULT_DOC, n, format }, size);
          expect(Number.isInteger(cell)).toBe(true);
          expect(width % 2).toBe(0);
          expect(height % 2).toBe(0);
          expect(Math.min(width, height)).toBeLessThanOrEqual(size);
        }
  });
});
