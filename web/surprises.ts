// Little jokes: the clicks that make a mascot giant, and where a child's bubble goes. Pure; time comes in.
// Purely visual: nothing here touches agents, seats, counts or notifications.
export const GIANT_CLICKS = 10;
/** Longest pause between two of those clicks, seconds. */
export const CLICK_GAP = 1;

/** Counts clicks on the same mascot in a row. */
export class ClickCount {
  private id = '';
  private count = 0;
  private at = 0;

  /** True on the tenth; the count then starts over. */
  add(id: string, t: number): boolean {
    this.count = id === this.id && t - this.at <= CLICK_GAP ? this.count + 1 : 1;
    this.id = id;
    this.at = t;
    if (this.count < GIANT_CLICKS) return false;
    this.count = 0;
    return true;
  }
}

export type Rect = [left: number, top: number, right: number, bottom: number];

/** A place for a bubble that lies on no label; null if there is none. */
export function bubbleSpot(
  head: { x: number; y: number }, width: number, height: number, labels: readonly Rect[], stage: { width: number; height: number },
): { x: number; y: number } | null {
  const above = head.y - height - 8;
  for (const [x, y] of [
    [head.x - width / 2, above], [head.x + 12, head.y - 6], [head.x - width - 12, head.y - 6],
    [head.x - width / 2, above - 48], [head.x + 12, above], [head.x - width - 12, above], [head.x - width / 2, head.y + 34],
  ] as const) {
    if (x < 0 || y < 0 || x + width > stage.width || y + height > stage.height) continue;
    if (labels.every(([l, t, r, b]) => x + width <= l || x >= r || y + height <= t || y >= b)) return { x, y };
  }
  return null;
}
