// Merges two copies of the game's saved progress (this device and iCloud) so nothing is lost.
// Pure functions with no imports, so they can be tested with plain Node (npm test).
//
// Rules, field by field (see web/game.html for what each field means):
// - Game history (hist): every finished game from both copies, newest first, no duplicates, last 200 kept.
// - Days played (days): the games played on each day, from both copies.
// - Furthest level (lvd), best scores and bonus-game records: the higher of the two.
// - Current level (lvl): the one changed most recently (lvu holds when), else the higher.
// - Trophies (tro): every trophy from both copies, with the earlier date it was earned.
// - Settings (set): the copy changed most recently (setU), except text size, which stays per device.
// - Reset (rs): if one copy was reset after the other, the reset copy wins.
// - Premium (prem) and the tester unlock (tst) never go to iCloud; they stay with this device.

export type Hist = { d: string; g: string; s: number; o: number; lv?: number; ts?: number };
export type Progress = {
  lvl?: Record<string, number>;
  lvd?: Record<string, number>;
  lvu?: Record<string, number>;
  hist?: Hist[];
  days?: Record<string, string[]>;
  set?: Record<string, unknown>;
  setU?: number;
  tro?: Record<string, string>;
  games?: number;
  early?: boolean;
  back?: boolean;
  rated?: number | boolean;
  bo?: string | null;
  bonus?: { best?: number; lines?: number; plays?: number; last?: number } | null;
  pin?: { best?: number; plays?: number; last?: number; lvl?: number; allStars?: boolean } | null;
  rs?: number;
  prem?: boolean;
  tst?: number;
  [k: string]: unknown;
};

/** Fields that belong to this device only and never go to iCloud. */
const DEVICE_ONLY = ['prem', 'tst'] as const;
/** Settings that stay per device (an iPad and an iPhone may want different text sizes). */
const DEVICE_SETTINGS = ['size'] as const;
const HIST_MAX = 200;

const num = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : 0);
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);

/** A copy of the progress that is safe to send to iCloud. */
export function forCloud(p: Progress): Progress {
  const out: Progress = { ...p };
  for (const k of DEVICE_ONLY) delete out[k];
  return out;
}

/** Reads a stored JSON string; anything unreadable counts as no progress. */
export function parse(json: string | null | undefined): Progress | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json);
    return isObj(v) ? (v as Progress) : null;
  } catch {
    return null;
  }
}

const histKey = (h: Hist) => (h.ts ? `t${h.ts}` : `${h.d}|${h.g}|${h.s}|${h.o}|${h.lv ?? ''}`);

/** Counts how many times each entry appears (entries without a time stamp can legitimately repeat). */
function counts(list: Hist[]) {
  const m = new Map<string, number>();
  for (const h of list) m.set(histKey(h), (m.get(histKey(h)) ?? 0) + 1);
  return m;
}

/** Both lists are newest first. Interleave them by date (and time when both have one), dropping duplicates. */
export function mergeHist(a: Hist[] = [], b: Hist[] = []): Hist[] {
  const ca = counts(a);
  const cb = counts(b);
  const used = new Map<string, number>();
  // An entry is kept as many times as the copy that has it most often.
  const allowed = (k: string) => Math.max(ca.get(k) ?? 0, cb.get(k) ?? 0);
  const out: Hist[] = [];
  let i = 0;
  let j = 0;
  const take = (h: Hist) => {
    const k = histKey(h);
    const n = used.get(k) ?? 0;
    if (n < allowed(k)) {
      used.set(k, n + 1);
      out.push(h);
    }
  };
  while (i < a.length || j < b.length) {
    const x = a[i];
    const y = b[j];
    if (!y) take(a[i++]);
    else if (!x) take(b[j++]);
    else if (x.d !== y.d) take(x.d > y.d ? a[i++] : b[j++]);
    else if (x.ts && y.ts) take(x.ts >= y.ts ? a[i++] : b[j++]);
    else if (y.ts && !x.ts) take(b[j++]);
    else take(a[i++]);
  }
  return out.slice(0, HIST_MAX);
}

/**
 * Games played in total: the higher count, plus games in the merged history that only the other copy had.
 * Only games still in the merged 200 count, so an old game dropping off the list is never counted twice.
 */
function mergeGames(a: Progress, b: Progress, hist: Hist[]) {
  const ga = num(a.games) || (a.hist?.length ?? 0);
  const gb = num(b.games) || (b.hist?.length ?? 0);
  const [hi, hiN] = ga >= gb ? [a, ga] : [b, gb];
  const seen = counts(hi.hist ?? []);
  let extra = 0;
  for (const h of hist) {
    const k = histKey(h);
    const n = seen.get(k) ?? 0;
    if (n > 0) seen.set(k, n - 1);
    else extra++;
  }
  return hiN + extra;
}

function maxMap(a: Record<string, number> = {}, b: Record<string, number> = {}) {
  const out: Record<string, number> = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = Math.max(num(out[k]), num(v));
  return out;
}

function mergeLevels(a: Progress, b: Progress) {
  const la = a.lvl ?? {};
  const lb = b.lvl ?? {};
  const ua = a.lvu ?? {};
  const ub = b.lvu ?? {};
  const lvl: Record<string, number> = {};
  const lvu: Record<string, number> = {};
  for (const g of new Set([...Object.keys(la), ...Object.keys(lb)])) {
    const ta = num(ua[g]);
    const tb = num(ub[g]);
    if (ta || tb) {
      // The player last changed this game's level on the copy with the newer time.
      lvl[g] = ta >= tb ? la[g] ?? lb[g] : lb[g] ?? la[g];
      lvu[g] = Math.max(ta, tb);
    } else {
      lvl[g] = Math.max(num(la[g]), num(lb[g])) || 1;
    }
  }
  return { lvl, lvu, lvd: maxMap(maxMap(a.lvd, b.lvd), lvl) };
}

function mergeDays(a: Record<string, string[]> = {}, b: Record<string, string[]> = {}) {
  const out: Record<string, string[]> = {};
  for (const d of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const both = new Set([...(a[d] ?? []), ...(b[d] ?? [])]);
    // Sorted so both devices end up with exactly the same copy and stop syncing back and forth.
    out[d] = (a[d]?.length ?? 0) >= both.size ? a[d] : [...both].sort();
  }
  return out;
}

function mergeTrophies(a: Record<string, string> = {}, b: Record<string, string> = {}) {
  const out: Record<string, string> = { ...a };
  for (const [k, v] of Object.entries(b)) if (!out[k] || (v && v < out[k])) out[k] = v;
  return out;
}

function mergeRecord<T extends Record<string, any>>(a: T | null | undefined, b: T | null | undefined, maxes: string[], ors: string[]) {
  if (!a && !b) return a ?? b ?? null;
  const x: Record<string, any> = a ?? {};
  const y: Record<string, any> = b ?? {};
  const out: Record<string, any> = { ...y, ...x };
  for (const k of maxes) out[k] = Math.max(num(x[k]), num(y[k]));
  for (const k of ors) if (x[k] || y[k]) out[k] = true;
  // "last" is the score of the most recent game; keep the one from the copy with more plays.
  if ('last' in out) out.last = num(x.plays) >= num(y.plays) ? x.last ?? y.last : y.last ?? x.last;
  return out as T;
}

function mergeSettings(local: Progress, remote: Progress) {
  const ls = local.set ?? {};
  const rs = remote.set ?? {};
  const remoteNewer = num(remote.setU) > num(local.setU);
  const set: Record<string, unknown> = remoteNewer ? { ...ls, ...rs } : { ...rs, ...ls };
  for (const k of DEVICE_SETTINGS) {
    if (k in ls) set[k] = ls[k];
    else delete set[k];
  }
  return { set, setU: Math.max(num(local.setU), num(remote.setU)) || undefined };
}

/**
 * Merges this device's progress with the copy from iCloud. Either may be missing.
 * The result keeps this device's premium and tester flags and is safe to show in the game.
 */
export function merge(local: Progress | null, remote: Progress | null): Progress | null {
  if (!remote) return local;
  const cloud = forCloud(remote);
  if (!local) return cloud;
  const own: Progress = {};
  for (const k of DEVICE_ONLY) if (k in local) (own as any)[k] = local[k];

  // A reset on one device wins over anything older on the other.
  const ra = num(local.rs);
  const rb = num(cloud.rs);
  if (ra !== rb) {
    if (rb > ra) return { ...cloud, set: mergeSettings(local, cloud).set, ...own };
    return local;
  }

  const levels = mergeLevels(local, cloud);
  const settings = mergeSettings(local, cloud);
  const hist = mergeHist(local.hist, cloud.hist);
  const out: Progress = {
    ...cloud,
    ...local,
    ...levels,
    hist,
    days: mergeDays(local.days, cloud.days),
    tro: mergeTrophies(local.tro, cloud.tro),
    games: mergeGames(local, cloud, hist),
    ...settings,
    bonus: mergeRecord(local.bonus, cloud.bonus, ['best', 'lines', 'plays'], []),
    pin: mergeRecord(local.pin, cloud.pin, ['best', 'plays', 'lvl'], ['allStars']),
    bo: [local.bo, cloud.bo].filter(Boolean).sort().pop() ?? local.bo ?? cloud.bo,
  };
  if (local.early || cloud.early) out.early = true;
  if (local.back || cloud.back) out.back = true;
  if (local.rated || cloud.rated) out.rated = 1;
  if (!out.setU) delete out.setU;
  if (!Object.keys(out.lvu ?? {}).length) delete out.lvu;
  return { ...out, ...own };
}

/** JSON with object keys sorted, so two equal copies always give the same text. */
export function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  if (isObj(v)) {
    return `{${Object.keys(v)
      .filter((k) => v[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

/** True when the two copies hold the same progress (device-only fields ignored). */
export function sameProgress(a: Progress | null, b: Progress | null) {
  return stableJson(a ? forCloud(a) : null) === stableJson(b ? forCloud(b) : null);
}
