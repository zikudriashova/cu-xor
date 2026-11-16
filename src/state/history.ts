export interface HistoryEntry<T> {
  state: T;
  label: string;
  time: number;
  /** Ключ склейки: подряд идущие правки с тем же ключом сливаются в один шаг (зажатая стрелка). */
  key?: string;
}

/** Линейная история последних `limit` состояний. */
export class History<T> {
  entries: HistoryEntry<T>[] = [];
  index = -1;

  constructor(readonly limit = 20) {}

  reset(state: T, label: string): void {
    this.entries = [{ state, label, time: Date.now() }];
    this.index = 0;
  }

  get current(): HistoryEntry<T> | undefined {
    return this.entries[this.index];
  }

  /** false — состояние не изменилось, шаг не добавлен. */
  push(state: T, label: string, key?: string): boolean {
    const cur = this.entries[this.index];
    if (cur && JSON.stringify(cur.state) === JSON.stringify(state)) return false;
    this.entries.length = this.index + 1; // отрезаем ветку redo
    const now = Date.now();
    if (key && cur && cur.key === key && now - cur.time < 1200) {
      cur.state = state;
      cur.time = now;
      cur.label = label;
      return true;
    }
    this.entries.push({ state, label, time: now, key });
    while (this.entries.length > this.limit) this.entries.shift();
    this.index = this.entries.length - 1;
    return true;
  }

  get canUndo(): boolean {
    return this.index > 0;
  }

  get canRedo(): boolean {
    return this.index < this.entries.length - 1;
  }

  undo(): T | null {
    if (!this.canUndo) return null;
    this.index--;
    return this.entries[this.index].state;
  }

  redo(): T | null {
    if (!this.canRedo) return null;
    this.index++;
    return this.entries[this.index].state;
  }

  goto(i: number): T | null {
    if (i < 0 || i >= this.entries.length || i === this.index) return null;
    this.index = i;
    return this.entries[i].state;
  }
}
