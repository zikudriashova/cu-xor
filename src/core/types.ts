/** Модуль сетки: число клеток по короткой стороне артборда. */
export type Module = 8 | 12 | 16 | 24;
export const MODULES: readonly Module[] = [8, 12, 16, 24];

export type FormatId = '1:1' | '2:3' | '3:2' | '4:5' | '5:4' | '1:2' | '2:1';
export type Margin = 0 | 1 | 2;
export const MARGINS: readonly Margin[] = [0, 1, 2];

export type Mode = 'exclude' | 'overlay' | 'intersect';
export type ShapeId = 'a' | 'b';
export const SHAPE_IDS: readonly ShapeId[] = ['a', 'b'];

/** Прямоугольник в клетках. В документе — целые числа, во время анимации — дробные. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Shape extends Rect {
  color: string;
  opacity: number;
  /** Заливка картинкой поверх цвета: id из state/assets, '' — только цвет. */
  image: string;
  fit: ImageFit;
}

export interface Pair {
  a: Rect;
  b: Rect;
}

export interface Locks {
  a: boolean;
  b: boolean;
}

export interface GridSpec {
  n: Module;
  format: FormatId;
  margin: Margin;
}

/** Минимум, который нужен validate(): размеры артборда в клетках и поле. */
export interface GridDims {
  cols: number;
  rows: number;
  margin: number;
}

export interface Grid extends GridSpec {
  cols: number;
  rows: number;
}

/** Рабочая область (артборд минус поле), в клетках: [x0, x1) × [y0, y1). */
export interface Area {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Rules {
  minSide: number;
  allowNesting: boolean;
}

export interface GridStyle {
  show: boolean;
  color: string;
  opacity: number;
  above: boolean;
}

/** Документ: всё, что определяет картинку. Попадает в историю, JSON и URL. */
export interface Doc extends GridSpec {
  minSide: number;
  allowNesting: boolean;
  mode: Mode;
  /** Какая форма лежит сверху в режиме Overlay. */
  top: ShapeId;
  seed: string;
  /** true — композиция изменена после генерации из seed. */
  edited: boolean;
  a: Shape;
  b: Shape;
  bg: string;
  /** Цвет пересечения для режима Intersect color. */
  ic: string;
  /** Картинка в пересечении (Intersect): id из state/assets, '' — нет. */
  icImage: string;
  /** cover — вписана в пересечение и масштабируется с ним; window — закреплена за артбордом, I — окно в неё. */
  icFit: ImageFit;
  grid: GridStyle;
}

export type ImageFit = 'cover' | 'window';

export type EasingId = 'linear' | 'ease-in-out' | 'expo-out' | 'back-out';
export type Sequence = 'together' | 'move-resize';

export interface AnimSettings {
  duration: number;
  easing: EasingId;
  /** «По клеткам»: дискретные шаги по сетке. */
  stepped: boolean;
  delayB: number;
  sequence: Sequence;
}

export interface ExportOpts {
  transparent: boolean;
  scale: 1 | 2 | 4;
  /** Размер клетки в px при экспорте. */
  cell: number;
}

export type VideoSource = 'generate' | 'history';
export type VideoFormat = 'mp4' | 'webm';

export interface VideoOpts {
  /** Новые генерации или состояния из ленты истории. */
  source: VideoSource;
  /** Сколько композиций в петле (для source = generate). */
  count: number;
  /** Seed набора: петля = текущая композиция + count−1 генераций из этого seed. */
  seed: string;
  /** Вернуться к первой композиции — бесшовная петля. */
  loop: boolean;
  /** auto — длина = композиции × (переход + пауза); fixed — ровно `length` секунд. */
  lengthMode: 'auto' | 'fixed';
  length: number;
  format: VideoFormat;
  /** Короткая сторона кадра, px. */
  size: 720 | 1080 | 1440;
  fps: 30 | 60;
}

export type LogoCorner = 'auto' | 'tl' | 'tr' | 'bl' | 'br';

/** Типографика поверх композиции. Размеры — в px при короткой стороне артборда 960, как в макетах Figma. */
export interface TypeOpts {
  show: boolean;
  title: string;
  info: string;
  /** Кегль заголовка для каждого формата. */
  sizes: Record<FormatId, number>;
  /** Кегль подписи = заголовок × infoRatio. */
  infoRatio: number;
  color: string;
  /** Отступ текста от края формы; minPad — для тесных мест. */
  pad: number;
  minPad: number;
  logo: boolean;
  corner: LogoCorner;
  /** Генерировать только композиции, где помещаются типографика и лого. */
  fit: boolean;
}

/** Настройки инструмента: не попадают в undo, но сохраняются в JSON/URL. */
export interface Prefs {
  strict: boolean;
  /** Подсветка поля на холсте (только экран). */
  showMargin: boolean;
  locks: Locks;
  anim: AnimSettings;
  /** Пауза автоплея после окончания анимации, с. Смена = анимация + пауза. */
  autoplayHold: number;
  variants: 3 | 4;
  exportOpts: ExportOpts;
  video: VideoOpts;
  type: TypeOpts;
}

export interface AppState {
  doc: Doc;
  prefs: Prefs;
}
