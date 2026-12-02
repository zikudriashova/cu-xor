import { REFERENCE_SIGNS } from '../core/presets';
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
};

export function defaultState(): AppState {
  return { doc: structuredClone(DEFAULT_DOC), prefs: structuredClone(DEFAULT_PREFS) };
}
