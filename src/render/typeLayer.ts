import { type Ink, type TypeResult, type TypesetDoc, typeset } from '../core/typeset';
import type { Doc, Pair, TypeOpts } from '../core/types';
import { FONT_FAMILY, fontState, getLogo, typeAssetsVersion } from '../state/typeAssets';

/** Состояние слоя для панели: что видно и почему. */
export type TypeStatus =
  | { state: 'off' }
  | { state: 'loading' }
  | { state: 'nofont' }
  | { state: 'ok'; result: TypeResult & { ok: true } }
  | { state: 'fail'; reason: string };

let ctx: CanvasRenderingContext2D | null = null;
const inkCache = new Map<string, Ink>();
let inkVersion = -1;

/** Реальные границы строки в загруженном шрифте (браузер). */
function measure(text: string, size: number): Ink {
  if (inkVersion !== typeAssetsVersion()) {
    inkCache.clear();
    inkVersion = typeAssetsVersion();
  }
  const key = `${size}|${text}`;
  const hit = inkCache.get(key);
  if (hit) return hit;
  ctx ??= document.createElement('canvas').getContext('2d');
  if (!ctx) return { left: 0, right: 0, ascent: 0, descent: 0 };
  ctx.font = `${size}px "${FONT_FAMILY}"`;
  const m = ctx.measureText(text);
  const ink = { left: m.actualBoundingBoxLeft, right: m.actualBoundingBoxRight, ascent: m.actualBoundingBoxAscent, descent: m.actualBoundingBoxDescent };
  inkCache.set(key, ink);
  return ink;
}

function layout(doc: TypesetDoc, pair: Pair, t: TypeOpts): TypeResult {
  const logo = getLogo();
  const size = t.sizes[doc.format];
  return typeset(
    doc,
    pair,
    {
      title: t.title,
      info: t.info,
      titleSize: size,
      infoSize: Math.round(size * t.infoRatio * 100) / 100,
      pad: t.pad,
      minPad: t.minPad,
      logo: t.logo && logo ? { aspect: logo.aspect, corner: t.corner } : null,
    },
    measure,
  );
}

let memo: { key: string; status: TypeStatus } | null = null;

/** Раскладка типографики для композиции в покое. Кэшируется: на холсте вызывается на каждом кадре. */
export function typeStatus(doc: Doc, pair: Pair, t: TypeOpts): TypeStatus {
  if (!t.show) return { state: 'off' };
  const f = fontState();
  if (f.state === 'loading') return { state: 'loading' };
  if (f.state === 'none') return { state: 'nofont' };
  const key = JSON.stringify([doc.n, doc.format, doc.margin, doc.mode, doc.top, pair, t, typeAssetsVersion()]);
  if (memo?.key === key) return memo.status;
  const result = layout(doc, pair, t);
  const status: TypeStatus = result.ok ? { state: 'ok', result } : { state: 'fail', reason: result.reason };
  memo = { key, status };
  return status;
}

/** Готовый к рисованию слой (или null, если типографика выключена или не помещается). */
export function typeResult(doc: Doc, pair: Pair, t: TypeOpts): (TypeResult & { ok: true }) | null {
  const s = typeStatus(doc, pair, t);
  return s.state === 'ok' ? s.result : null;
}

/** Фильтр «помещается ли типографика» включён и может работать (шрифт загружен). */
function fitActive(t: TypeOpts): boolean {
  const f = fontState().state;
  return t.show && t.fit && (f === 'local' || f === 'file');
}

/**
 * Фильтр для генератора: пропускает только композиции, где встают заголовок, подпись и лого.
 * undefined — фильтр выключен (или шрифта нет, и мерить нечем).
 */
export function fitFilter(doc: Doc, t: TypeOpts): ((pair: Pair) => boolean) | undefined {
  if (!fitActive(t)) return undefined;
  const d: TypesetDoc = { n: doc.n, format: doc.format, margin: doc.margin, mode: doc.mode, top: doc.top };
  const opts = structuredClone(t);
  return (pair) => layout(d, pair, opts).ok;
}

/** Всё, от чего зависит фильтр: если ключ сменился, сгенерированные наборы надо пересобрать. */
export function fitKey(doc: Doc, t: TypeOpts): string | null {
  if (!fitActive(t)) return null;
  return JSON.stringify([doc.mode, doc.top, t.title, t.info, t.sizes[doc.format], t.infoRatio, t.pad, t.minPad, t.logo, t.corner, typeAssetsVersion()]);
}
