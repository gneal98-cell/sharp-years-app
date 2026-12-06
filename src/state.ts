// Small helpers that read the game's saved state (the same shape the web game uses).
export type GameState = {
  days?: Record<string, string[]>;
  hist?: { d: string; g: string; s: number; o: number; lv?: number }[];
  set?: { rem?: string | null; ss?: boolean; snd?: boolean; vol?: number };
  prem?: boolean;
};

const pad = (n: number) => String(n).padStart(2, '0');
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function playedOn(s: GameState, d: Date) {
  return (s.days?.[dayKey(d)] ?? []).length > 0;
}

/** Same rule as the game: today counts if played, otherwise the streak runs up to yesterday. */
export function currentStreak(s: GameState, now = new Date()) {
  const d = new Date(now);
  if (!playedOn(s, d)) d.setDate(d.getDate() - 1);
  let n = 0;
  while (playedOn(s, d)) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}
