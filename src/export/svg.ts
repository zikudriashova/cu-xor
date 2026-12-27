import { pairOf } from '../core/doc';
import type { Doc, TypeOpts } from '../core/types';
import { buildScene, sceneToSVG } from '../render/scene';
import { typeResult } from '../render/typeLayer';
import { assetSize, getAsset } from '../state/assets';
import { SVG_FONT_FAMILY, getLogo } from '../state/typeAssets';

export interface SvgExportOpts {
  cell: number;
  transparent: boolean;
  /** Типографика: если включена и помещается — тексты <text> и лого векторами. */
  type?: TypeOpts;
}

/** SVG для Figma: фон — отдельный rect (или нет), сетка — группа (только если включена), формы — evenodd-пути. */
export function exportSVG(doc: Doc, opts: SvgExportOpts): string {
  const pair = pairOf(doc);
  const tr = opts.type ? typeResult(doc, pair, opts.type) : null;
  const scene = buildScene(doc, pair, { cell: opts.cell, transparent: opts.transparent, assetSize, type: tr && opts.type ? { result: tr, color: opts.type.color } : null });
  // Картинка встраивается как data: — файл самодостаточен и открывается в Figma с image fill.
  return sceneToSVG(scene, { href: (id) => getAsset(id)?.dataUrl, fontFamily: SVG_FONT_FAMILY, logo: getLogo });
}

export function exportFileName(doc: Doc, ext: string): string {
  const base = `two-rects_${doc.n}_${doc.format.replace(':', 'x')}`;
  const tag = doc.seed ? `_${doc.seed}${doc.edited ? '-edit' : ''}` : '';
  return `${base}${tag}.${ext}`;
}
