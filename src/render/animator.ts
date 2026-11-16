import { clonePair } from '../core/geometry';
import type { AnimSettings, Pair } from '../core/types';
import { type Tween, makeTween, sampleTween } from './tween';

interface Player {
  sample: (t: number) => Pair;
  duration: number;
  start: number;
  onStop?: () => void;
}

/**
 * Держит отображаемое (дробное) состояние. Новая команда стартует с текущего
 * промежуточного кадра — холст никогда не блокируется.
 *
 * Два режима: tween (переход к цели) и player (бесконечное проигрывание таймлайна петли).
 * Любой animateTo/jumpTo останавливает player.
 */
export class Animator {
  current: Pair;
  private tween: Tween | null = null;
  private player: Player | null = null;
  private start = 0;
  private raf = 0;

  constructor(
    initial: Pair,
    private readonly onFrame: (p: Pair) => void,
  ) {
    this.current = clonePair(initial);
  }

  get animating(): boolean {
    return this.tween !== null || this.player !== null;
  }

  get playing(): boolean {
    return this.player !== null;
  }

  /** Позиция проигрывания петли, мс (или -1). */
  get playhead(): number {
    if (!this.player) return -1;
    return (performance.now() - this.player.start) % this.player.duration;
  }

  animateTo(to: Pair, settings: AnimSettings, from: Pair = this.current): void {
    this.stopPlayer();
    if (settings.duration <= 0) {
      this.jumpTo(to);
      return;
    }
    this.tween = makeTween(from, to, settings);
    this.current = clonePair(from);
    this.start = performance.now();
    this.schedule();
  }

  jumpTo(p: Pair): void {
    this.stopPlayer();
    this.tween = null;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.current = clonePair(p);
    this.onFrame(this.current);
  }

  /** Проигрывать таймлайн по кругу, пока его не прервёт другая команда. */
  play(sample: (t: number) => Pair, duration: number, offset = 0, onStop?: () => void): void {
    this.stopPlayer();
    this.tween = null;
    this.player = { sample, duration: Math.max(1, duration), start: performance.now() - offset, onStop };
    this.schedule();
  }

  private stopPlayer(): void {
    const p = this.player;
    if (!p) return;
    this.player = null;
    p.onStop?.();
  }

  private schedule(): void {
    if (!this.raf) this.raf = requestAnimationFrame(this.tick);
  }

  private tick = (now: number): void => {
    this.raf = 0;
    const pl = this.player;
    if (pl) {
      const t = Math.max(0, now - pl.start) % pl.duration;
      this.current = pl.sample(t);
      this.onFrame(this.current);
      this.schedule();
      return;
    }
    const tw = this.tween;
    if (!tw) return;
    const elapsed = Math.max(0, now - this.start);
    if (elapsed >= tw.total) {
      this.current = clonePair(tw.to);
      this.tween = null;
    } else {
      this.current = sampleTween(tw, elapsed);
      this.schedule();
    }
    this.onFrame(this.current);
  };
}
