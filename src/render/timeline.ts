import { clonePair } from '../core/geometry';
import type { AnimSettings, Pair } from '../core/types';
import { type Tween, makeTween, sampleTween } from './tween';

/**
 * Таймлайн петли — общий для предпросмотра на холсте и экспорта видео.
 * Чистые функции: кадр в момент t полностью определяется ключами и таймингом.
 */
export type Segment =
  | { kind: 'hold'; t0: number; t1: number; pair: Pair; index: number }
  | { kind: 'move'; t0: number; t1: number; tween: Tween; index: number };

export interface Timeline {
  segments: Segment[];
  /** мс */
  duration: number;
  loop: boolean;
  keyCount: number;
  /** Фактический тайминг после подгонки под длину: переход (с задержкой B) и пауза, мс. */
  move: number;
  hold: number;
}

export interface Timing {
  anim: AnimSettings;
  holdMs: number;
}

/**
 * Подгонка под заданную длину ролика: переходы сохраняют скорость, разницу забирает пауза.
 * Если пауза ушла бы в минус, переходы равномерно ускоряются, пауза = 0.
 */
export function fitTiming(keyCount: number, anim: AnimSettings, holdMs: number, loop: boolean, targetMs?: number): Timing {
  if (!targetMs || keyCount < 2) return { anim, holdMs };
  const moves = loop ? keyCount : keyCount - 1;
  const move = anim.duration + anim.delayB;
  const hold = (targetMs - moves * move) / keyCount;
  if (hold >= 0) return { anim, holdMs: hold };
  const s = targetMs / (moves * move);
  return { anim: { ...anim, duration: anim.duration * s, delayB: anim.delayB * s }, holdMs: 0 };
}

export function timelineDuration(keyCount: number, anim: AnimSettings, holdMs: number, loop: boolean, targetMs?: number): number {
  if (keyCount < 2) return 0;
  if (targetMs) return targetMs;
  const moves = loop ? keyCount : keyCount - 1;
  return moves * (anim.duration + anim.delayB) + keyCount * holdMs;
}

/**
 * [пауза k0] → [переход k0→k1] → [пауза k1] → … → [пауза kN].
 * С петлёй в конце добавляется переход kN→k0: последний кадр перетекает в первый без шва.
 */
export function buildTimeline(keys: Pair[], anim: AnimSettings, holdMs: number, loop: boolean, targetMs?: number): Timeline {
  if (keys.length < 2) throw new Error('Нужно минимум две композиции');
  const fit = fitTiming(keys.length, anim, holdMs, loop, targetMs);
  const move = fit.anim.duration + fit.anim.delayB;
  const segments: Segment[] = [];
  let t = 0;
  const order = loop ? [...keys, keys[0]] : keys;
  for (let i = 0; i < order.length; i++) {
    const index = i % keys.length;
    if (i > 0) {
      segments.push({ kind: 'move', t0: t, t1: t + move, tween: makeTween(order[i - 1], order[i], fit.anim), index });
      t += move;
    }
    const isLast = i === order.length - 1;
    if (!(loop && isLast) && fit.holdMs > 0) {
      segments.push({ kind: 'hold', t0: t, t1: t + fit.holdMs, pair: clonePair(order[i]), index });
      t += fit.holdMs;
    }
  }
  // Защита от накопления ошибки округления: длина ровно та, что заказана.
  const duration = targetMs ?? t;
  if (segments.length) segments[segments.length - 1].t1 = duration;
  return { segments, duration, loop, keyCount: keys.length, move, hold: fit.holdMs };
}

function segmentAt(tl: Timeline, t: number): Segment {
  for (const s of tl.segments) if (t < s.t1) return s;
  return tl.segments[tl.segments.length - 1];
}

export function pairAt(tl: Timeline, t: number): Pair {
  const s = segmentAt(tl, t);
  if (s.kind === 'hold') return clonePair(s.pair);
  return t >= s.t1 ? clonePair(s.tween.to) : sampleTween(s.tween, t - s.t0);
}

/** Композиция стоит (пауза), а не едет — в паузах показывается типографика. */
export function holdAt(tl: Timeline, t: number): boolean {
  return segmentAt(tl, t).kind === 'hold';
}

/** Какая композиция сейчас «главная»: та, на которой пауза, или та, к которой идёт переход. */
export function keyIndexAt(tl: Timeline, t: number): number {
  return segmentAt(tl, t).index;
}

/** Число кадров: петля не дублирует первый кадр в конце, обычный ролик заканчивается финальным кадром. */
export function frameCount(tl: Timeline, fps: number): number {
  const n = Math.round((tl.duration / 1000) * fps);
  return tl.loop ? Math.max(1, n) : n + 1;
}
