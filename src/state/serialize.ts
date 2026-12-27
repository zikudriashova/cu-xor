import { FORMAT_ORDER } from '../core/grid';
import type { AppState, Doc, EasingId, FormatId, ImageFit, LogoCorner, Margin, Mode, Module, Prefs, Sequence, Shape, TypeOpts, VideoFormat, VideoSource } from '../core/types';
import { DEFAULT_DOC, DEFAULT_PREFS } from './defaults';

const VERSION = 1;

// ---------- безопасный разбор ----------

export function parseHex(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  let s = v.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(s)) s = s.replace(/./g, (c) => c + c);
  return /^[0-9a-f]{6}$/i.test(s) ? `#${s.toUpperCase()}` : null;
}

const color = (v: unknown, fb: string) => parseHex(v) ?? fb;
const num = (v: unknown, lo: number, hi: number, fb: number) => {
  // Пустая строка = «нет значения» (неполная или старая ссылка) → значение по умолчанию, а не 0.
  const n = typeof v === 'string' ? (v.trim() === '' ? NaN : Number(v)) : v;
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fb;
};
const int = (v: unknown, lo: number, hi: number, fb: number) => Math.round(num(v, lo, hi, fb));
const oneOf = <T>(v: unknown, list: readonly T[], fb: T): T => (list.includes(v as T) ? (v as T) : fb);
const bool = (v: unknown, fb: boolean) => (typeof v === 'boolean' ? v : v === '1' ? true : v === '0' ? false : fb);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const assetId = (v: unknown): string => (typeof v === 'string' && /^[a-z0-9]{1,24}$/.test(v) ? v : '');
const FITS: readonly ImageFit[] = ['cover', 'window'];

const MODULES: readonly Module[] = [8, 12, 16, 24];
const MARGINS: readonly Margin[] = [0, 1, 2];
const MODES: readonly Mode[] = ['exclude', 'overlay', 'intersect'];
const EASINGS: readonly EasingId[] = ['linear', 'ease-in-out', 'expo-out', 'back-out'];
const SEQS: readonly Sequence[] = ['together', 'move-resize'];
const CORNERS: readonly LogoCorner[] = ['auto', 'tl', 'tr', 'bl', 'br'];
const text = (v: unknown, fb: string, max = 300) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').slice(0, max) : fb);

function sanitizeType(raw: unknown): TypeOpts {
  const o = obj(raw);
  const d = DEFAULT_PREFS.type;
  const sz = obj(o.sizes);
  const sizes = {} as TypeOpts['sizes'];
  for (const f of FORMAT_ORDER) sizes[f] = num(sz[f], 8, 1000, d.sizes[f]);
  return {
    show: bool(o.show, d.show),
    title: text(o.title, d.title),
    info: text(o.info, d.info),
    sizes,
    infoRatio: num(o.infoRatio, 0.1, 2, d.infoRatio),
    color: color(o.color, d.color),
    pad: num(o.pad, 0, 400, d.pad),
    minPad: num(o.minPad, 0, 400, d.minPad),
    logo: bool(o.logo, d.logo),
    corner: oneOf(o.corner as LogoCorner, CORNERS, d.corner),
    fit: bool(o.fit, d.fit),
  };
}

function sanitizeShape(raw: unknown, fb: Shape): Shape {
  const o = obj(raw);
  return {
    x: int(o.x, -999, 999, fb.x),
    y: int(o.y, -999, 999, fb.y),
    w: int(o.w, 1, 999, fb.w),
    h: int(o.h, 1, 999, fb.h),
    color: color(o.color, fb.color),
    opacity: num(o.opacity, 0, 1, fb.opacity),
    image: assetId(o.image),
    fit: oneOf(o.fit as ImageFit, FITS, fb.fit),
  };
}

export function sanitizeDoc(raw: unknown): Doc {
  const o = obj(raw);
  const d = DEFAULT_DOC;
  const g = obj(o.grid);
  return {
    n: oneOf(Number(o.n) as Module, MODULES, d.n),
    format: oneOf(o.format as FormatId, FORMAT_ORDER, d.format),
    margin: oneOf(Number(o.margin) as Margin, MARGINS, d.margin),
    minSide: int(o.minSide, 1, 32, d.minSide),
    allowNesting: bool(o.allowNesting, d.allowNesting),
    mode: oneOf(o.mode as Mode, MODES, d.mode),
    top: oneOf(o.top as 'a' | 'b', ['a', 'b'] as const, d.top),
    seed: typeof o.seed === 'string' ? o.seed.slice(0, 16) : d.seed,
    edited: bool(o.edited, d.edited),
    a: sanitizeShape(o.a, d.a),
    b: sanitizeShape(o.b, d.b),
    bg: color(o.bg, d.bg),
    ic: color(o.ic, d.ic),
    icImage: assetId(o.icImage),
    icFit: oneOf(o.icFit as ImageFit, FITS, d.icFit),
    grid: {
      show: bool(g.show, d.grid.show),
      color: color(g.color, d.grid.color),
      opacity: num(g.opacity, 0, 1, d.grid.opacity),
      above: bool(g.above, d.grid.above),
    },
  };
}

export function sanitizePrefs(raw: unknown): Prefs {
  const o = obj(raw);
  const p = DEFAULT_PREFS;
  const an = obj(o.anim);
  const ex = obj(o.exportOpts);
  const lk = obj(o.locks);
  const vd = obj(o.video);
  return {
    strict: bool(o.strict, p.strict),
    showMargin: bool(o.showMargin, p.showMargin),
    locks: { a: bool(lk.a, false), b: bool(lk.b, false) },
    anim: {
      duration: int(an.duration, 150, 2000, p.anim.duration),
      easing: oneOf(an.easing as EasingId, EASINGS, p.anim.easing),
      stepped: bool(an.stepped, p.anim.stepped),
      delayB: int(an.delayB, 0, 500, p.anim.delayB),
      sequence: oneOf(an.sequence as Sequence, SEQS, p.anim.sequence),
    },
    autoplayHold: num(o.autoplayHold, 0, 10, p.autoplayHold),
    variants: oneOf(Number(o.variants) as 3 | 4, [3, 4] as const, p.variants),
    exportOpts: {
      transparent: bool(ex.transparent, p.exportOpts.transparent),
      scale: oneOf(Number(ex.scale) as 1 | 2 | 4, [1, 2, 4] as const, p.exportOpts.scale),
      cell: int(ex.cell, 4, 400, p.exportOpts.cell),
    },
    video: {
      source: oneOf(vd.source as VideoSource, ['generate', 'history'] as const, p.video.source),
      count: int(vd.count, 2, 30, p.video.count),
      seed: typeof vd.seed === 'string' && vd.seed ? vd.seed.slice(0, 16) : p.video.seed,
      loop: bool(vd.loop, p.video.loop),
      lengthMode: oneOf(vd.lengthMode as 'auto' | 'fixed', ['auto', 'fixed'] as const, p.video.lengthMode),
      length: num(vd.length, 1, 120, p.video.length),
      format: oneOf(vd.format as VideoFormat, ['mp4', 'webm'] as const, p.video.format),
      size: oneOf(Number(vd.size) as 720 | 1080 | 1440, [720, 1080, 1440] as const, p.video.size),
      fps: oneOf(Number(vd.fps) as 30 | 60, [30, 60] as const, p.video.fps),
    },
    type: sanitizeType(o.type),
  };
}

// ---------- JSON-пресет ----------

export type AssetMap = Record<string, { dataUrl: string; name?: string }>;

export function stateToJSON(s: AppState, assets: AssetMap = {}): string {
  const payload: Record<string, unknown> = { app: 'two-rects', version: VERSION, doc: s.doc, prefs: s.prefs };
  if (Object.keys(assets).length) payload.assets = assets;
  return JSON.stringify(payload, null, 2);
}

export function stateFromJSON(text: string): AppState & { assets: AssetMap } {
  const raw = obj(JSON.parse(text));
  if (!raw.doc) throw new Error('В файле нет поля doc');
  const assets: AssetMap = {};
  for (const [id, v] of Object.entries(obj(raw.assets))) {
    const a = obj(v);
    if (typeof a.dataUrl === 'string' && a.dataUrl.startsWith('data:image/')) {
      assets[id] = { dataUrl: a.dataUrl, name: typeof a.name === 'string' ? a.name : undefined };
    }
  }
  return { doc: sanitizeDoc(raw.doc), prefs: sanitizePrefs(raw.prefs), assets };
}

// ---------- URL hash (читаемый) ----------

const hex = (c: string) => c.replace('#', '');
const b01 = (b: boolean) => (b ? '1' : '0');
const n3 = (n: number) => String(Math.round(n * 1000) / 1000);

export function stateToHash(s: AppState): string {
  const { doc: d, prefs: p } = s;
  const shape = (sh: Shape) => [sh.x, sh.y, sh.w, sh.h, hex(sh.color), n3(sh.opacity), sh.image, sh.fit].join(',');
  const pairs: [string, string][] = [
    ['v', String(VERSION)],
    ['n', String(d.n)],
    ['f', d.format],
    ['m', String(d.margin)],
    ['min', String(d.minSide)],
    ['nest', b01(d.allowNesting)],
    ['mode', d.mode],
    ['top', d.top],
    ['seed', d.seed],
    ['ed', b01(d.edited)],
    ['a', shape(d.a)],
    ['b', shape(d.b)],
    ['bg', hex(d.bg)],
    ['ic', hex(d.ic)],
    ['img', [d.icImage, d.icFit].join(',')],
    ['grid', [b01(d.grid.show), hex(d.grid.color), n3(d.grid.opacity), b01(d.grid.above)].join(',')],
    ['strict', b01(p.strict)],
    ['mg', b01(p.showMargin)],
    ['lock', b01(p.locks.a) + b01(p.locks.b)],
    ['anim', [p.anim.duration, p.anim.easing, b01(p.anim.stepped), p.anim.delayB, p.anim.sequence].join(',')],
    ['auto', n3(p.autoplayHold)],
    ['var', String(p.variants)],
    ['exp', [b01(p.exportOpts.transparent), p.exportOpts.scale, p.exportOpts.cell].join(',')],
    ['vid', [p.video.source, p.video.count, b01(p.video.loop), p.video.format, p.video.size, p.video.fps, p.video.lengthMode, n3(p.video.length), p.video.seed].join(',')],
    ['tx', [b01(p.type.show), hex(p.type.color), n3(p.type.pad), n3(p.type.minPad), b01(p.type.logo), p.type.corner, n3(p.type.infoRatio), b01(p.type.fit)].join(',')],
    ['tsz', FORMAT_ORDER.map((f) => n3(p.type.sizes[f])).join(',')],
    ['tt', p.type.title],
    ['ti', p.type.info],
  ];
  return pairs
    .map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%2C/gi, ',').replace(/%3A/gi, ':')}`)
    .join('&');
}

export function stateFromHash(hash: string): AppState | null {
  const h = hash.replace(/^#/, '');
  if (!h) return null;
  const q = new URLSearchParams(h);
  if (!q.has('a') || !q.has('b')) return null;
  const list = (k: string) => (q.get(k) ?? '').split(',');
  const shape = (k: string) => {
    const [x, y, w, hh, c, o, image, fit] = list(k);
    return { x, y, w, h: hh, color: c, opacity: o, image, fit };
  };
  const [gs, gc, go, ga] = list('grid');
  const [imgId, imgFit] = list('img');
  const [ad, ae, as, adl, aq] = list('anim');
  const [et, es, ec] = list('exp');
  const [vs, vc, vl, vf, vz, vr, vm, vlen, vseed] = list('vid');
  const [ts, tc, tp, tm, tl, tco, tr, tf] = list('tx');
  const tsz = list('tsz');
  const lock = q.get('lock') ?? '00';
  const doc = sanitizeDoc({
    n: q.get('n'),
    format: q.get('f'),
    margin: q.get('m'),
    minSide: q.get('min'),
    allowNesting: q.get('nest'),
    mode: q.get('mode'),
    top: q.get('top'),
    seed: q.get('seed') ?? '',
    edited: q.get('ed'),
    a: shape('a'),
    b: shape('b'),
    bg: q.get('bg'),
    ic: q.get('ic'),
    icImage: imgId,
    icFit: imgFit,
    grid: { show: gs, color: gc, opacity: go, above: ga },
  });
  const prefs = sanitizePrefs({
    strict: q.get('strict'),
    showMargin: q.get('mg'),
    locks: { a: lock[0], b: lock[1] },
    anim: { duration: ad, easing: ae, stepped: as, delayB: adl, sequence: aq },
    autoplayHold: q.get('auto'),
    variants: q.get('var'),
    exportOpts: { transparent: et, scale: es, cell: ec },
    video: { source: vs, count: vc, seed: vseed, loop: vl, lengthMode: vm, length: vlen, format: vf, size: vz, fps: vr },
    type: {
      show: ts,
      color: tc,
      pad: tp,
      minPad: tm,
      logo: tl,
      corner: tco,
      infoRatio: tr,
      fit: tf,
      sizes: Object.fromEntries(FORMAT_ORDER.map((f, i) => [f, tsz[i]])),
      title: q.get('tt') ?? undefined,
      info: q.get('ti') ?? undefined,
    },
  });
  return { doc, prefs };
}
