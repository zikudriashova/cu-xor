import { cloneDoc, pairOf, rulesOf } from './core/doc';
import { generate, mutate } from './core/generator';
import { clonePair, pairEq, rectEq, toRect } from './core/geometry';
import { feasibleMinSide, makeGrid, sameDims } from './core/grid';
import { REFERENCE_GRID, REFERENCE_SIGNS } from './core/presets';
import { repair, rescalePair, visualMapPair } from './core/rescale';
import { Rng, normalizeSeed, randomSeed } from './core/rng';
import type { AppState, Doc, Grid, GridSpec, ImageFit, Pair, Prefs, Rect, Rules, ShapeId } from './core/types';
import { type Validation, validate } from './core/validate';
import { Animator } from './render/animator';
import { History } from './state/history';
import { addImageFile } from './state/assets';
import { type Timeline, buildTimeline, pairAt } from './render/timeline';
import { fitFilter, fitKey } from './render/typeLayer';

export type ChangeKind = 'doc' | 'grid' | 'prefs' | 'selection' | 'history' | 'flash' | 'autoplay';
export type ToastKind = 'info' | 'warn' | 'error';

/** Подсветка отклонённого действия в строгом режиме. */
export interface Flash {
  id: ShapeId;
  rect: Rect;
  messages: string[];
}

const L = (id: ShapeId) => id.toUpperCase();

/** Куда кладётся картинка: форма A, форма B или пересечение. */
export type FillTarget = ShapeId | 'i';

export const formatHold = (s: number): string => (s < 1 ? `${Math.round(s * 1000)} мс` : `${s.toFixed(1)} с`);

/**
 * Контроллер приложения. Владеет документом (правда, целые клетки), настройками,
 * историей и аниматором (отображение, дробные клетки). UI только вызывает команды и слушает события.
 */
export class App {
  doc: Doc;
  prefs: Prefs;
  selected: ShapeId | null = null;
  flash: Flash | null = null;
  autoplay = false;
  readonly history = new History<Doc>(20);
  readonly animator: Animator;

  private listeners = new Set<(k: Set<ChangeKind>) => void>();
  private frameListeners = new Set<(p: Pair) => void>();
  private toastListeners = new Set<(msg: string, kind: ToastKind) => void>();
  private pending = new Set<ChangeKind>();
  private flushQueued = false;
  private autoplayTimer = 0;
  private autoplayLast = 0;
  private loopCache: { memo: string; result: { keys: Pair[]; error?: string } } | null = null;
  private flashTimer = 0;

  constructor(state: AppState) {
    this.doc = cloneDoc(state.doc);
    this.prefs = structuredClone(state.prefs);
    this.clampMinSide();
    this.animator = new Animator(pairOf(this.doc), (p) => this.frameListeners.forEach((fn) => fn(p)));
    this.history.reset(cloneDoc(this.doc), 'Старт');
  }

  // ---------- геттеры ----------

  get grid(): Grid {
    return makeGrid(this.doc);
  }
  get rules(): Rules {
    return rulesOf(this.doc);
  }
  get target(): Pair {
    return pairOf(this.doc);
  }
  get display(): Pair {
    return this.animator.current;
  }
  validation(): Validation {
    return validate(this.doc.a, this.doc.b, this.grid, this.rules);
  }
  getState(): AppState {
    return { doc: cloneDoc(this.doc), prefs: structuredClone(this.prefs) };
  }

  // ---------- события ----------

  on(fn: (k: Set<ChangeKind>) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  onFrame(fn: (p: Pair) => void): () => void {
    this.frameListeners.add(fn);
    return () => this.frameListeners.delete(fn);
  }
  onToast(fn: (msg: string, kind: ToastKind) => void): () => void {
    this.toastListeners.add(fn);
    return () => this.toastListeners.delete(fn);
  }
  toast(msg: string, kind: ToastKind = 'info'): void {
    this.toastListeners.forEach((fn) => fn(msg, kind));
  }

  /** События копятся и рассылаются одной пачкой в микрозадаче. */
  emit(...kinds: ChangeKind[]): void {
    kinds.forEach((k) => this.pending.add(k));
    if (this.flushQueued) return;
    this.flushQueued = true;
    queueMicrotask(() => {
      const ks = this.pending;
      this.pending = new Set();
      this.flushQueued = false;
      this.listeners.forEach((fn) => fn(ks));
    });
  }

  // ---------- базовые операции ----------

  private setGeometry(pair: Pair, how: 'animate' | 'jump', from?: Pair): void {
    Object.assign(this.doc.a, toRect(pair.a));
    Object.assign(this.doc.b, toRect(pair.b));
    if (how === 'animate') this.animator.animateTo(this.target, this.prefs.anim, from);
    else this.animator.jumpTo(this.target);
    this.emit('doc');
  }

  commit(label: string, key?: string): void {
    if (this.history.push(cloneDoc(this.doc), label, key)) this.emit('history');
  }

  private clampMinSide(): boolean {
    const max = feasibleMinSide(this.grid);
    if (this.doc.minSide > max) {
      this.doc.minSide = max;
      return true;
    }
    if (this.doc.minSide < 1) this.doc.minSide = 1;
    return false;
  }

  // ---------- генерация ----------

  /** Фильтр «помещается типографика» для генерации (undefined — выключен). */
  get fit(): ((pair: Pair) => boolean) | undefined {
    return fitFilter(this.doc, this.prefs.type);
  }

  /** Меняется, когда меняется то, что проходит через фильтр (для пересборки вариантов и петли). */
  fitKey(): string | null {
    return fitKey(this.doc, this.prefs.type);
  }

  /** Случайная валидная композиция; без аргумента — новый seed. */
  generate(seed?: string): boolean {
    const s = normalizeSeed(seed ?? '') || randomSeed();
    const res = generate({ grid: this.grid, rules: this.rules, seed: s, locks: this.prefs.locks, current: this.target, accept: this.fit });
    if (!res.ok) {
      this.toast(res.reason ?? 'Не удалось сгенерировать', 'warn');
      return false;
    }
    if (res.fit === false) this.toast('Не нашлось композиции, где помещается текст: уменьшите кегль или текст', 'warn');
    this.doc.seed = s;
    this.doc.edited = false;
    this.setGeometry(res.pair, 'animate');
    this.commit(`Генерация ${s}`);
    return true;
  }

  /** Превью без применения — для сетки вариантов. */
  preview(seed: string): Pair | null {
    const res = generate({ grid: this.grid, rules: this.rules, seed, locks: this.prefs.locks, current: this.target, accept: this.fit });
    return res.ok ? res.pair : null;
  }

  mutate(): boolean {
    if (this.prefs.locks.a && this.prefs.locks.b) {
      this.toast('Обе формы заблокированы', 'warn');
      return false;
    }
    const next = mutate({ grid: this.grid, rules: this.rules, pair: this.target, locks: this.prefs.locks, rng: new Rng(randomSeed()), accept: this.fit });
    if (!next) {
      this.toast('Мутация: нет допустимого шага', 'warn');
      return false;
    }
    this.doc.edited = true;
    this.setGeometry(next, 'animate');
    this.commit('Мутация');
    return true;
  }

  // ---------- сетка и правила ----------

  setGridSpec(patch: Partial<GridSpec>): void {
    const next: GridSpec = {
      n: patch.n ?? this.doc.n,
      format: patch.format ?? this.doc.format,
      margin: patch.margin ?? this.doc.margin,
    };
    if (next.n === this.doc.n && next.format === this.doc.format && next.margin === this.doc.margin) return;
    const oldGrid = this.grid;
    const newGrid = makeGrid(next);
    const oldDisplay = clonePair(this.display);
    const target = this.target;

    this.doc.n = next.n;
    this.doc.format = next.format;
    this.doc.margin = next.margin;
    if (this.clampMinSide()) this.toast(`Мин. сторона уменьшена до ${this.doc.minSide}`);

    const res = rescalePair(target, oldGrid, newGrid, this.rules, this.prefs.locks);
    let pair = res.pair;
    if (res.status === 'failed') {
      const g = generate({ grid: newGrid, rules: this.rules, seed: this.doc.seed || randomSeed(), accept: this.fit });
      pair = g.pair;
      this.toast('Не уложилось в правила — композиция перегенерирована');
    } else if (res.status === 'repaired') {
      this.toast('Формы чуть сдвинуты, чтобы соблюсти правила');
    }
    this.doc.edited = true;
    // Старт анимации — старая картинка, вписанная в новый артборд: формы не «прыгают».
    this.setGeometry(pair, 'animate', visualMapPair(oldDisplay, oldGrid, newGrid));
    this.emit('grid');
    const label =
      patch.n != null ? `Модуль ${next.n}` : patch.format != null ? `Формат ${next.format}` : `Поле ${next.margin}`;
    this.commit(label);
  }

  setRules(patch: Partial<Rules>): void {
    if (patch.minSide != null) this.doc.minSide = Math.round(patch.minSide);
    if (patch.allowNesting != null) this.doc.allowNesting = patch.allowNesting;
    this.clampMinSide();
    if (this.prefs.strict && !this.validation().ok) {
      const fixed = repair(this.target, this.grid, this.rules, this.prefs.locks);
      if (fixed) {
        this.setGeometry(fixed, 'animate');
        this.toast('Композиция подправлена под новые правила');
      } else {
        const g = generate({ grid: this.grid, rules: this.rules, seed: this.doc.seed || randomSeed(), accept: this.fit });
        if (g.ok) this.setGeometry(g.pair, 'animate');
        this.toast('Композиция перегенерирована под новые правила');
      }
      this.doc.edited = true;
    }
    this.emit('doc');
    this.commit(patch.minSide != null ? `Мин. сторона ${this.doc.minSide}` : 'Вложение');
  }

  setStrict(on: boolean): void {
    this.prefs.strict = on;
    this.emit('prefs');
  }

  // ---------- ручная правка ----------

  select(id: ShapeId | null): void {
    if (this.selected === id) return;
    this.selected = id;
    this.emit('selection');
  }

  /**
   * Единая точка ручной правки геометрии. В строгом режиме невалидное изменение
   * не применяется — форма подсвечивается.
   */
  tryEdit(id: ShapeId, rect: Rect, opts: { commit?: string; key?: string } = {}): boolean {
    const r = toRect(rect);
    if (r.w < 1 || r.h < 1) return false;
    if (rectEq(r, this.doc[id])) {
      this.clearFlash();
      return true;
    }
    const pair = this.target;
    pair[id] = r;
    const v = validate(pair.a, pair.b, this.grid, this.rules);
    if (!v.ok && this.prefs.strict) {
      this.showFlash(id, r, v);
      return false;
    }
    this.clearFlash();
    this.doc.edited = true;
    this.setGeometry(pair, 'jump');
    if (opts.commit) this.commit(opts.commit, opts.key);
    return true;
  }

  /** Стрелки: сдвиг; Shift+стрелки: размер (правый/нижний край). */
  nudge(dx: number, dy: number, resize: boolean): void {
    const id = this.selected;
    if (!id) {
      this.toast('Выберите форму: клик, Tab или 1 / 2');
      return;
    }
    const r = toRect(this.doc[id]);
    if (resize) {
      r.w += dx;
      r.h += dy;
    } else {
      r.x += dx;
      r.y += dy;
    }
    this.tryEdit(id, r, { commit: `${resize ? 'Размер' : 'Сдвиг'} ${L(id)}`, key: `${resize ? 'size' : 'move'}-${id}` });
  }

  private showFlash(id: ShapeId, rect: Rect, v: Validation): void {
    this.flash = { id, rect, messages: v.violations.map((x) => x.message) };
    clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(() => this.clearFlash(), 1100);
    this.emit('flash');
  }

  clearFlash(): void {
    if (!this.flash) return;
    clearTimeout(this.flashTimer);
    this.flash = null;
    this.emit('flash');
  }

  // ---------- стиль ----------

  /** Изменение документа без геометрии. Без label — «живое» (без шага истории). */
  setDoc(mut: (d: Doc) => void, label?: string): void {
    mut(this.doc);
    this.emit('doc');
    if (label) this.commit(label);
  }

  setPrefs(mut: (p: Prefs) => void): void {
    const prevCycle = this.autoplayCycle;
    const loopSig = () => JSON.stringify([this.prefs.video, this.prefs.anim, this.prefs.autoplayHold]);
    const prevLoop = this.playing ? loopSig() : '';
    mut(this.prefs);
    // Новая скорость автоплея действует сразу, без ожидания старого таймера.
    if (this.autoplay && prevCycle !== this.autoplayCycle) this.scheduleAutoplay();
    // Петля в предпросмотре подхватывает новые настройки на лету.
    if (this.playing && prevLoop !== loopSig()) this.playLoop(true);
    this.emit('prefs');
  }

  swapColors(): void {
    this.setDoc((d) => {
      [d.a.color, d.b.color] = [d.b.color, d.a.color];
    }, 'Цвета A↔B');
  }

  // ---------- заливка картинкой (A, B, I) ----------

  imageOf(t: FillTarget): string {
    return t === 'i' ? this.doc.icImage : this.doc[t].image;
  }

  fitOf(t: FillTarget): ImageFit {
    return t === 'i' ? this.doc.icFit : this.doc[t].fit;
  }

  /** Картинка в заливку формы или пересечения. Для I режим переключается на Intersect — только там I видно. */
  async loadImage(t: FillTarget, file: File): Promise<boolean> {
    try {
      const asset = await addImageFile(file);
      const switched = t === 'i' && this.doc.mode !== 'intersect';
      this.setDoc((d) => {
        if (t === 'i') {
          d.icImage = asset.id;
          d.mode = 'intersect';
        } else d[t].image = asset.id;
      }, `Картинка ${t.toUpperCase()}`);
      if (switched) this.toast('Включён режим Intersect — картинка показывается в пересечении');
      return true;
    } catch (err) {
      this.toast((err as Error).message, 'error');
      return false;
    }
  }

  clearImage(t: FillTarget): void {
    this.setDoc((d) => {
      if (t === 'i') d.icImage = '';
      else d[t].image = '';
    }, `Без картинки ${t.toUpperCase()}`);
  }

  setImageFit(t: FillTarget, fit: ImageFit): void {
    this.setDoc((d) => {
      if (t === 'i') d.icFit = fit;
      else d[t].fit = fit;
    }, `Картинка ${t.toUpperCase()}: ${fit === 'window' ? 'окно' : 'заполнить'}`);
  }

  /** Все картинки документа — для JSON-пресета и восстановления после перезагрузки. */
  imageIds(): string[] {
    return [...new Set([this.doc.a.image, this.doc.b.image, this.doc.icImage].filter(Boolean))];
  }

  swapLayers(): void {
    this.setDoc((d) => {
      d.top = d.top === 'a' ? 'b' : 'a';
    }, 'Порядок слоёв');
  }

  toggleLock(id: ShapeId): void {
    this.setPrefs((p) => {
      p.locks[id] = !p.locks[id];
    });
    this.toast(`${L(id)}: ${this.prefs.locks[id] ? 'заблокирована' : 'разблокирована'}`);
  }

  // ---------- история ----------

  undo(): void {
    const s = this.history.undo();
    if (s) this.restore(s);
  }
  redo(): void {
    const s = this.history.redo();
    if (s) this.restore(s);
  }
  gotoHistory(i: number): void {
    const s = this.history.goto(i);
    if (s) this.restore(s);
  }

  private restore(doc: Doc): void {
    const oldGrid = this.grid;
    const display = clonePair(this.display);
    this.doc = cloneDoc(doc);
    const newGrid = this.grid;
    const from = sameDims(oldGrid, newGrid) ? display : visualMapPair(display, oldGrid, newGrid);
    this.clearFlash();
    this.animator.animateTo(this.target, this.prefs.anim, from);
    this.emit('doc', 'grid', 'history');
  }

  // ---------- пресеты и загрузка ----------

  applyReference(i: number): void {
    const ref = REFERENCE_SIGNS[i];
    if (!ref) return;
    const from = makeGrid(REFERENCE_GRID);
    const res = rescalePair({ a: ref.a, b: ref.b }, from, this.grid, this.rules);
    if (res.status === 'failed') {
      this.toast('Референс не помещается в текущую сетку', 'warn');
      return;
    }
    this.doc.edited = true;
    this.setGeometry(res.pair, 'animate');
    this.commit(ref.name);
  }

  loadState(state: AppState, label = 'Загрузка'): void {
    this.prefs = structuredClone(state.prefs);
    this.restore(state.doc);
    this.clampMinSide();
    this.commit(label);
    this.emit('prefs');
  }

  // ---------- автоплей ----------

  /** Полный цикл автоплея, с: анимация (с задержкой B) + пауза. */
  get autoplayCycle(): number {
    const { duration, delayB } = this.prefs.anim;
    return (duration + delayB) / 1000 + this.prefs.autoplayHold;
  }

  setAutoplay(on: boolean): void {
    this.autoplay = on;
    clearTimeout(this.autoplayTimer);
    if (on) {
      this.stopLoop();
      if (!this.autoplayStep()) return;
    }
    this.emit('autoplay');
  }

  private autoplayStep(): boolean {
    if (!this.generate()) {
      this.autoplay = false;
      clearTimeout(this.autoplayTimer);
      this.emit('autoplay');
      return false;
    }
    this.autoplayLast = performance.now();
    this.scheduleAutoplay();
    return true;
  }

  /** Следующая смена — когда закончатся анимация и пауза, отсчёт от прошлой смены. */
  private scheduleAutoplay(): void {
    clearTimeout(this.autoplayTimer);
    if (!this.autoplay) return;
    const wait = this.autoplayLast + this.autoplayCycle * 1000 - performance.now();
    this.autoplayTimer = window.setTimeout(() => {
      if (this.autoplay) this.autoplayStep();
    }, Math.max(16, wait));
  }

  /** «[» / «]»: пауза автоплея ±0.1 с. */
  nudgeAutoplayHold(delta: number): void {
    this.setPrefs((p) => {
      p.autoplayHold = Math.min(10, Math.max(0, Math.round((p.autoplayHold + delta) * 100) / 100));
    });
    this.toast(`Пауза ${formatHold(this.prefs.autoplayHold)} · смена каждые ${this.autoplayCycle.toFixed(2)} с`);
  }

  // ---------- петля (предпросмотр и видео) ----------

  /**
   * Композиции петли. «Генерации»: текущая композиция + count−1 генераций из seed набора —
   * набор стабилен, пока не поменяются композиция на холсте, сетка, правила, замки или seed.
   * «История»: лента истории до текущего шага (только на текущей сетке).
   */
  loopKeys(): { keys: Pair[]; error?: string } {
    const v = this.prefs.video;
    const grid = this.grid;
    if (v.source === 'history') {
      const keys: Pair[] = [];
      for (const e of this.history.entries.slice(0, this.history.index + 1)) {
        if (!sameDims(makeGrid(e.state), grid)) continue;
        const p = pairOf(e.state);
        if (!keys.length || !pairEq(keys[keys.length - 1], p)) keys.push(p);
      }
      return keys.length < 2 ? { keys, error: 'В истории меньше двух разных композиций на этой сетке' } : { keys };
    }
    const memo = JSON.stringify([this.target, grid.cols, grid.rows, grid.margin, this.rules, this.prefs.locks, v.count, v.seed, this.fitKey()]);
    const accept = this.fit;
    if (this.loopCache?.memo === memo) return this.loopCache.result;
    const keys: Pair[] = [this.target];
    let error: string | undefined;
    for (let i = 1; i < v.count; i++) {
      const res = generate({ grid, rules: this.rules, seed: `${v.seed}-${i}`, locks: this.prefs.locks, current: keys[i - 1], accept });
      if (!res.ok) {
        error = res.reason ?? 'Не удалось сгенерировать';
        break;
      }
      keys.push(res.pair);
    }
    const result = error ? { keys, error } : { keys };
    this.loopCache = { memo, result };
    return result;
  }

  /** Таймлайн петли с учётом заданной длины. */
  loopTimeline(): { keys: Pair[]; tl?: Timeline; error?: string } {
    const { keys, error } = this.loopKeys();
    if (error || keys.length < 2) return { keys, error: error ?? 'Нужно минимум две композиции' };
    const v = this.prefs.video;
    const target = v.lengthMode === 'fixed' ? v.length * 1000 : undefined;
    return { keys, tl: buildTimeline(keys, this.prefs.anim, this.prefs.autoplayHold * 1000, v.loop, target) };
  }

  newLoopSet(): void {
    this.setPrefs((p) => (p.video.seed = randomSeed()));
  }

  get playing(): boolean {
    return this.animator.playing;
  }

  /**
   * Предпросмотр петли на холсте: играет по кругу, документ не меняется.
   * keepPhase — при смене настроек на лету продолжить с той же доли петли, а не с начала.
   */
  playLoop(keepPhase = false): boolean {
    const { tl, error } = this.loopTimeline();
    if (!tl) {
      this.stopLoop();
      this.toast(error ?? 'Нет петли', 'warn');
      return false;
    }
    const phase = keepPhase && this.playing && this.loopPlaying ? this.animator.playhead / this.loopPlaying.duration : 0;
    if (this.autoplay) this.setAutoplay(false);
    this.select(null);
    this.animator.play(
      (t) => pairAt(tl, t),
      tl.duration,
      phase * tl.duration,
      () => {
        this.loopPlaying = null;
        this.emit('autoplay');
      },
    );
    this.loopPlaying = tl;
    this.emit('autoplay');
    return true;
  }

  /** Остановить предпросмотр и плавно вернуться к композиции документа. */
  stopLoop(): void {
    if (!this.playing) return;
    this.animator.animateTo(this.target, this.prefs.anim);
  }

  toggleLoop(): void {
    if (this.playing) this.stopLoop();
    else this.playLoop();
  }

  /** Таймлайн, который сейчас играет (для индикатора в панели). */
  loopPlaying: Timeline | null = null;

  toggleAutoplay(): void {
    this.setAutoplay(!this.autoplay);
  }

  pauseAutoplay(): void {
    if (!this.autoplay) return;
    this.setAutoplay(false);
    this.toast('Автоплей на паузе');
  }
}
