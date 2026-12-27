import type { App } from '../app';
import { withPair } from '../core/doc';
import { makeGrid } from '../core/grid';
import { randomSeed } from '../core/rng';
import type { Pair } from '../core/types';
import { ICONS, h, kbd } from './dom';
import { segmented } from './controls';
import { thumbSVG } from './thumb';

interface Variant {
  seed: string;
  pair: Pair;
}

/** Сетка 3×3 / 4×4 вариантов с текущими настройками. Клик переносит вариант на холст. */
export class VariantsOverlay {
  readonly el: HTMLDivElement;
  open = false;
  private gridEl: HTMLDivElement;
  private items: Variant[] = [];
  private fitKey: string | null = null;
  private countCtl;

  constructor(private readonly app: App) {
    this.countCtl = segmented<3 | 4>(
      [
        { value: 3, label: '3×3' },
        { value: 4, label: '4×4' },
      ],
      () => app.prefs.variants,
      (v) => {
        app.setPrefs((p) => (p.variants = v));
        this.refresh();
      },
      'seg-sm',
    );
    this.gridEl = h('div', { class: 'variants-grid' });
    this.el = h(
      'div',
      { class: 'variants', hidden: true },
      h(
        'div',
        { class: 'variants-head' },
        h('span', { class: 'variants-title' }, 'Варианты'),
        this.countCtl.el,
        h('div', { class: 'spacer' }),
        h('button', { class: 'btn btn-ghost', type: 'button', onClick: () => this.refresh() }, h('span', { class: 'btn-icon', html: ICONS.dice }), 'Ещё', kbd('Space')),
        h('button', { class: 'btn btn-ghost', type: 'button', onClick: () => this.hide() }, h('span', { class: 'btn-icon', html: ICONS.close }), 'Закрыть', kbd('G')),
      ),
      this.gridEl,
    );
    app.on((k) => {
      if (!this.open) return;
      // Фильтр «помещается текст» поменялся (текст, кегль, режим, шрифт) — варианты уже не те.
      const fit = app.fitKey();
      const fitChanged = fit !== this.fitKey;
      if (k.has('grid') || ((k.has('prefs') || k.has('doc')) && fitChanged)) this.refresh();
      else if (k.has('doc')) this.render(); // цвета/режим — те же варианты, новый стиль
    });
    new ResizeObserver(() => this.open && this.render()).observe(this.el);
  }

  toggle(): void {
    if (this.open) this.hide();
    else this.show();
  }

  show(): void {
    this.open = true;
    this.el.hidden = false;
    this.refresh();
  }

  hide(): void {
    this.open = false;
    this.el.hidden = true;
  }

  refresh(): void {
    const n = this.app.prefs.variants * this.app.prefs.variants;
    this.fitKey = this.app.fitKey();
    this.items = [];
    for (let i = 0; i < n * 3 && this.items.length < n; i++) {
      const seed = randomSeed();
      const pair = this.app.preview(seed);
      if (pair) this.items.push({ seed, pair });
    }
    if (!this.items.length) this.app.toast('Нет вариантов: проверьте замки и правила', 'warn');
    this.countCtl.update();
    this.render();
  }

  private render(): void {
    const k = this.app.prefs.variants;
    const g = makeGrid(this.app.doc);
    const box = this.gridEl.getBoundingClientRect();
    const gap = 12;
    const cap = 18;
    const tileW = Math.max(40, (box.width - gap * (k - 1)) / k);
    const tileH = Math.max(40, (box.height - gap * (k - 1)) / k - cap);
    const scale = Math.min(tileW / g.cols, tileH / g.rows);
    const w = Math.floor(g.cols * scale);
    const hgt = Math.floor(g.rows * scale);
    this.gridEl.style.gridTemplateColumns = `repeat(${k}, ${w}px)`;
    this.gridEl.replaceChildren(
      ...this.items.map((v) =>
        h(
          'button',
          {
            class: 'variant',
            type: 'button',
            title: `Применить ${v.seed}`,
            onClick: () => {
              this.app.generate(v.seed);
              this.hide();
            },
          },
          h('div', { class: 'variant-art', html: thumbSVG(withPair(this.app.doc, v.pair), w, hgt, { grid: this.app.doc.grid.show, gridOpacity: 0.6 }) }),
          h('span', { class: 'variant-seed' }, v.seed),
        ),
      ),
    );
  }
}
