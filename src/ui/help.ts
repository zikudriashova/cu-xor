import { ICONS, h, kbd } from './dom';

export const HOTKEYS: [string[], string][] = [
  [['Space'], 'Сгенерировать'],
  [['M'], 'Мутация'],
  [['G'], 'Сетка вариантов'],
  [['P'], 'Автоплей вкл/выкл'],
  [['[', ']'], 'Автоплей быстрее / медленнее'],
  [['V'], 'Смотреть петлю / стоп'],
  [['Клик'], 'Выделить форму, тянуть — двигать'],
  [['Ручки'], 'Менять размер (углы и стороны)'],
  [['←↑↓→'], 'Сдвиг на 1 клетку'],
  [['⇧', '←↑↓→'], 'Размер на 1 клетку'],
  [['Tab'], 'Переключить A / B'],
  [['1', '2'], 'Выбрать A / B'],
  [['L'], 'Замок на выбранной форме'],
  [['X'], 'Поменять цвета A↔B'],
  [['E', 'O', 'I'], 'Exclude / Overlay / Intersect'],
  [['R'], 'Поменять слои (Overlay)'],
  [['H'], 'Сетка вкл/выкл'],
  [['C'], 'Копировать SVG'],
  [['⌘Z'], 'Отменить'],
  [['⇧⌘Z'], 'Повторить'],
  [['Esc'], 'Снять выделение / закрыть'],
  [['?'], 'Эта справка'],
];

export function hotkeyList(cls = ''): HTMLElement {
  return h(
    'dl',
    { class: `hotkeys ${cls}` },
    ...HOTKEYS.flatMap(([keys, label]) => [h('dt', null, ...keys.map(kbd)), h('dd', null, label)]),
  );
}

export class HelpOverlay {
  readonly el: HTMLDivElement;
  open = false;

  constructor() {
    this.el = h(
      'div',
      { class: 'help', hidden: true, onClick: (e: Event) => e.target === this.el && this.hide() },
      h(
        'div',
        { class: 'help-card' },
        h(
          'div',
          { class: 'help-head' },
          h('span', null, 'Горячие клавиши'),
          h('button', { class: 'icon-btn', type: 'button', html: ICONS.close, title: 'Закрыть (Esc)', onClick: () => this.hide() }),
        ),
        hotkeyList('hotkeys-2col'),
      ),
    );
  }

  toggle(): void {
    if (this.open) this.hide();
    else this.show();
  }
  show(): void {
    this.open = true;
    this.el.hidden = false;
  }
  hide(): void {
    this.open = false;
    this.el.hidden = true;
  }
}
