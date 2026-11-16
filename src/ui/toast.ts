import type { App, ToastKind } from '../app';
import { h } from './dom';

export class Toasts {
  readonly el: HTMLDivElement;

  constructor(app: App) {
    this.el = h('div', { class: 'toasts', 'aria-live': 'polite' });
    app.onToast((msg, kind) => this.show(msg, kind));
  }

  show(msg: string, kind: ToastKind = 'info'): void {
    // Одинаковые сообщения подряд не копим.
    const last = this.el.lastElementChild as HTMLElement | null;
    if (last && last.textContent === msg) last.remove();
    const t = h('div', { class: `toast toast-${kind}` }, msg);
    this.el.append(t);
    while (this.el.children.length > 3) this.el.firstElementChild!.remove();
    setTimeout(() => t.classList.add('out'), 2200);
    setTimeout(() => t.remove(), 2600);
  }
}
