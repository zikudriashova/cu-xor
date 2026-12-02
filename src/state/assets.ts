import { hashString } from '../core/rng';

/**
 * Хранилище загруженных изображений. В документе — только короткий id,
 * поэтому история, URL и сравнения состояний остаются лёгкими.
 *
 * - dataUrl — для экспорта SVG и JSON-пресета (самодостаточный файл);
 * - url     — короткий blob:-адрес для холста и превью (не тащим мегабайты в innerHTML);
 * - image   — декодированная картинка для canvas (PNG, видео).
 * Копия хранится в IndexedDB этого браузера: после перезагрузки страницы картинка возвращается.
 */
export interface ImageAsset {
  id: string;
  dataUrl: string;
  url: string;
  width: number;
  height: number;
  image: HTMLImageElement;
  name: string;
}

const MAX_SIDE = 3000;
const assets = new Map<string, ImageAsset>();
const listeners = new Set<() => void>();
const pending = new Map<string, Promise<ImageAsset | undefined>>();

export const getAsset = (id: string): ImageAsset | undefined => (id ? assets.get(id) : undefined);

export const assetSize = (id: string): { width: number; height: number } | undefined => getAsset(id);

export function onAssetsChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('Не удалось прочитать файл'));
    r.readAsDataURL(file);
  });
}

async function decode(src: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = src;
  try {
    await img.decode();
  } catch {
    throw new Error('Браузер не смог открыть это изображение');
  }
  if (!img.naturalWidth || !img.naturalHeight) throw new Error('У изображения нет размеров');
  return img;
}

/** Перекодирование: огромные фото уменьшаются до 3000 px, экзотические форматы → PNG (Figma их поймёт). */
function reencode(img: HTMLImageElement, type: string): string {
  const s = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * s));
  c.height = Math.max(1, Math.round(img.naturalHeight * s));
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return type === 'image/jpeg' ? c.toDataURL('image/jpeg', 0.92) : c.toDataURL('image/png');
}

async function register(dataUrl: string, name: string, persist: boolean): Promise<ImageAsset> {
  const id = `${hashString(dataUrl).toString(36)}${(dataUrl.length % 1296).toString(36)}`;
  const existing = assets.get(id);
  if (existing) return existing;
  const blob = await (await fetch(dataUrl)).blob();
  const url = URL.createObjectURL(blob);
  const image = await decode(url);
  const asset: ImageAsset = { id, dataUrl, url, width: image.naturalWidth, height: image.naturalHeight, image, name };
  assets.set(id, asset);
  if (persist) void idbPut(id, dataUrl, name);
  listeners.forEach((fn) => fn());
  return asset;
}

export async function addImageFile(file: File): Promise<ImageAsset> {
  if (!file.type.startsWith('image/')) throw new Error('Это не изображение');
  const original = await readAsDataUrl(file);
  const probe = await decode(original);
  const keep = (file.type === 'image/png' || file.type === 'image/jpeg') && Math.max(probe.naturalWidth, probe.naturalHeight) <= MAX_SIDE;
  const dataUrl = keep ? original : reencode(probe, file.type);
  return register(dataUrl, file.name, true);
}

/** Из JSON-пресета. */
export async function addImageDataUrls(map: Record<string, { dataUrl: string; name?: string }>): Promise<void> {
  await Promise.all(Object.values(map).map((a) => register(a.dataUrl, a.name ?? 'image', true).catch(() => undefined)));
}

/** Для JSON-пресета: картинки, на которые ссылается документ. */
export function exportAssets(ids: string[]): Record<string, { dataUrl: string; name: string }> {
  const out: Record<string, { dataUrl: string; name: string }> = {};
  for (const id of ids) {
    const a = getAsset(id);
    if (a) out[id] = { dataUrl: a.dataUrl, name: a.name };
  }
  return out;
}

/** Вернуть картинку после перезагрузки страницы из IndexedDB. undefined — на этом устройстве её нет. */
export function ensureAsset(id: string): Promise<ImageAsset | undefined> {
  if (!id) return Promise.resolve(undefined);
  const have = assets.get(id);
  if (have) return Promise.resolve(have);
  let p = pending.get(id);
  if (!p) {
    p = idbGet(id).then((rec) => (rec ? register(rec.dataUrl, rec.name, false).catch(() => undefined) : undefined));
    pending.set(id, p);
  }
  return p;
}

// ---------- IndexedDB (тихо игнорирует ошибки: приватный режим и т.п.) ----------

const DB = 'two-rects';
const STORE = 'images';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(id: string, dataUrl: string, name: string): Promise<void> {
  try {
    const db = await openDb();
    db.transaction(STORE, 'readwrite').objectStore(STORE).put({ dataUrl, name }, id);
  } catch {
    /* без IndexedDB картинка живёт до перезагрузки */
  }
}

async function idbGet(id: string): Promise<{ dataUrl: string; name: string } | undefined> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(id);
      req.onsuccess = () => resolve(req.result as { dataUrl: string; name: string } | undefined);
      req.onerror = () => resolve(undefined);
    });
  } catch {
    return undefined;
  }
}
