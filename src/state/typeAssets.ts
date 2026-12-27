/**
 * Шрифт и лого для типографики. Сами файлы не попадают ни в репозиторий, ни в ссылку, ни в JSON-пресет:
 * шрифт берётся из системы (если установлен) или из загруженного файла, лого — из загруженного SVG.
 * Загруженное хранится в браузере (IndexedDB) и переживает перезагрузку.
 */

/** Имя, под которым шрифт зарегистрирован на странице (холст, PNG, видео). */
export const FONT_FAMILY = 'CU Type';
/** Имя шрифта в экспортированном SVG — так он называется в системе и в Figma. */
export const SVG_FONT_FAMILY = 'CU Serif Condensed';
const LOCAL_NAMES = ['CUSerif-Condensed', 'CU Serif Condensed', 'UC Serif Condensed'];

export type FontState = { state: 'loading' } | { state: 'local' } | { state: 'file'; name: string } | { state: 'none' };

export interface LogoAsset {
  name: string;
  svg: string;
  /** blob: для <image> на холсте. */
  url: string;
  image: HTMLImageElement;
  /** viewBox исходного SVG и его содержимое (с переименованными id) — для вставки в экспорт векторами. */
  viewBox: [number, number, number, number];
  inner: string;
  aspect: number;
}

let font: FontState = { state: 'loading' };
let face: FontFace | null = null;
let logo: LogoAsset | null = null;
let version = 0;
const listeners = new Set<() => void>();

export const fontState = (): FontState => font;
export const getLogo = (): LogoAsset | null => logo;
/** Меняется при каждой смене шрифта или лого — ключ для кэшей измерений и раскладки. */
export const typeAssetsVersion = (): number => version;

export function onTypeAssetsChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function changed(): void {
  version++;
  listeners.forEach((fn) => fn());
}

function swapFace(next: FontFace | null): void {
  if (face) document.fonts.delete(face);
  face = next;
  if (face) document.fonts.add(face);
}

async function tryLocal(): Promise<void> {
  const f = new FontFace(FONT_FAMILY, LOCAL_NAMES.map((n) => `local("${n}")`).join(', '));
  try {
    await f.load();
    swapFace(f);
    font = { state: 'local' };
  } catch {
    swapFace(null);
    font = { state: 'none' };
  }
}

async function useFontData(data: ArrayBuffer, name: string): Promise<void> {
  const f = new FontFace(FONT_FAMILY, data);
  await f.load();
  swapFace(f);
  font = { state: 'file', name };
}

const FONT_EXT = /\.(otf|ttf|woff2?)$/i;

export async function setFontFile(file: File): Promise<void> {
  if (!FONT_EXT.test(file.name)) throw new Error('Нужен файл шрифта: OTF, TTF, WOFF или WOFF2');
  const data = await file.arrayBuffer();
  try {
    await useFontData(data, file.name);
  } catch {
    throw new Error('Файл не читается как шрифт');
  }
  await idbPut('font', { data, name: file.name });
  changed();
}

export async function clearFontFile(): Promise<void> {
  await idbDelete('font');
  await tryLocal();
  changed();
}

// ---------- лого ----------

/** Свои id внутри лого (градиенты, маски) не должны совпасть с id остального SVG. */
function prefixIds(markup: string): string {
  return markup
    .replace(/\bid="([^"]+)"/g, 'id="logo-$1"')
    .replace(/url\(#([^)]+)\)/g, 'url(#logo-$1)')
    .replace(/(xlink:href|href)="#([^"]+)"/g, '$1="#logo-$2"');
}

async function useLogo(svg: string, name: string): Promise<LogoAsset> {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const root = doc.documentElement;
  if (root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) throw new Error('Файл не читается как SVG');
  // Лого вставляется в экспортированный SVG как есть — без скриптов и обработчиков событий.
  for (const bad of Array.from(root.querySelectorAll('script, foreignObject'))) bad.remove();
  for (const el of [root, ...Array.from(root.querySelectorAll('*'))]) {
    for (const a of Array.from(el.attributes)) {
      if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) el.removeAttribute(a.name);
    }
  }
  const vb = (root.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
  const w = parseFloat(root.getAttribute('width') ?? '');
  const h = parseFloat(root.getAttribute('height') ?? '');
  const viewBox: [number, number, number, number] =
    vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0 ? [vb[0], vb[1], vb[2], vb[3]] : [0, 0, w || 100, h || 100];
  const ser = new XMLSerializer();
  const inner = prefixIds(
    Array.from(root.childNodes)
      .map((n) => ser.serializeToString(n))
      .join('')
      .replace(/ xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, ''),
  );
  // Для <image> и canvas нужен SVG с явными размерами, иначе браузер берёт 300×150.
  root.setAttribute('width', String(viewBox[2]));
  root.setAttribute('height', String(viewBox[3]));
  const clean = ser.serializeToString(root);
  const url = URL.createObjectURL(new Blob([clean], { type: 'image/svg+xml' }));
  const image = new Image();
  image.src = url;
  await image.decode();
  if (logo) URL.revokeObjectURL(logo.url);
  logo = { name, svg: clean, url, image, viewBox, inner, aspect: viewBox[2] / viewBox[3] };
  return logo;
}

export async function setLogoFile(file: File): Promise<void> {
  if (!/\.svg$/i.test(file.name) && file.type !== 'image/svg+xml') throw new Error('Лого нужно в SVG — экспортируйте его из Figma как SVG');
  const svg = await file.text();
  const a = await useLogo(svg, file.name);
  await idbPut('logo', { svg: a.svg, name: file.name });
  changed();
}

export async function clearLogo(): Promise<void> {
  if (logo) URL.revokeObjectURL(logo.url);
  logo = null;
  await idbDelete('logo');
  changed();
}

/** При старте: загруженный файл шрифта важнее системного; лого — из хранилища. */
export async function initTypeAssets(): Promise<void> {
  const f = await idbGet<{ data: ArrayBuffer; name: string }>('font');
  if (f) {
    try {
      await useFontData(f.data, f.name);
    } catch {
      await tryLocal();
    }
  } else {
    await tryLocal();
  }
  const l = await idbGet<{ svg: string; name: string }>('logo');
  if (l) await useLogo(l.svg, l.name).catch(() => null);
  changed();
}

// ---------- IndexedDB ----------

const DB = 'two-rects-type';
const STORE = 'files';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(key: string, value: unknown): Promise<void> {
  try {
    const db = await openDb();
    db.transaction(STORE, 'readwrite').objectStore(STORE).put(value, key);
  } catch {
    /* без IndexedDB файл живёт до перезагрузки */
  }
}

async function idbDelete(key: string): Promise<void> {
  try {
    const db = await openDb();
    db.transaction(STORE, 'readwrite').objectStore(STORE).delete(key);
  } catch {
    /* нечего удалять */
  }
}

async function idbGet<T>(key: string): Promise<T | undefined> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => resolve(undefined);
    });
  } catch {
    return undefined;
  }
}
