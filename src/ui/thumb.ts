import { pairOf } from '../core/doc';
import { makeGrid } from '../core/grid';
import type { Doc } from '../core/types';
import { buildScene, sceneToSVG } from '../render/scene';

/** Превью документа как SVG-строка, вписанная в maxW × maxH. */
export function thumbSVG(doc: Doc, maxW: number, maxH: number, opts: { grid?: boolean; gridOpacity?: number } = {}): string {
  const g = makeGrid(doc);
  const cell = Math.min(maxW / g.cols, maxH / g.rows);
  const scene = buildScene(doc, pairOf(doc), {
    cell,
    grid: opts.grid ?? false,
    gridOpacity: opts.gridOpacity,
    gridWidth: 1,
  });
  return sceneToSVG(scene).replace('<svg ', '<svg class="thumb-svg" ');
}
