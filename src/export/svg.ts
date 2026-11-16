import { pairOf } from '../core/doc';
import type { Doc } from '../core/types';
import { buildScene, sceneToSVG } from '../render/scene';

export interface SvgExportOpts {
  cell: number;
  transparent: boolean;
}

/** SVG для Figma: фон — отдельный rect (или нет), сетка — группа (только если включена), формы — evenodd-пути. */
export function exportSVG(doc: Doc, opts: SvgExportOpts): string {
  const scene = buildScene(doc, pairOf(doc), { cell: opts.cell, transparent: opts.transparent });
  return sceneToSVG(scene);
}

export function exportFileName(doc: Doc, ext: string): string {
  const base = `two-rects_${doc.n}_${doc.format.replace(':', 'x')}`;
  const tag = doc.seed ? `_${doc.seed}${doc.edited ? '-edit' : ''}` : '';
  return `${base}${tag}.${ext}`;
}
