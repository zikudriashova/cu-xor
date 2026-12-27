import { type App, type FillTarget, formatHold } from '../app';
import { FORMATS, FORMAT_ORDER, feasibleMinSide } from '../core/grid';
import { REFERENCE_GRID, REFERENCE_SIGNS } from '../core/presets';
import { normalizeSeed } from '../core/rng';
import type { EasingId, ImageFit, LogoCorner, Mode, Module, ShapeId, VideoFormat } from '../core/types';
import { pairOf } from '../core/doc';
import { typeStatus } from '../render/typeLayer';
import { clearFontFile, clearLogo, fontState, getLogo, setFontFile, setLogoFile } from '../state/typeAssets';
import { MODULES } from '../core/types';
import { modeUsesOpacity } from '../render/scene';
import { EASING_LABELS } from '../render/easing';
import { DEFAULT_DOC } from '../state/defaults';
import { getAsset } from '../state/assets';
import { pickFile } from '../export/download';
import { NO_VIDEO_HINT, videoFrameSize, videoSupport } from '../export/video';
import { keyIndexAt } from '../render/timeline';
import { withPair } from '../core/doc';
import {
  type Control,
  button,
  colorField,
  ctl,
  group,
  numberField,
  row,
  section,
  segmented,
  slider,
  stepper,
  toggle,
  visibleIf,
} from './controls';
import { ICONS, h, kbd } from './dom';
import { hotkeyList } from './help';
import { thumbSVG } from './thumb';

export interface PanelActions {
  toggleVariants: () => void;
  showHelp: () => void;
  exportSVG: () => void;
  copySVG: () => void;
  exportPNG: () => void;
  saveJSON: () => void;
  loadJSON: () => void;
  copyLink: () => void;
  exportVideo: (onProgress: (p: number) => void, signal: AbortSignal) => Promise<void>;
}

const MODE_OPTS: { value: Mode; label: string; title: string }[] = [
  { value: 'exclude', label: 'Exclude', title: 'Пересечение вырезано (E)' },
  { value: 'overlay', label: 'Overlay', title: 'Наслоение (O)' },
  { value: 'intersect', label: 'Intersect', title: 'Пересечение третьим цветом (I)' },
];

export class Panel {
  readonly el: HTMLElement;
  private controls: Control[] = [];

  constructor(
    private readonly app: App,
    private readonly actions: PanelActions,
  ) {
    const sections = [
      this.generationSection(),
      this.gridSection(),
      this.modeSection(),
      this.shapesSection(),
      this.typeSection(),
      this.gridStyleSection(),
      this.animSection(),
      this.referencesSection(),
      this.exportSection(),
      this.loopSection(),
      this.videoSection(),
      this.keysSection(),
    ];
    this.controls = sections;
    this.el = h(
      'aside',
      { class: 'panel' },
      h(
        'header',
        { class: 'panel-head' },
        h('div', { class: 'brand' }, h('span', { class: 'brand-mark', html: BRAND_MARK }), 'ЦУ Graphics'),
        h('button', { class: 'icon-btn help-btn', type: 'button', title: 'Горячие клавиши (?)', onClick: actions.showHelp }, '?'),
      ),
      h('div', { class: 'panel-scroll' }, ...sections.map((s) => s.el)),
    );
    app.on(() => this.update());
    this.update();
  }

  update(): void {
    this.controls.forEach((c) => c.update());
  }

  // ---------- Генерация ----------

  private generationSection(): Control {
    const app = this.app;
    const gen = button({ label: 'Сгенерировать', key: 'Space', cls: 'btn-primary btn-block', onClick: () => app.generate() });
    const mut = button({ label: 'Мутация', key: 'M', onClick: () => app.mutate() });
    const vars = button({ label: 'Варианты', key: 'G', onClick: this.actions.toggleVariants });

    const seedInput = h('input', { type: 'text', class: 'seed-input', placeholder: '—', spellcheck: false, autocomplete: 'off', maxLength: 16 });
    const applySeed = () => {
      const s = normalizeSeed(seedInput.value);
      if (s && (s !== app.doc.seed || app.doc.edited)) app.generate(s);
      seedInput.value = app.doc.seed;
    };
    seedInput.addEventListener('change', applySeed);
    seedInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') seedInput.blur();
      if (e.key === 'Escape') {
        seedInput.value = app.doc.seed;
        seedInput.blur();
      }
    });
    const seedTag = h('span', { class: 'tag', title: 'Композиция изменена после генерации' }, 'изменено');
    const seedCtl = ctl(h('div', { class: 'seed' }, seedInput, seedTag), () => {
      if (document.activeElement !== seedInput) seedInput.value = app.doc.seed;
      seedTag.hidden = !(app.doc.edited && app.doc.seed);
    });

    const playBtn = h('button', { class: 'icon-btn', type: 'button', title: 'Автоплей (P)', onClick: () => app.toggleAutoplay() });
    const playCtl = ctl(playBtn, () => {
      playBtn.innerHTML = app.autoplay ? ICONS.pause : ICONS.play;
      playBtn.classList.toggle('on', app.autoplay);
    });
    const cycleNote = h('div', { class: 'note' });
    const fitNote = h('div', { class: 'note' });

    return section(
      'Генерация',
      [
        ctl(gen),
        ctl(h('div', { class: 'btn-row' }, mut, vars)),
        row('Seed', seedCtl),
        row('Автоплей', playCtl, this.holdSlider()),
        ctl(cycleNote, () => {
          const a = app.prefs.anim;
          cycleNote.replaceChildren(
            `Смена каждые ${app.autoplayCycle.toFixed(2)} с: анимация ${a.duration + a.delayB} мс + пауза. Быстрее / медленнее — `,
            kbd('['),
            ' ',
            kbd(']'),
          );
        }),
        row(
          'Варианты',
          segmented<3 | 4>(
            [
              { value: 3, label: '3×3' },
              { value: 4, label: '4×4' },
            ],
            () => app.prefs.variants,
            (v) => app.setPrefs((p) => (p.variants = v)),
          ),
        ),
        visibleIf(
          row(
            'Под текст',
            toggle(
              () => app.prefs.type.fit,
              (v) => app.setPrefs((p) => (p.type.fit = v)),
              'Генерировать только композиции, где помещаются заголовок, подпись и лого',
            ),
          ),
          () => app.prefs.type.show,
        ),
        visibleIf(
          ctl(fitNote, () => {
            const f = fontState().state;
            fitNote.classList.toggle('warn', f === 'none');
            fitNote.textContent =
              f === 'none'
                ? 'Фильтр не работает без шрифта: загрузите его в разделе «Типографика».'
                : 'Генерация, варианты, петля и мутация берут только композиции, где помещается типографика.';
          }),
          () => app.prefs.type.show && app.prefs.type.fit,
        ),
      ],
      { id: 'gen' },
    );
  }

  /** Пауза после анимации: 0–5 с. Один и тот же параметр для автоплея и видео. */
  private holdSlider(): Control {
    const app = this.app;
    return slider({
      min: 0,
      max: 5,
      step: 0.05,
      get: () => app.prefs.autoplayHold,
      set: (v) => app.setPrefs((p) => (p.autoplayHold = Math.round(v * 100) / 100)),
      format: formatHold,
    });
  }

  // ---------- Сетка ----------

  private gridSection(): Control {
    const app = this.app;
    return section(
      'Сетка',
      [
        row(
          'Модуль',
          segmented<Module>(
            MODULES.map((n) => ({ value: n, label: String(n), title: `${n} клеток по короткой стороне` })),
            () => app.doc.n,
            (n) => app.setGridSpec({ n }),
          ),
        ),
        stackedRow(
          'Формат',
          segmented(
            FORMAT_ORDER.map((f) => ({ value: f, label: FORMATS[f].label, title: FORMATS[f].title })),
            () => app.doc.format,
            (format) => app.setGridSpec({ format }),
          ),
        ),
        row(
          'Поле',
          segmented<0 | 1 | 2>(
            [0, 1, 2].map((m) => ({ value: m as 0 | 1 | 2, label: String(m), title: `${m} кл. по периметру` })),
            () => app.doc.margin,
            (margin) => app.setGridSpec({ margin }),
          ),
        ),
        row(
          'Мин. сторона',
          stepper({
            get: () => app.doc.minSide,
            set: (v) => app.setRules({ minSide: v }),
            min: () => 1,
            max: () => feasibleMinSide(app.grid),
            suffix: ' кл.',
          }),
        ),
        row('Показ. поле', toggle(() => app.prefs.showMargin, (v) => app.setPrefs((p) => (p.showMargin = v)), 'Подсветка поля на холсте (не экспортируется)')),
        row('Вложение', toggle(() => app.doc.allowNesting, (v) => app.setRules({ allowNesting: v }), 'Разрешить полное вложение формы в форму')),
        row('Строгий режим', toggle(() => app.prefs.strict, (v) => app.setStrict(v), 'Невалидные правки не применяются')),
        this.sizeNote(),
      ],
      { id: 'grid' },
    );
  }

  private sizeNote(): Control {
    const el = h('div', { class: 'note' });
    return ctl(el, () => {
      const g = this.app.grid;
      el.textContent = `${g.cols} × ${g.rows} клеток · рабочая область ${g.cols - 2 * g.margin} × ${g.rows - 2 * g.margin}`;
    });
  }

  // ---------- Режим ----------

  private modeSection(): Control {
    const app = this.app;
    const layerBtn = button({ label: '', icon: ICONS.layers, onClick: () => app.swapLayers(), key: 'R', cls: 'btn-sm' });
    const layerCtl = ctl(layerBtn, () => {
      layerBtn.querySelector('.btn-label')!.textContent = `${app.doc.top.toUpperCase()} сверху`;
    });
    return section(
      'Пересечение',
      [
        this.modeSeg(),
        visibleIf(row('Слои', layerCtl), () => app.doc.mode === 'overlay'),
        visibleIf(
          row('Цвет I', colorField(() => app.doc.ic, (v, fin) => app.setDoc((d) => (d.ic = v), fin ? 'Цвет пересечения' : undefined))),
          () => app.doc.mode === 'intersect',
        ),
        visibleIf(row('Картинка I', this.imageField('i')), () => app.doc.mode === 'intersect'),
        visibleIf(row('Вписать', this.fitControl('i')), () => app.doc.mode === 'intersect' && !!app.doc.icImage),
      ],
      { id: 'mode' },
    );
  }

  /** Загрузка / замена / удаление картинки для A, B или I. Цвет остаётся подложкой. */
  private imageField(t: FillTarget): Control {
    const app = this.app;
    const pick = async () => {
      const file = await pickFile('image/png,image/jpeg,image/webp,image/gif,image/svg+xml');
      if (file) await app.loadImage(t, file);
    };
    const thumb = h('button', { class: 'img-thumb', type: 'button', title: 'Заменить картинку', onClick: pick });
    const info = h('span', { class: 'img-info' });
    const upload = button({ label: 'Загрузить…', cls: 'btn-sm', onClick: pick });
    const remove = h('button', { class: 'icon-btn', type: 'button', title: 'Убрать картинку (останется цвет)', html: ICONS.close, onClick: () => app.clearImage(t) });
    return ctl(h('div', { class: 'img-field' }, thumb, info, upload, remove), () => {
      const id = app.imageOf(t);
      const a = getAsset(id);
      thumb.hidden = !a;
      upload.hidden = !!a;
      remove.hidden = !id;
      info.classList.toggle('warn', !!id && !a);
      if (a) {
        thumb.style.backgroundImage = `url("${a.url}")`;
        info.textContent = `${a.width} × ${a.height}`;
        info.title = a.name;
      } else {
        info.textContent = id ? 'нет на этом устройстве' : '';
        info.title = id ? 'Картинка была в другом браузере или пресете — загрузите её заново' : '';
      }
    });
  }

  private fitControl(t: FillTarget): Control {
    const app = this.app;
    const what = t === 'i' ? 'пересечение' : `форму ${t.toUpperCase()}`;
    return segmented<ImageFit>(
      [
        { value: 'cover', label: 'Заполнить', title: `Картинка заполняет ${what} и масштабируется вместе с ней` },
        { value: 'window', label: 'Окно', title: `Картинка закреплена за артбордом, ${what} — окно в неё` },
      ],
      () => app.fitOf(t),
      (f) => app.setImageFit(t, f),
    );
  }

  private modeSeg(): Control {
    const app = this.app;
    const seg = segmented(MODE_OPTS, () => app.doc.mode, (m) => app.setDoc((d) => (d.mode = m), `Режим ${m}`), 'seg-wide');
    return group(h('div', { class: 'stack' }, seg.el), [seg]);
  }

  // ---------- Типографика ----------

  private typeSection(): Control {
    const app = this.app;
    const t = () => app.prefs.type;
    const set = (mut: (p: typeof app.prefs.type) => void) => app.setPrefs((p) => mut(p.type));

    const status = h('div', { class: 'note type-status' });
    const statusCtl = ctl(status, () => {
      const s = typeStatus(app.doc, pairOf(app.doc), t());
      status.classList.toggle('warn', s.state === 'fail' || s.state === 'nofont');
      status.classList.toggle('ok', s.state === 'ok');
      if (s.state === 'off') status.textContent = 'Выключено';
      else if (s.state === 'loading') status.textContent = 'Ищу шрифт…';
      else if (s.state === 'nofont') status.textContent = 'Шрифт CU Serif Condensed не найден в системе — загрузите файл шрифта ниже.';
      else if (s.state === 'fail') status.textContent = `${s.reason}. Типографика и лого скрыты.`;
      else {
        const where = s.result.texts.map((x) => `${x.role === 'title' ? 'заголовок' : 'подпись'} — в ${x.shape.toUpperCase()}`).join(', ');
        const logo = s.result.logo ? `, лого — ${CORNER_NAME[s.result.logo.corner]}` : '';
        status.textContent = `Помещается: ${where || 'текста нет'}${logo}. На время движения скрывается.`;
      }
    });

    const title = textArea(() => t().title, (v) => set((p) => (p.title = v)), 2);
    const info = textArea(() => t().info, (v) => set((p) => (p.info = v)), 2);

    const sizeNote = h('span', { class: 'note' });
    const size = numberField({ get: () => t().sizes[app.doc.format], set: (v) => set((p) => (p.sizes[app.doc.format] = v)), min: 8, max: 1000 });
    const sizeCtl = ctl(h('div', { class: 'type-size' }, size.el, sizeNote), () => {
      size.update();
      const s = t().sizes[app.doc.format];
      sizeNote.textContent = `формат ${app.doc.format} · подпись ${Math.round(s * t().infoRatio * 10) / 10}`;
    });

    const pad = numberField({ label: 'обычн.', get: () => t().pad, set: (v) => set((p) => (p.pad = v)), min: 0, max: 400 });
    const minPad = numberField({ label: 'мин.', get: () => t().minPad, set: (v) => set((p) => (p.minPad = v)), min: 0, max: 400 });

    // Шрифт: системный или загруженный файл. В репозиторий и ссылку не попадает.
    const fontInfo = h('span', { class: 'img-info' });
    const fontUpload = button({
      label: 'Файл…',
      cls: 'btn-sm',
      title: 'Загрузить файл шрифта (OTF, TTF, WOFF) — он останется только в этом браузере',
      onClick: async () => {
        const file = await pickFile('.otf,.ttf,.woff,.woff2');
        if (!file) return;
        try {
          await setFontFile(file);
          app.toast(`Шрифт ${file.name} загружен`);
        } catch (err) {
          app.toast((err as Error).message, 'error');
        }
      },
    });
    const fontReset = h('button', { class: 'icon-btn', type: 'button', title: 'Убрать загруженный файл (вернуться к системному шрифту)', html: ICONS.close, onClick: () => void clearFontFile() });
    const fontCtl = ctl(h('div', { class: 'img-field' }, fontInfo, fontUpload, fontReset), () => {
      const f = fontState();
      fontReset.hidden = f.state !== 'file';
      fontInfo.classList.toggle('warn', f.state === 'none');
      fontInfo.textContent = f.state === 'file' ? f.name : f.state === 'local' ? 'в системе' : f.state === 'none' ? 'не найден' : '…';
      fontInfo.title = f.state === 'local' ? 'CU Serif Condensed установлен в системе' : fontInfo.textContent;
    });

    // Лого: SVG, вставляется в экспорт векторами.
    const logoThumb = h('span', { class: 'img-thumb logo-thumb' });
    const logoInfo = h('span', { class: 'img-info' });
    const logoUpload = button({
      label: 'SVG…',
      cls: 'btn-sm',
      title: 'Загрузить лого в SVG (экспорт из Figma) — останется только в этом браузере',
      onClick: async () => {
        const file = await pickFile('image/svg+xml,.svg');
        if (!file) return;
        try {
          await setLogoFile(file);
          set((p) => (p.logo = true));
          app.toast(`Лого ${file.name} загружено`);
        } catch (err) {
          app.toast((err as Error).message, 'error');
        }
      },
    });
    const logoRemove = h('button', { class: 'icon-btn', type: 'button', title: 'Убрать лого', html: ICONS.close, onClick: () => void clearLogo() });
    const logoToggle = toggle(() => t().logo, (v) => set((p) => (p.logo = v)), 'Показывать лого');
    const logoCtl = ctl(h('div', { class: 'img-field' }, logoToggle.el, logoThumb, logoInfo, logoUpload, logoRemove), () => {
      logoToggle.update();
      const l = getLogo();
      logoThumb.hidden = !l;
      logoRemove.hidden = !l;
      logoInfo.hidden = !!l;
      if (l) {
        logoThumb.style.backgroundImage = `url("${l.url}")`;
        logoThumb.title = l.name;
      }
      logoInfo.textContent = 'не загружено';
    });
    const corner = segmented<LogoCorner>(
      [
        { value: 'auto', label: 'Авто', title: 'Первый свободный угол: ↗ ↖ ↘ ↙' },
        { value: 'tl', label: '↖', title: 'Левый верхний' },
        { value: 'tr', label: '↗', title: 'Правый верхний' },
        { value: 'bl', label: '↙', title: 'Левый нижний' },
        { value: 'br', label: '↘', title: 'Правый нижний' },
      ],
      () => t().corner,
      (v) => set((p) => (p.corner = v)),
    );

    const on = () => t().show;
    return section(
      'Типографика',
      [
        row('Показывать', toggle(on, (v) => set((p) => (p.show = v)), 'Типографика и лого поверх форм')),
        statusCtl,
        visibleIf(stackedRow('Заголовок', title), on),
        visibleIf(stackedRow('Подпись', info), on),
        visibleIf(row('Кегль', sizeCtl), on),
        visibleIf(row('Цвет', colorField(() => t().color, (v) => set((p) => (p.color = v)))), on),
        visibleIf(row('Отступ', group(h('div', { class: 'geom geom-2' }, pad.el, minPad.el), [pad, minPad])), on),
        visibleIf(row('Шрифт', fontCtl), on),
        visibleIf(row('Лого', logoCtl), on),
        visibleIf(stackedRow('Угол лого', corner), () => on() && t().logo && !!getLogo()),
        visibleIf(
          ctl(h('div', { class: 'note' }, 'Кегль и отступы — в px при короткой стороне 960, как в макетах. Перенос только по словам: если текст не помещается, типографика и лого не ставятся.')),
          on,
        ),
      ],
      { id: 'type' },
    );
  }

  // ---------- Формы и цвет ----------

  private shapeBlock(id: ShapeId): Control {
    const app = this.app;
    const name = id.toUpperCase();
    const chip = h('button', { class: 'shape-chip', type: 'button', title: `Выбрать ${name} (${id === 'a' ? 1 : 2})`, onClick: () => app.select(app.selected === id ? null : id) }, name);
    const lockBtn = h('button', { class: 'icon-btn', type: 'button', title: `Замок ${name} (L)`, onClick: () => app.toggleLock(id) });
    const color = colorField(() => app.doc[id].color, (v, fin) => app.setDoc((d) => (d[id].color = v), fin ? `Цвет ${name}` : undefined));
    const opacity = slider({
      min: 0,
      max: 100,
      step: 1,
      get: () => Math.round(app.doc[id].opacity * 100),
      set: (v, fin) => app.setDoc((d) => (d[id].opacity = v / 100), fin ? `Прозрачность ${name}` : undefined),
      format: (v) => `${v}%`,
    });
    const geom = (['x', 'y', 'w', 'h'] as const).map((k) =>
      numberField({
        label: k.toUpperCase(),
        min: k === 'w' || k === 'h' ? 1 : -99,
        get: () => app.doc[id][k],
        set: (v) => {
          const r = { x: app.doc[id].x, y: app.doc[id].y, w: app.doc[id].w, h: app.doc[id].h, [k]: v };
          app.tryEdit(id, r, { commit: `Правка ${name}` });
        },
      }),
    );
    const head = ctl(h('div', { class: 'shape-head' }, chip, color.el, lockBtn), () => {
      lockBtn.innerHTML = app.prefs.locks[id] ? ICONS.lock : ICONS.unlock;
      lockBtn.classList.toggle('on', app.prefs.locks[id]);
      chip.classList.toggle('on', app.selected === id);
      chip.style.setProperty('--c', app.doc[id].color);
    });
    const block = h('div', { class: 'shape-block' });
    const opacityRow = visibleIf(row('Непрозр.', opacity), () => modeUsesOpacity(app.doc.mode));
    const imageRow = row('Картинка', this.imageField(id));
    const fitRow = visibleIf(row('Вписать', this.fitControl(id)), () => !!app.doc[id].image);
    const geomRow = group(h('div', { class: 'geom' }, ...geom.map((g) => g.el)), geom);
    block.append(head.el, imageRow.el, fitRow.el, opacityRow.el, geomRow.el);
    return {
      el: block,
      update() {
        block.classList.toggle('selected', app.selected === id);
        head.update();
        color.update();
        imageRow.update();
        fitRow.update();
        opacityRow.update();
        geomRow.update();
      },
    };
  }

  private shapesSection(): Control {
    const app = this.app;
    const swap = button({ label: 'Цвета A↔B', icon: ICONS.swap, key: 'X', onClick: () => app.swapColors() });
    const reset = button({
      label: 'Сброс цветов',
      onClick: () =>
        app.setDoc((d) => {
          d.bg = DEFAULT_DOC.bg;
          d.a.color = DEFAULT_DOC.a.color;
          d.b.color = DEFAULT_DOC.b.color;
          d.ic = DEFAULT_DOC.ic;
          d.grid.color = DEFAULT_DOC.grid.color;
        }, 'Сброс цветов'),
    });
    return section(
      'Формы и цвет',
      [
        this.shapeBlock('a'),
        this.shapeBlock('b'),
        ctl(h('div', { class: 'note' }, 'Картинку можно перетащить прямо на форму или пересечение, или вставить ', kbd('⌘V'), ' в выбранную форму. Цвет виден сквозь прозрачные места картинки.')),
        row('Фон', colorField(() => app.doc.bg, (v, fin) => app.setDoc((d) => (d.bg = v), fin ? 'Цвет фона' : undefined))),
        ctl(h('div', { class: 'btn-row' }, swap, reset)),
      ],
      { id: 'shapes' },
    );
  }

  // ---------- Линии сетки ----------

  private gridStyleSection(): Control {
    const app = this.app;
    return section(
      'Линии сетки',
      [
        row('Показать', toggle(() => app.doc.grid.show, (v) => app.setDoc((d) => (d.grid.show = v), 'Сетка'), 'H')),
        row('Цвет', colorField(() => app.doc.grid.color, (v, fin) => app.setDoc((d) => (d.grid.color = v), fin ? 'Цвет сетки' : undefined))),
        row(
          'Непрозр.',
          slider({
            min: 0,
            max: 100,
            step: 1,
            get: () => Math.round(app.doc.grid.opacity * 100),
            set: (v, fin) => app.setDoc((d) => (d.grid.opacity = v / 100), fin ? 'Прозрачность сетки' : undefined),
            format: (v) => `${v}%`,
          }),
        ),
        row(
          'Слой',
          segmented<boolean>(
            [
              { value: false, label: 'Под формами' },
              { value: true, label: 'Над формами' },
            ],
            () => app.doc.grid.above,
            (v) => app.setDoc((d) => (d.grid.above = v), 'Слой сетки'),
          ),
        ),
      ],
      { id: 'gridstyle' },
    );
  }

  // ---------- Анимация ----------

  private animSection(): Control {
    const app = this.app;
    const anim = () => app.prefs.anim;
    return section(
      'Анимация',
      [
        row(
          'Длительность',
          slider({ min: 150, max: 2000, step: 10, get: () => anim().duration, set: (v) => app.setPrefs((p) => (p.anim.duration = v)), format: (v) => `${v} мс` }),
        ),
        row(
          'Кривая',
          segmented<EasingId>(
            (Object.keys(EASING_LABELS) as EasingId[]).map((e) => ({ value: e, label: EASING_LABELS[e] })),
            () => anim().easing,
            (v) => app.setPrefs((p) => (p.anim.easing = v)),
          ),
        ),
        row(
          'Движение',
          segmented<boolean>(
            [
              { value: false, label: 'Плавно' },
              { value: true, label: 'По клеткам' },
            ],
            () => anim().stepped,
            (v) => app.setPrefs((p) => (p.anim.stepped = v)),
          ),
        ),
        row(
          'Задержка B',
          slider({ min: 0, max: 500, step: 10, get: () => anim().delayB, set: (v) => app.setPrefs((p) => (p.anim.delayB = v)), format: (v) => `${v} мс` }),
        ),
        row(
          'Порядок',
          segmented(
            [
              { value: 'together' as const, label: 'Вместе' },
              { value: 'move-resize' as const, label: 'Сдвиг → размер' },
            ],
            () => anim().sequence,
            (v) => app.setPrefs((p) => (p.anim.sequence = v)),
          ),
        ),
      ],
      { id: 'anim' },
    );
  }

  // ---------- Референсы ----------

  private referencesSection(): Control {
    const app = this.app;
    const tiles = REFERENCE_SIGNS.map((s, i) => {
      const b = h('button', { class: 'ref-tile', type: 'button', title: `${s.name}: A {${s.a.x},${s.a.y},${s.a.w},${s.a.h}} B {${s.b.x},${s.b.y},${s.b.w},${s.b.h}}`, onClick: () => app.applyReference(i) });
      return ctl(b, () => {
        const doc = { ...app.doc, ...REFERENCE_GRID, a: { ...app.doc.a, ...s.a }, b: { ...app.doc.b, ...s.b } };
        b.innerHTML = thumbSVG(doc, 72, 72, { grid: app.doc.grid.show, gridOpacity: 0.5 });
      });
    });
    let lastKey = '';
    const wrap = h('div', { class: 'refs' }, ...tiles.map((t) => t.el));
    return section(
      'Референсы',
      [
        ctl(wrap, () => {
          const d = app.doc;
          const key = [d.mode, d.top, d.a.color, d.b.color, d.a.opacity, d.b.opacity, d.bg, d.ic, d.icImage, d.icFit, d.a.image, d.a.fit, d.b.image, d.b.fit, [d.icImage, d.a.image, d.b.image].map((x) => !!getAsset(x)).join(''), d.grid.show, d.grid.color, d.grid.opacity, d.grid.above].join();
          if (key === lastKey) return;
          lastKey = key;
          tiles.forEach((t) => t.update());
        }),
        ctl(h('div', { class: 'note' }, 'Знаки с ref-grid.png (8×8). Применяются к текущей сетке.')),
      ],
      { id: 'refs' },
    );
  }

  // ---------- Экспорт ----------

  private exportSection(): Control {
    const app = this.app;
    const a = this.actions;
    const ex = () => app.prefs.exportOpts;
    const sizeNote = h('div', { class: 'note' });
    return section(
      'Экспорт',
      [
        row('Прозрачный фон', toggle(() => ex().transparent, (v) => app.setPrefs((p) => (p.exportOpts.transparent = v)))),
        row(
          'Клетка, px',
          numberField({ get: () => ex().cell, set: (v) => app.setPrefs((p) => (p.exportOpts.cell = v)), min: 4, max: 400 }),
        ),
        ctl(sizeNote, () => {
          const g = app.grid;
          const c = ex().cell;
          sizeNote.textContent = `SVG ${g.cols * c} × ${g.rows * c} px · PNG ${g.cols * c * ex().scale} × ${g.rows * c * ex().scale} px`;
        }),
        ctl(h('div', { class: 'btn-row' }, button({ label: 'SVG', onClick: a.exportSVG }), button({ label: 'Копировать SVG', key: 'C', onClick: a.copySVG }))),
        row(
          'PNG',
          segmented<1 | 2 | 4>(
            [1, 2, 4].map((s) => ({ value: s as 1 | 2 | 4, label: `${s}x` })),
            () => ex().scale,
            (v) => app.setPrefs((p) => (p.exportOpts.scale = v)),
          ),
          button({ label: 'PNG', onClick: a.exportPNG, cls: 'btn-sm' }),
        ),
        ctl(h('div', { class: 'btn-row' }, button({ label: 'Сохранить JSON', onClick: a.saveJSON }), button({ label: 'Загрузить JSON', onClick: a.loadJSON }))),
        ctl(button({ label: 'Копировать ссылку', onClick: a.copyLink, cls: 'btn-block' })),
      ],
      { id: 'export' },
    );
  }

  // ---------- Петля ----------

  private loopSection(): Control {
    const app = this.app;
    const v = () => app.prefs.video;
    const setV = (mut: (o: typeof app.prefs.video) => void) => app.setPrefs((p) => mut(p.video));

    // Лента композиций петли; во время предпросмотра подсвечивается текущая.
    const strip = h('div', { class: 'loop-strip' });
    let stripKey = '';
    const stripCtl = ctl(strip, () => {
      const { keys, error } = app.loopKeys();
      const d = app.doc;
      const key = JSON.stringify([keys, d.mode, d.top, d.a.color, d.b.color, d.a.opacity, d.b.opacity, d.bg, d.ic, d.icImage, d.icFit, d.a.image, d.a.fit, d.b.image, d.b.fit, [d.icImage, d.a.image, d.b.image].map((x) => !!getAsset(x)).join(''), d.n, d.format, d.grid]);
      if (key !== stripKey) {
        stripKey = key;
        strip.replaceChildren(
          ...keys.map((k, i) => h('div', { class: 'loop-key', title: `Композиция ${i + 1}`, html: thumbSVG(withPair(d, k), 34, 34) })),
          ...(error ? [h('div', { class: 'note warn' }, error)] : []),
        );
      }
    });
    const highlight = () => {
      const tl = app.loopPlaying;
      const idx = tl ? keyIndexAt(tl, app.animator.playhead) : -1;
      strip.querySelectorAll('.loop-key').forEach((el, i) => el.classList.toggle('on', i === idx));
    };

    const info = h('div', { class: 'note' });
    const infoCtl = ctl(info, () => {
      const { tl, keys } = app.loopTimeline();
      if (!tl) {
        info.textContent = `${keys.length} композ. — нужно минимум две.`;
        return;
      }
      const parts = [`Длина ${(tl.duration / 1000).toFixed(2)} с`, `${keys.length} композ.`, `переход ${Math.round(tl.move)} мс`, `пауза ${formatHold(tl.hold / 1000)}`];
      info.textContent = parts.join(' · ');
      if (v().lengthMode === 'fixed' && tl.move < app.prefs.anim.duration + app.prefs.anim.delayB - 0.5) {
        info.append(h('div', { class: 'warn' }, 'Длина короче переходов — переходы ускорены, пауз нет.'));
      }
    });

    const playBtn = button({ label: 'Смотреть петлю', icon: ICONS.play, key: 'V', cls: 'btn-block btn-strong', onClick: () => app.toggleLoop() });
    const clock = h('span', { class: 'loop-clock' });
    const playCtl = ctl(h('div', { class: 'stack loop-play' }, playBtn, clock), () => {
      const on = app.playing;
      playBtn.classList.toggle('on', on);
      playBtn.querySelector('.btn-icon')!.innerHTML = on ? ICONS.stop : ICONS.play;
      playBtn.querySelector('.btn-label')!.textContent = on ? 'Остановить' : 'Смотреть петлю';
      clock.hidden = !on;
      highlight();
    });
    // Часы и подсветка — на каждом кадре проигрывания, без полной перерисовки панели.
    app.onFrame(() => {
      const tl = app.loopPlaying;
      if (!tl) return;
      clock.textContent = `${(app.animator.playhead / 1000).toFixed(1)} / ${(tl.duration / 1000).toFixed(1)} с`;
      highlight();
    });

    const newSet = h('button', { class: 'icon-btn', type: 'button', title: 'Новый набор композиций', html: ICONS.dice, onClick: () => app.newLoopSet() });

    return section(
      'Петля',
      [
        row(
          'Источник',
          segmented(
            [
              { value: 'generate' as const, label: 'Генерации', title: 'Текущая композиция + новые из seed набора' },
              { value: 'history' as const, label: 'История', title: 'Композиции из ленты истории до текущей' },
            ],
            () => v().source,
            (s) => setV((o) => (o.source = s)),
          ),
        ),
        visibleIf(
          row(
            'Композиций',
            stepper({ get: () => v().count, set: (n) => setV((o) => (o.count = Math.min(30, Math.max(2, n)))), min: () => 2, max: () => 30 }),
            newSet,
          ),
          () => v().source === 'generate',
        ),
        stripCtl,
        row(
          'Переход',
          slider({
            min: 150,
            max: 2000,
            step: 10,
            get: () => app.prefs.anim.duration,
            set: (ms) => app.setPrefs((p) => (p.anim.duration = ms)),
            format: (ms) => `${ms} мс`,
          }),
        ),
        row('Пауза', this.holdSlider()),
        row(
          'Длина',
          segmented(
            [
              { value: 'auto' as const, label: 'Авто', title: 'Композиции × (переход + пауза)' },
              { value: 'fixed' as const, label: 'Задать', title: 'Ровно столько секунд: пауза подстраивается' },
            ],
            () => v().lengthMode,
            (m) => setV((o) => (o.lengthMode = m)),
          ),
        ),
        visibleIf(
          row(
            'Секунд',
            slider({
              min: 1,
              max: 60,
              step: 0.5,
              get: () => v().length,
              set: (sec) => setV((o) => (o.length = sec)),
              format: (sec) => `${sec} с`,
            }),
          ),
          () => v().lengthMode === 'fixed',
        ),
        row('Бесшовно', toggle(() => v().loop, (b) => setV((o) => (o.loop = b)), 'Последняя композиция перетекает в первую')),
        infoCtl,
        playCtl,
      ],
      { id: 'loop' },
    );
  }

  // ---------- Видео ----------

  private videoSection(): Control {
    const app = this.app;
    const v = () => app.prefs.video;
    const setV = (mut: (o: typeof app.prefs.video) => void) => app.setPrefs((p) => mut(p.video));

    let support: Record<VideoFormat, boolean> | null = null;
    videoSupport().then((s) => {
      support = s;
      this.update();
    });

    const info = h('div', { class: 'note' });
    const infoCtl = ctl(info, () => {
      const { tl } = app.loopTimeline();
      const { width, height } = videoFrameSize(app.doc, v().size);
      const lines = [`${width} × ${height} px · ${v().fps} fps · ${tl ? (tl.duration / 1000).toFixed(2) : '—'} с`];
      if (typeof VideoEncoder === 'undefined') lines.push(`${NO_VIDEO_HINT}.`);
      else if (support && !support[v().format]) lines.push(`${v().format.toUpperCase()} не кодируется в этом браузере — выберите другой формат.`);
      info.textContent = lines.join(' ');
    });

    let controller: AbortController | null = null;
    let progress = 0;
    const fill = h('div', { class: 'progress-fill' });
    const pct = h('span', { class: 'progress-label' });
    const cancel = button({ label: 'Отмена', cls: 'btn-sm', onClick: () => controller?.abort() });
    const progressRow = h('div', { class: 'progress' }, h('div', { class: 'progress-track' }, fill), pct, cancel);
    const start = async () => {
      if (controller) return;
      controller = new AbortController();
      progress = 0;
      runCtl.update();
      try {
        await this.actions.exportVideo((p) => {
          progress = p;
          runCtl.update();
        }, controller.signal);
      } finally {
        controller = null;
        runCtl.update();
      }
    };
    const exportBtn = button({ label: 'Экспорт видео', cls: 'btn-block btn-strong', onClick: start });
    const runCtl = ctl(h('div', { class: 'stack' }, exportBtn, progressRow), () => {
      const busy = controller !== null;
      exportBtn.hidden = busy;
      progressRow.hidden = !busy;
      fill.style.width = `${Math.round(progress * 100)}%`;
      pct.textContent = `${Math.round(progress * 100)}%`;
    });

    return section(
      'Видео',
      [
        row(
          'Формат',
          segmented<VideoFormat>(
            [
              { value: 'mp4', label: 'MP4', title: 'H.264 — AE, Premiere, соцсети' },
              { value: 'webm', label: 'WebM', title: 'VP9 — веб' },
            ],
            () => v().format,
            (f) => setV((o) => (o.format = f)),
          ),
        ),
        row(
          'Размер',
          segmented<720 | 1080 | 1440>(
            [720, 1080, 1440].map((s) => ({ value: s as 720 | 1080 | 1440, label: String(s), title: `${s} px по короткой стороне` })),
            () => v().size,
            (s) => setV((o) => (o.size = s)),
          ),
        ),
        row(
          'FPS',
          segmented<30 | 60>(
            [
              { value: 30, label: '30' },
              { value: 60, label: '60' },
            ],
            () => v().fps,
            (f) => setV((o) => (o.fps = f)),
          ),
        ),
        infoCtl,
        runCtl,
        ctl(h('div', { class: 'note' }, 'В видео уходит ровно та петля, что играет в предпросмотре. Стиль и сетка — текущие.')),
      ],
      { id: 'video' },
    );
  }

  private keysSection(): Control {
    return section('Горячие клавиши', [ctl(hotkeyList('hotkeys-compact')), ctl(h('div', { class: 'note' }, 'Полный список — ', kbd('?')))], { id: 'keys' });
  }
}

/** Строка, где контрол идёт под подписью на всю ширину — для длинных переключателей (7 форматов). */
const CORNER_NAME: Record<Exclude<LogoCorner, 'auto'>, string> = { tl: 'слева сверху', tr: 'справа сверху', bl: 'слева снизу', br: 'справа снизу' };

/** Многострочное поле: Enter — новая строка (явный перенос), применяется на лету. */
function textArea(get: () => string, set: (v: string) => void, rows: number): Control {
  const el = h('textarea', { class: 'text-input', rows, spellcheck: false });
  el.addEventListener('input', () => set(el.value));
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') el.blur();
  });
  return ctl(el, () => {
    if (document.activeElement !== el) el.value = get();
  });
}

function stackedRow(label: string, ...parts: (Control | HTMLElement)[]): Control {
  const r = row(label, ...parts);
  r.el.classList.add('row-stack');
  return r;
}

const BRAND_MARK =
  '<svg viewBox="0 -2 16 16" width="16" height="16"><path d="M0 0H6V4H4V8H0Z" fill="currentColor"/><path d="M6 4H16V12H4V8H6Z" fill="currentColor"/></svg>';
