import type { App } from '../app';
import type { HelpOverlay } from './help';
import type { VariantsOverlay } from './variants';

interface HotkeyDeps {
  app: App;
  variants: VariantsOverlay;
  help: HelpOverlay;
  copySVG: () => void;
}

const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'range', 'color']);

function isTyping(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
  return t.tagName === 'INPUT' && !NON_TEXT_INPUTS.has((t as HTMLInputElement).type);
}

/** Клавиши по event.code — работают в любой раскладке (в т.ч. русской). */
export function installHotkeys({ app, variants, help, copySVG }: HotkeyDeps): void {
  window.addEventListener('keydown', (e) => {
    const t = e.target;
    if (isTyping(t)) {
      if (e.key === 'Escape') (t as HTMLElement).blur();
      return;
    }
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.code === 'KeyZ') {
      e.preventDefault();
      if (e.shiftKey) app.redo();
      else app.undo();
      return;
    }
    if (mod && e.code === 'KeyY') {
      e.preventDefault();
      app.redo();
      return;
    }
    if (mod || e.altKey) return;

    // «?» — и по физической клавише (/), и по символу (в русской раскладке это Shift+7).
    if (e.key === '?' || e.code === 'Slash') {
      e.preventDefault();
      help.toggle();
      return;
    }

    const isRange = t instanceof HTMLInputElement && t.type === 'range';
    const arrows: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    if (e.code in arrows) {
      if (isRange || variants.open) return;
      e.preventDefault();
      const [dx, dy] = arrows[e.code];
      app.nudge(dx, dy, e.shiftKey);
      return;
    }

    switch (e.code) {
      case 'Space':
        e.preventDefault();
        if (variants.open) variants.refresh();
        else app.generate();
        break;
      case 'KeyM':
        app.mutate();
        break;
      case 'KeyG':
        variants.toggle();
        break;
      case 'KeyP':
        app.toggleAutoplay();
        break;
      case 'KeyV':
        app.toggleLoop();
        break;
      case 'BracketLeft':
        app.nudgeAutoplayHold(-0.1);
        break;
      case 'BracketRight':
        app.nudgeAutoplayHold(0.1);
        break;
      case 'Tab': {
        // Перехватываем только когда фокус не в панели — иначе Tab ходит по контролам.
        if (t instanceof HTMLElement && t !== document.body && !t.classList.contains('canvas')) return;
        e.preventDefault();
        app.select(app.selected === 'a' ? 'b' : 'a');
        break;
      }
      case 'Digit1':
        app.select('a');
        break;
      case 'Digit2':
        app.select('b');
        break;
      case 'KeyL':
        if (app.selected) app.toggleLock(app.selected);
        else app.toast('Выберите форму, чтобы заблокировать');
        break;
      case 'KeyX':
        app.swapColors();
        break;
      case 'KeyE':
        app.setDoc((d) => (d.mode = 'exclude'), 'Режим Exclude');
        break;
      case 'KeyO':
        app.setDoc((d) => (d.mode = 'overlay'), 'Режим Overlay');
        break;
      case 'KeyI':
        app.setDoc((d) => (d.mode = 'intersect'), 'Режим Intersect');
        break;
      case 'KeyR':
        app.swapLayers();
        break;
      case 'KeyH':
        app.setDoc((d) => (d.grid.show = !d.grid.show), 'Сетка');
        break;
      case 'KeyC':
        copySVG();
        break;
      case 'Escape':
        if (help.open) help.hide();
        else if (variants.open) variants.hide();
        else if (app.playing) app.stopLoop();
        else app.select(null);
        break;
      default:
        return;
    }
  });
}
