/**
 * Экспорт анимации в MP4 / WebM.
 *
 * Кадры рендерятся офлайн, по фиксированному шагу 1/fps: таймлайн петли (render/timeline.ts — тот же,
 * что играет предпросмотр на холсте) → buildScene → drawScene(canvas).
 * Кодирование — WebCodecs через mediabunny. Видео получается с постоянным fps, без рывков и
 * не зависит от загрузки вкладки. Файл с правильной длительностью открывается в AE, Premiere и Figma.
 */
import {
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  QUALITY_VERY_HIGH,
  type VideoCodec,
  WebMOutputFormat,
  canEncodeVideo,
  getFirstEncodableVideoCodec,
} from 'mediabunny';
import { makeGrid } from '../core/grid';
import type { Doc, TypeOpts, VideoFormat } from '../core/types';
import { buildScene, drawScene } from '../render/scene';
import { typeResult } from '../render/typeLayer';
import { assetSize, getAsset } from '../state/assets';
import { FONT_FAMILY, getLogo } from '../state/typeAssets';
import { type Timeline, frameCount, holdAt, pairAt } from '../render/timeline';

/** Размер кадра: целая клетка от короткой стороны, стороны чётные (требование H.264). */
export function videoFrameSize(doc: Doc, shortSide: number): { cell: number; width: number; height: number } {
  const g = makeGrid(doc);
  const cell = Math.max(1, Math.floor(shortSide / Math.min(g.cols, g.rows)));
  const even = (v: number) => v + (v % 2);
  return { cell, width: even(g.cols * cell), height: even(g.rows * cell) };
}

// ---------- кодирование ----------

const CODECS: Record<VideoFormat, VideoCodec[]> = {
  mp4: ['avc', 'hevc', 'av1'],
  webm: ['vp9', 'vp8', 'av1'],
};

/**
 * WebCodecs доступен только в «безопасном» контексте: https, localhost или файл, открытый напрямую (file://).
 * Предпросмотр в мессенджере/почте или data:-страница — не безопасны.
 */
export const NO_VIDEO_HINT =
  typeof window !== 'undefined' && !window.isSecureContext
    ? 'Видео недоступно: откройте файл напрямую в Chrome, Edge или Safari 17+ (не из предпросмотра мессенджера или почты)'
    : 'Браузер не умеет кодировать видео — откройте в Chrome, Edge или Safari 17+';

export async function videoSupport(): Promise<Record<VideoFormat, boolean>> {
  if (typeof VideoEncoder === 'undefined') return { mp4: false, webm: false };
  const [mp4, webm] = await Promise.all([
    canEncodeVideo('avc', { width: 1080, height: 1080 }),
    canEncodeVideo('vp9', { width: 1080, height: 1080 }),
  ]);
  return { mp4, webm };
}

export interface VideoJob {
  doc: Doc;
  timeline: Timeline;
  fps: number;
  format: VideoFormat;
  shortSide: number;
  /** Клетка SVG-экспорта: линия сетки 1px на такую клетку, в видео — пропорционально. */
  gridRefCell: number;
  /** Типографика появляется в паузах между переходами, на время движения скрыта. */
  type?: TypeOpts;
  onProgress?: (p: number) => void;
  signal?: AbortSignal;
}

export interface VideoResult {
  blob: Blob;
  width: number;
  height: number;
  duration: number;
  frames: number;
  codec: VideoCodec;
}

export async function encodeVideo(job: VideoJob): Promise<VideoResult> {
  if (typeof VideoEncoder === 'undefined') throw new Error(NO_VIDEO_HINT);
  const tl = job.timeline;
  const { cell, width, height } = videoFrameSize(job.doc, job.shortSide);
  const codec = await getFirstEncodableVideoCodec(CODECS[job.format], { width, height });
  if (!codec) throw new Error(`${job.format.toUpperCase()} ${width}×${height} не кодируется в этом браузере — попробуйте другой формат или размер`);

  const canvas: OffscreenCanvas | HTMLCanvasElement =
    typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height });
  const ctx = canvas.getContext('2d', { alpha: false }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) throw new Error('Canvas 2D недоступен');

  const output = new Output({
    format: job.format === 'mp4' ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(),
    target: new BufferTarget(),
  });
  const source = new CanvasSource(canvas, { codec, quality: QUALITY_VERY_HIGH, keyFrameInterval: 1 });
  output.addVideoTrack(source, { frameRate: job.fps });
  await output.start();

  const frames = frameCount(tl, job.fps);
  const gridWidth = Math.max(1, Math.round(cell / job.gridRefCell));
  const dt = 1 / job.fps;
  try {
    for (let i = 0; i < frames; i++) {
      if (job.signal?.aborted) throw new DOMException('Экспорт отменён', 'AbortError');
      const t = i * dt * 1000;
      const pair = pairAt(tl, t);
      const tr = job.type && holdAt(tl, t) ? typeResult(job.doc, pair, job.type) : null;
      const type = tr && job.type ? { result: tr, color: job.type.color } : null;
      ctx.fillStyle = job.doc.bg;
      ctx.fillRect(0, 0, width, height);
      drawScene(ctx, buildScene(job.doc, pair, { cell, transparent: false, gridWidth, assetSize, type }), {
        image: (id) => getAsset(id)?.image,
        fontFamily: FONT_FAMILY,
        logo: getLogo()?.image,
      });
      await source.add(i * dt, dt);
      job.onProgress?.((i + 1) / frames);
      // Отдаём управление браузеру, чтобы прогресс перерисовывался.
      if (i % 8 === 7) await new Promise((r) => setTimeout(r, 0));
    }
    await output.finalize();
  } catch (err) {
    await output.cancel().catch(() => {});
    throw err;
  }

  const buffer = output.target.buffer;
  if (!buffer) throw new Error('Пустой файл');
  return {
    blob: new Blob([buffer], { type: job.format === 'mp4' ? 'video/mp4' : 'video/webm' }),
    width,
    height,
    duration: tl.duration,
    frames,
    codec,
  };
}
