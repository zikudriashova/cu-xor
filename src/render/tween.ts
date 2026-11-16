import { clamp, clonePair, lerp } from '../core/geometry';
import type { AnimSettings, Pair, Rect } from '../core/types';
import { EASINGS } from './easing';

export interface Tween {
  from: Pair;
  to: Pair;
  settings: AnimSettings;
  /** Полная длительность с учётом задержки B, мс. */
  total: number;
}

export function makeTween(from: Pair, to: Pair, settings: AnimSettings): Tween {
  return { from: clonePair(from), to: clonePair(to), settings: { ...settings }, total: settings.duration + settings.delayB };
}

/** Прогресс t ∈ [0..1] одной формы → прямоугольник (дробный или по клеткам). */
export function sampleRect(from: Rect, to: Rect, t: number, s: AnimSettings): Rect {
  const ease = EASINGS[s.easing];
  let x: number, y: number, w: number, h: number;
  if (s.sequence === 'together') {
    const k = ease(t);
    x = lerp(from.x, to.x, k);
    y = lerp(from.y, to.y, k);
    w = lerp(from.w, to.w, k);
    h = lerp(from.h, to.h, k);
  } else {
    // Сначала сдвиг (первая половина), потом ресайз (вторая).
    const k1 = ease(clamp(t * 2, 0, 1));
    const k2 = ease(clamp(t * 2 - 1, 0, 1));
    x = lerp(from.x, to.x, k1);
    y = lerp(from.y, to.y, k1);
    w = lerp(from.w, to.w, k2);
    h = lerp(from.h, to.h, k2);
  }
  w = Math.max(0, w);
  h = Math.max(0, h);
  if (s.stepped && t < 1) {
    // Дискретные шаги по сетке: рёбра прилипают к линиям.
    const l = Math.round(x);
    const r = Math.max(l + 1, Math.round(x + w));
    const tp = Math.round(y);
    const b = Math.max(tp + 1, Math.round(y + h));
    return { x: l, y: tp, w: r - l, h: b - tp };
  }
  return { x, y, w, h };
}

/** Чистая функция времени: кадр полностью определяется elapsed (мс). Её же использует экспорт видео. */
export function sampleTween(tw: Tween, elapsed: number): Pair {
  const d = Math.max(1, tw.settings.duration);
  const ta = clamp(elapsed / d, 0, 1);
  const tb = clamp((elapsed - tw.settings.delayB) / d, 0, 1);
  return {
    a: ta >= 1 ? { ...tw.to.a } : sampleRect(tw.from.a, tw.to.a, ta, tw.settings),
    b: tb >= 1 ? { ...tw.to.b } : sampleRect(tw.from.b, tw.to.b, tb, tw.settings),
  };
}
