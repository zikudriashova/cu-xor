import { REFERENCE_SIGNS } from '../core/presets';
import { DEFAULT_TITLE_SIZES } from '../core/typeset';
import type { AppState, Doc, Prefs } from '../core/types';

const ref = REFERENCE_SIGNS[0];

export const DEFAULT_DOC: Doc = {
  n: 8,
  format: '1:1',
  margin: 0,
  minSide: 2,
  allowNesting: false,
  mode: 'exclude',
  top: 'b',
  seed: '',
  edited: false,
  a: { ...ref.a, color: '#EFEFED', opacity: 1, image: '', fit: 'cover' },
  b: { ...ref.b, color: '#EFEFED', opacity: 1, image: '', fit: 'cover' },
  bg: '#000000',
  ic: '#FF4A1C',
  icImage: '',
  icFit: 'cover',
  grid: { show: true, color: '#8A8A8A', opacity: 1, above: false },
};

export const DEFAULT_PREFS: Prefs = {
  strict: true,
  showMargin: true,
  locks: { a: false, b: false },
  anim: { duration: 600, easing: 'expo-out', stepped: false, delayB: 0, sequence: 'together' },
  autoplayHold: 0.6,
  variants: 3,
  exportOpts: { transparent: false, scale: 2, cell: 40 },
  video: { source: 'generate', count: 6, seed: 'LOOP', loop: true, lengthMode: 'auto', length: 8, format: 'mp4', size: 1080, fps: 60 },
  type: {
    show: false,
    title: 'День открытых дверей 2027',
    info: 'Центральный Телеграф\n25.12 15:00',
    sizes: { ...DEFAULT_TITLE_SIZES },
    infoRatio: 0.5,
    color: '#1A1A1A',
    pad: 24,
    minPad: 12,
    logo: true,
    corner: 'auto',
    fit: true,
  },
};

export function defaultState(): AppState {
  return { doc: structuredClone(DEFAULT_DOC), prefs: structuredClone(DEFAULT_PREFS) };
}
