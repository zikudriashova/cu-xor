import type { App } from '../app';
import { copyText, downloadBlob, downloadText, pickFile } from '../export/download';
import { exportPNG } from '../export/png';
import { encodeVideo } from '../export/video';
import { cloneDoc } from '../core/doc';
import { exportFileName, exportSVG } from '../export/svg';
import { stateFromHash, stateFromJSON, stateToHash, stateToJSON } from '../state/serialize';
import { addImageDataUrls, ensureAsset, exportAssets, getAsset, onAssetsChange } from '../state/assets';
import { initTypeAssets, onTypeAssetsChange } from '../state/typeAssets';
import { CanvasView } from './canvas';
import { h, kbd } from './dom';
import { HelpOverlay } from './help';
import { HistoryStrip } from './historyStrip';
import { installHotkeys } from './hotkeys';
import { Panel } from './panel';
import { Toasts } from './toast';
import { VariantsOverlay } from './variants';

export function mountUI(root: HTMLElement, app: App): void {
  const canvas = new CanvasView(app);
  const variants = new VariantsOverlay(app);
  const help = new HelpOverlay();
  const toasts = new Toasts(app);
  const historyStrip = new HistoryStrip(app);

  // ---------- URL hash ----------
  let lastHash = location.hash.replace(/^#/, '');
  let hashTimer = 0;
  const writeHash = () => {
    const hs = stateToHash(app.getState());
    if (hs === lastHash) return;
    lastHash = hs;
    window.history.replaceState(null, '', `#${hs}`);
  };
  app.on((k) => {
    if (k.has('doc') || k.has('prefs') || k.has('grid') || k.has('history')) {
      clearTimeout(hashTimer);
      hashTimer = window.setTimeout(writeHash, 250);
    }
  });
  window.addEventListener('hashchange', () => {
    const raw = location.hash.replace(/^#/, '');
    if (raw === lastHash) return;
    const st = stateFromHash(raw);
    if (!st) return;
    lastHash = raw;
    app.loadState(st, 'Ссылка');
  });

  // ---------- экспорт ----------
  const svgText = () => exportSVG(app.doc, { cell: app.prefs.exportOpts.cell, transparent: app.prefs.exportOpts.transparent, type: app.prefs.type });
  const copySVG = () =>
    copyText(svgText()).then(
      () => app.toast('SVG в буфере — вставьте в Figma (⌘V)'),
      () => app.toast('Не удалось скопировать SVG', 'error'),
    );

  const panel = new Panel(app, {
    toggleVariants: () => variants.toggle(),
    showHelp: () => help.toggle(),
    exportSVG: () => {
      downloadText(exportFileName(app.doc, 'svg'), svgText(), 'image/svg+xml');
      app.toast('SVG сохранён');
    },
    copySVG,
    exportPNG: () => {
      const o = app.prefs.exportOpts;
      exportPNG(app.doc, { cell: o.cell, scale: o.scale, transparent: o.transparent, type: app.prefs.type }).then(
        (blob) => {
          downloadBlob(exportFileName(app.doc, `${o.scale}x.png`), blob);
          app.toast(`PNG ${o.scale}x сохранён`);
        },
        (err: Error) => app.toast(err.message, 'error'),
      );
    },
    saveJSON: () => {
      // Картинка пересечения едет внутри пресета — у получателя она тоже откроется.
      const assets = exportAssets(app.imageIds());
      downloadText(exportFileName(app.doc, 'json'), stateToJSON(app.getState(), assets), 'application/json');
      app.toast('Пресет сохранён');
    },
    loadJSON: async () => {
      const file = await pickFile('application/json,.json');
      if (!file) return;
      try {
        const st = stateFromJSON(await file.text());
        await addImageDataUrls(st.assets);
        app.loadState(st, `Пресет ${file.name}`);
        app.toast('Пресет загружен');
      } catch (err) {
        app.toast(`Не удалось прочитать пресет: ${(err as Error).message}`, 'error');
      }
    },
    exportVideo: async (onProgress, signal) => {
      const { tl, error } = app.loopTimeline();
      if (!tl) {
        app.toast(error ?? 'Нет петли', 'warn');
        return;
      }
      const v = app.prefs.video;
      try {
        const res = await encodeVideo({
          doc: cloneDoc(app.doc),
          timeline: tl,
          fps: v.fps,
          format: v.format,
          shortSide: v.size,
          gridRefCell: app.prefs.exportOpts.cell,
          type: structuredClone(app.prefs.type),
          onProgress,
          signal,
        });
        downloadBlob(exportFileName(app.doc, v.format), res.blob);
        const mb = (res.blob.size / 1024 / 1024).toFixed(1);
        app.toast(`Видео ${res.width}×${res.height}, ${(res.duration / 1000).toFixed(1)} с, ${res.codec.toUpperCase()}, ${mb} МБ`);
      } catch (err) {
        if ((err as Error).name === 'AbortError') app.toast('Экспорт видео отменён');
        else app.toast(`Видео: ${(err as Error).message}`, 'error');
      }
    },
    copyLink: () => {
      writeHash();
      copyText(location.href).then(
        () => app.toast('Ссылка скопирована'),
        () => app.toast('Не удалось скопировать ссылку', 'error'),
      );
    },
  });

  // ---------- строка статуса ----------
  const info = h('div', { class: 'stage-info' });
  const status = h('div', { class: 'stage-status' });
  const renderStatus = () => {
    const g = app.grid;
    const d = app.doc;
    const sel = app.selected;
    const parts = [`${g.cols}×${g.rows}`, d.format, `поле ${d.margin}`, `min ${d.minSide}`];
    if (sel) {
      const r = d[sel];
      parts.push(`${sel.toUpperCase()} ${r.x},${r.y} · ${r.w}×${r.h}`);
    }
    info.textContent = parts.join('  ·  ');
    const v = app.validation();
    const msg = app.flash
      ? app.flash.messages[0]
      : v.ok
        ? 'Правила соблюдены'
        : v.violations.map((x) => x.message).join(' · ');
    const bad = !!app.flash || !v.ok;
    status.className = `stage-status ${bad ? 'status-bad' : 'status-ok'}`;
    status.replaceChildren(h('span', { class: 'dot' }), h('span', { class: 'status-text', title: msg }, msg));
  };
  app.on(renderStatus);
  renderStatus();

  const hint = h(
    'div',
    { class: 'hint' },
    kbd('Space'), ' генерация  ', kbd('M'), ' мутация  ', kbd('G'), ' варианты  ', kbd('?'), ' все клавиши',
  );

  const stage = h(
    'main',
    { class: 'stage' },
    h('header', { class: 'stage-top' }, info, status),
    h('div', { class: 'stage-center' }, canvas.el, variants.el, toasts.el),
    h('footer', { class: 'stage-bottom' }, historyStrip.el, hint),
  );
  root.append(stage, panel.el, help.el);
  canvas.layout();

  installHotkeys({ app, variants, help, copySVG });

  // ---------- шрифт и лого типографики ----------
  onTypeAssetsChange(() => app.emit('prefs'));
  void initTypeAssets();

  // ---------- картинка пересечения ----------
  // Картинка загрузилась/восстановилась — перерисовать холст, панель и превью.
  onAssetsChange(() => app.emit('doc', 'history'));
  // После перезагрузки (или undo к старому шагу) достаём картинку из хранилища браузера.
  const warned = new Set<string>();
  const restoreImage = () => {
    for (const id of app.imageIds()) {
      if (getAsset(id) || warned.has(id)) continue;
      ensureAsset(id).then((a) => {
        if (a || warned.has(id) || !app.imageIds().includes(id)) return;
        warned.add(id);
        app.toast('Картинки нет в этом браузере — загрузите её заново или откройте JSON-пресет', 'warn');
      });
    }
  };
  app.on((k) => k.has('doc') && restoreImage());
  restoreImage();

  // Перетаскивание файла на холст.
  const center = stage.querySelector<HTMLElement>('.stage-center')!;
  const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
  center.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = 'copy';
    center.classList.add('drop-target');
  });
  center.addEventListener('dragleave', (e) => {
    if (!center.contains(e.relatedTarget as Node | null)) center.classList.remove('drop-target');
  });
  center.addEventListener('drop', (e) => {
    center.classList.remove('drop-target');
    if (!hasFiles(e)) return;
    e.preventDefault();
    const file = Array.from(e.dataTransfer!.files).find((f) => f.type.startsWith('image/'));
    if (!file) {
      app.toast('Перетащите файл изображения (PNG, JPG, WebP, GIF, SVG)', 'warn');
      return;
    }
    // Картинка уходит в ту форму, на которую её бросили.
    const target = canvas.fillTargetAt(e.clientX, e.clientY);
    if (target) void app.loadImage(target, file);
    else app.toast(app.doc.mode === 'exclude' ? 'Здесь вырез — бросьте картинку на форму A или B' : 'Бросьте картинку на форму A, B или на пересечение', 'warn');
  });

  // ⌘V с картинкой в буфере.
  window.addEventListener('paste', (e) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    const item = Array.from(e.clipboardData?.items ?? []).find((i) => i.kind === 'file' && i.type.startsWith('image/'));
    const file = item?.getAsFile();
    if (!file) return;
    e.preventDefault();
    // В выбранную форму; без выбора — в пересечение (с переключением на Intersect).
    void app.loadImage(app.selected ?? 'i', file);
  });
}
