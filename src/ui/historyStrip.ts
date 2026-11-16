import type { App } from '../app';
import { ICONS, h } from './dom';
import { thumbSVG } from './thumb';

/** Лента последних 20 состояний. Клик — вернуться к состоянию (с анимацией). */
export class HistoryStrip {
  readonly el: HTMLDivElement;
  private list: HTMLDivElement;
  private undoBtn: HTMLButtonElement;
  private redoBtn: HTMLButtonElement;

  constructor(private readonly app: App) {
    this.list = h('div', { class: 'history-list' });
    this.undoBtn = h('button', { class: 'icon-btn', type: 'button', title: 'Отменить (⌘Z)', html: ICONS.undo, onClick: () => app.undo() });
    this.redoBtn = h('button', { class: 'icon-btn', type: 'button', title: 'Повторить (⇧⌘Z)', html: ICONS.redo, onClick: () => app.redo() });
    this.el = h('div', { class: 'history' }, h('div', { class: 'history-ctl' }, this.undoBtn, this.redoBtn), this.list);
    app.on((k) => {
      if (k.has('history')) this.render();
    });
    this.render();
  }

  private render(): void {
    const { entries, index } = this.app.history;
    this.undoBtn.disabled = !this.app.history.canUndo;
    this.redoBtn.disabled = !this.app.history.canRedo;
    this.list.replaceChildren(
      ...entries.map((e, i) =>
        h(
          'button',
          {
            class: `history-item${i === index ? ' on' : ''}${i > index ? ' future' : ''}`,
            type: 'button',
            title: e.label,
            onClick: () => this.app.gotoHistory(i),
          },
          h('div', { class: 'history-art', html: thumbSVG(e.state, 40, 40) }),
        ),
      ),
    );
    const cur = this.list.children[index] as HTMLElement | undefined;
    cur?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}
