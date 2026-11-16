import { parseHex } from '../state/serialize';
import { h, kbd } from './dom';

/** Контрол = элемент + функция синхронизации с состоянием. */
export interface Control {
  el: HTMLElement;
  update(): void;
}

export const ctl = (el: HTMLElement, update: () => void = () => {}): Control => ({ el, update });

export function group(el: HTMLElement, parts: Control[], visible?: () => boolean): Control {
  return {
    el,
    update() {
      if (visible) el.hidden = !visible();
      if (el.hidden) return;
      parts.forEach((p) => p.update());
    },
  };
}

export interface SegOption<T> {
  value: T;
  label: string;
  title?: string;
}

export function segmented<T extends string | number | boolean>(
  opts: SegOption<T>[],
  get: () => T,
  set: (v: T) => void,
  cls = '',
): Control {
  const btns = opts.map((o) =>
    h('button', { class: 'seg-btn', type: 'button', title: o.title, onClick: () => set(o.value) }, o.label),
  );
  const el = h('div', { class: `seg ${cls}`, role: 'radiogroup' }, ...btns);
  return {
    el,
    update() {
      const v = get();
      btns.forEach((b, i) => {
        const on = opts[i].value === v;
        b.classList.toggle('on', on);
        b.setAttribute('aria-checked', String(on));
      });
    },
  };
}

export function toggle(get: () => boolean, set: (v: boolean) => void, title?: string): Control {
  const el = h('button', { class: 'switch', type: 'button', role: 'switch', title, onClick: () => set(!get()) }, h('span', { class: 'knob' }));
  return {
    el,
    update() {
      const on = get();
      el.classList.toggle('on', on);
      el.setAttribute('aria-checked', String(on));
    },
  };
}

export interface SliderOpts {
  min: number;
  max: number;
  step: number;
  get: () => number;
  /** final=true на отпускании — повод записать шаг истории. */
  set: (v: number, final: boolean) => void;
  format: (v: number) => string;
}

export function slider(o: SliderOpts): Control {
  const input = h('input', { type: 'range', class: 'range', min: String(o.min), max: String(o.max), step: String(o.step) });
  const out = h('span', { class: 'range-val' });
  input.addEventListener('input', () => o.set(Number(input.value), false));
  input.addEventListener('change', () => o.set(Number(input.value), true));
  const el = h('div', { class: 'range-wrap' }, input, out);
  return {
    el,
    update() {
      const v = o.get();
      input.value = String(v);
      input.style.setProperty('--p', `${((v - o.min) / (o.max - o.min)) * 100}%`);
      out.textContent = o.format(v);
    },
  };
}

export function colorField(get: () => string, set: (v: string, final: boolean) => void): Control {
  const picker = h('input', { type: 'color', class: 'color-picker', tabIndex: -1 });
  const swatch = h('label', { class: 'swatch', title: 'Выбрать цвет' }, picker);
  const hex = h('input', { type: 'text', class: 'hex', maxLength: 7, spellcheck: false, autocomplete: 'off' });
  picker.addEventListener('input', () => set(picker.value.toUpperCase(), false));
  picker.addEventListener('change', () => set(picker.value.toUpperCase(), true));
  hex.addEventListener('input', () => {
    const v = parseHex(hex.value);
    if (v && hex.value.replace('#', '').length === 6) set(v, false);
  });
  hex.addEventListener('change', () => {
    const v = parseHex(hex.value);
    if (v) set(v, true);
    hex.value = get();
  });
  hex.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') hex.blur();
    if (e.key === 'Escape') {
      hex.value = get();
      hex.blur();
    }
  });
  const el = h('div', { class: 'color-field' }, swatch, hex);
  return {
    el,
    update() {
      const v = get();
      picker.value = v.toLowerCase();
      swatch.style.setProperty('--c', v);
      if (document.activeElement !== hex) hex.value = v;
    },
  };
}

export interface NumberOpts {
  get: () => number;
  set: (v: number) => void;
  label?: string;
  min?: number;
  max?: number;
}

/** Целочисленное поле: Enter/blur применяет, ↑/↓ меняют на 1. */
export function numberField(o: NumberOpts): Control {
  const input = h('input', { type: 'text', class: 'num', inputMode: 'numeric', spellcheck: false, autocomplete: 'off' });
  const apply = (v: number) => {
    if (!Number.isFinite(v)) return;
    let n = Math.round(v);
    if (o.min != null) n = Math.max(o.min, n);
    if (o.max != null) n = Math.min(o.max, n);
    o.set(n);
    input.value = String(o.get());
  };
  input.addEventListener('change', () => apply(Number(input.value)));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') input.blur();
    else if (e.key === 'Escape') {
      input.value = String(o.get());
      input.blur();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      apply(o.get() + (e.key === 'ArrowUp' ? 1 : -1));
    }
  });
  const el = o.label ? h('label', { class: 'num-field' }, h('span', { class: 'num-label' }, o.label), input) : input;
  return {
    el,
    update() {
      if (document.activeElement !== input) input.value = String(o.get());
    },
  };
}

export function stepper(o: { get: () => number; set: (v: number) => void; min: () => number; max: () => number; suffix?: string }): Control {
  const val = h('span', { class: 'stepper-val' });
  const dec = h('button', { class: 'step-btn', type: 'button', onClick: () => o.set(o.get() - 1) }, '−');
  const inc = h('button', { class: 'step-btn', type: 'button', onClick: () => o.set(o.get() + 1) }, '+');
  const el = h('div', { class: 'stepper' }, dec, val, inc);
  return {
    el,
    update() {
      const v = o.get();
      val.textContent = `${v}${o.suffix ?? ''}`;
      dec.disabled = v <= o.min();
      inc.disabled = v >= o.max();
    },
  };
}

export interface ButtonOpts {
  label: string;
  onClick: () => void;
  cls?: string;
  title?: string;
  key?: string;
  icon?: string;
}

export function button(o: ButtonOpts): HTMLButtonElement {
  const b = h(
    'button',
    { class: `btn ${o.cls ?? ''}`, type: 'button', title: o.title, onClick: () => o.onClick() },
    o.icon ? h('span', { class: 'btn-icon', html: o.icon }) : null,
    h('span', { class: 'btn-label' }, o.label),
    o.key ? kbd(o.key) : null,
  );
  return b;
}

export function row(label: string, ...parts: (Control | HTMLElement)[]): Control {
  const ctrls = parts.map((p) => (p instanceof HTMLElement ? ctl(p) : p));
  const el = h('div', { class: 'row' }, h('span', { class: 'row-label' }, label), h('div', { class: 'row-ctl' }, ...ctrls.map((c) => c.el)));
  return group(el, ctrls);
}

export function visibleIf(c: Control, cond: () => boolean): Control {
  return group(c.el, [c], cond);
}

const COLLAPSE_KEY = 'two-rects:collapsed';

function readCollapsed(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(COLLAPSE_KEY) ?? '{}');
  } catch {
    return {};
  }
}

export function section(title: string, items: Control[], opts: { id: string; extra?: HTMLElement }): Control {
  const collapsed = readCollapsed();
  const body = h('div', { class: 'section-body' }, ...items.map((i) => i.el));
  const head = h(
    'button',
    {
      class: 'section-head',
      type: 'button',
      onClick: () => {
        el.classList.toggle('collapsed');
        const state = readCollapsed();
        state[opts.id] = el.classList.contains('collapsed');
        try {
          localStorage.setItem(COLLAPSE_KEY, JSON.stringify(state));
        } catch {
          /* приватный режим — просто не запоминаем */
        }
      },
    },
    h('span', null, title),
    h('span', { class: 'section-chevron', html: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4.5 6.5 8 10l3.5-3.5"/></svg>' }),
  );
  const el = h('section', { class: `section${collapsed[opts.id] ? ' collapsed' : ''}` }, h('div', { class: 'section-top' }, head, opts.extra ?? null), body);
  return group(el, items);
}
