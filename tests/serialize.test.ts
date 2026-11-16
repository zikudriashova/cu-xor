import { describe, expect, it } from 'vitest';
import { defaultState } from '../src/state/defaults';
import { History } from '../src/state/history';
import { stateFromHash, stateFromJSON, stateToHash, stateToJSON } from '../src/state/serialize';

describe('serialize', () => {
  it('URL hash: туда и обратно без потерь', () => {
    const s = defaultState();
    s.doc.n = 16;
    s.doc.format = '2:3';
    s.doc.margin = 1;
    s.doc.mode = 'intersect';
    s.doc.seed = 'K3F9Q2';
    s.doc.a.opacity = 0.5;
    s.prefs.anim.easing = 'back-out';
    s.prefs.locks.b = true;
    s.prefs.autoplayHold = 0.25;
    s.prefs.video = { source: 'history', count: 9, seed: 'ABC', loop: false, lengthMode: 'fixed', length: 12.5, format: 'webm', size: 720, fps: 30 };
    const back = stateFromHash('#' + stateToHash(s));
    expect(back).toEqual(s);
  });

  it('JSON: туда и обратно', () => {
    const s = defaultState();
    s.doc.bg = '#112233';
    expect(stateFromJSON(stateToJSON(s))).toEqual(s);
  });

  it('мусор во входных данных заменяется значениями по умолчанию', () => {
    const s = stateFromJSON(JSON.stringify({ doc: { n: 7, format: 'x', bg: 'red', a: { x: 'q' } } }));
    expect(s.doc.n).toBe(8);
    expect(s.doc.format).toBe('1:1');
    expect(s.doc.bg).toBe('#000000');
  });

  it('пустой hash → null', () => expect(stateFromHash('')).toBeNull());

  it('неполная ссылка: отсутствующие параметры берутся по умолчанию', () => {
    const s = stateFromHash('#a=0,0,3,4,EFEFED,1&b=2,2,6,4,EFEFED,1')!;
    const d = defaultState();
    expect(s.prefs.anim).toEqual(d.prefs.anim);
    expect(s.prefs.autoplayHold).toBe(d.prefs.autoplayHold);
    expect(s.prefs.video).toEqual(d.prefs.video);
    expect(s.doc.minSide).toBe(d.doc.minSide);
  });
});

describe('history', () => {
  it('хранит последние 20 состояний, undo/redo', () => {
    const h = new History<number>(20);
    h.reset(0, 'start');
    for (let i = 1; i <= 30; i++) h.push(i, `s${i}`);
    expect(h.entries).toHaveLength(20);
    expect(h.undo()).toBe(29);
    expect(h.redo()).toBe(30);
    expect(h.redo()).toBeNull();
  });
  it('новая правка после undo отрезает redo', () => {
    const h = new History<number>(20);
    h.reset(0, 'start');
    h.push(1, 'a');
    h.push(2, 'b');
    h.undo();
    h.push(5, 'c');
    expect(h.entries.map((e) => e.state)).toEqual([0, 1, 5]);
    expect(h.canRedo).toBe(false);
  });
  it('склейка по ключу', () => {
    const h = new History<number>(20);
    h.reset(0, 'start');
    h.push(1, 'move', 'move-a');
    h.push(2, 'move', 'move-a');
    h.push(3, 'move', 'move-a');
    expect(h.entries).toHaveLength(2);
    expect(h.undo()).toBe(0);
  });
});
