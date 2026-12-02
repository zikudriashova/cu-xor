import type { Doc } from '../core/types';
import { buildScene, drawScene } from '../render/scene';
import { pairOf } from '../core/doc';
import { assetSize, getAsset } from '../state/assets';

export interface PngExportOpts {
  cell: number;
  scale: 1 | 2 | 4;
  transparent: boolean;
}

/** PNG рисуется из того же display list, что и SVG, — пиксель в пиксель. */
export function exportPNG(doc: Doc, opts: PngExportOpts): Promise<Blob> {
  const scene = buildScene(doc, pairOf(doc), { cell: opts.cell, transparent: opts.transparent, assetSize });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(scene.width * opts.scale);
  canvas.height = Math.round(scene.height * opts.scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('Canvas 2D недоступен'));
  ctx.scale(opts.scale, opts.scale);
  drawScene(ctx, scene, { image: (id) => getAsset(id)?.image });
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Не удалось собрать PNG'))), 'image/png'),
  );
}
