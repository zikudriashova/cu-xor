import { pairOf } from '../core/doc';
import { makeGrid } from '../core/grid';
import type { Doc } from '../core/types';
import { buildScene, sceneToSVG } from '../render/scene';
import { assetSize, getAsset } from '../state/assets';

let thumbSeq = 0;

/** Превью документа как SVG-строка, вписанная в maxW × maxH. */
export function thumbSVG(doc: Doc, maxW: number, maxH: number, opts: { grid?: boolean; gridOpacity?: number } = {}): string {
  const g = makeGrid(doc);
  const cell = Math.min(maxW / g.cols, maxH / g.rows);
  const scene = buildScene(doc, pairOf(doc), {
    cell,
    grid: opts.grid ?? false,
    gridOpacity: opts.gridOpacity,
    gridWidth: 1,
    assetSize,
  });
  // Короткий blob:-адрес вместо мегабайтного data:, и свои id pattern у каждого превью.
  const svg = sceneToSVG(scene, { href: (id) => getAsset(id)?.url, idPrefix: `t${++thumbSeq}-` });
  return svg.replace('<svg ', '<svg class="thumb-svg" ');
}
