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
    const back = stateFromJSON(stateToJSON(s));
    expect({ doc: back.doc, prefs: back.prefs }).toEqual(s);
    expect(back.assets).toEqual({});
  });

  it('JSON: картинка пересечения едет внутри пресета', () => {
    const s = defaultState();
    s.doc.mode = 'intersect';
    s.doc.icImage = 'abc123';
    s.doc.icFit = 'window';
    const assets = { abc123: { dataUrl: 'data:image/png;base64,AAAA', name: 'photo.png' } };
    const back = stateFromJSON(stateToJSON(s, assets));
    expect(back.doc.icImage).toBe('abc123');
    expect(back.doc.icFit).toBe('window');
    expect(back.assets).toEqual(assets);
  });

  it('JSON: чужие данные вместо картинки отбрасываются', () => {
    const back = stateFromJSON(JSON.stringify({ doc: { icImage: '../../x' }, assets: { x: { dataUrl: 'javascript:alert(1)' } } }));
    expect(back.doc.icImage).toBe('');
    expect(back.assets).toEqual({});
  });

  it('URL hash: картинки форм A и B сохраняются; старые ссылки без них — только цвет', () => {
    const s = defaultState();
    s.doc.a.image = 'aa1';
    s.doc.a.fit = 'window';
    s.doc.b.image = 'bb2';
    const back = stateFromHash('#' + stateToHash(s))!;
    expect([back.doc.a.image, back.doc.a.fit, back.doc.b.image, back.doc.b.fit]).toEqual(['aa1', 'window', 'bb2', 'cover']);
    const old = stateFromHash('#a=0,0,3,4,EFEFED,1&b=2,2,6,4,EFEFED,1')!;
    expect([old.doc.a.image, old.doc.a.fit]).toEqual(['', 'cover']);
  });

  it('URL hash: id и режим картинки сохраняются', () => {
    const s = defaultState();
    s.doc.icImage = 'k9x2';
    s.doc.icFit = 'window';
    const back = stateFromHash('#' + stateToHash(s))!;
    expect(back.doc.icImage).toBe('k9x2');
    expect(back.doc.icFit).toBe('window');
  });

  it('мусор во входных данных заменяется значениями по умолчанию', () => {
    const s = stateFromJSON(JSON.stringify({ doc: { n: 7, format: 'x', bg: 'red', a: { x: 'q' } } }));
    expect(s.doc.n).toBe(8);
    expect(s.doc.format).toBe('1:1');
    expect(s.doc.bg).toBe('#000000');
  });

  it('пустой hash → null', () => expect(stateFromHash('')).toBeNull());

  it('URL hash: типографика — тексты с переводами строк, кегли по форматам, лого', () => {
    const st = defaultState();
    st.prefs.type = {
      ...st.prefs.type,
      show: true,
      title: 'Заголовок, с запятой & знаками',
      info: 'Место\n25.12 15:00',
      sizes: { ...st.prefs.type.sizes, '2:1': 200, '1:2': 150 },
      color: '#FF0000',
      pad: 30,
      minPad: 10,
      logo: false,
      corner: 'bl',
      fit: false,
    };
    const back = stateFromHash(stateToHash(st))!;
    expect(back.prefs.type).toEqual(st.prefs.type);
  });

  it('старая ссылка без типографики — типографика выключена, тексты по умолчанию', () => {
    const st = defaultState();
    const hash = stateToHash(st).split('&').filter((kv) => !/^(tx|tsz|tt|ti)=/.test(kv)).join('&');
    expect(stateFromHash(hash)!.prefs.type).toEqual(defaultState().prefs.type);
  });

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
