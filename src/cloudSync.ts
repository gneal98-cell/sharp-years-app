// Keeps the game's progress in iCloud so it follows the player between their iPhone and iPad.
// iOS only: on Android ICloudKv is null and every function here does nothing.
// Never throws and never shows the player an error: without iCloud, progress simply stays on the device.
import ICloudKv from '../modules/icloud-kv';
import { forCloud, merge, parse, Progress, stableJson } from './syncMerge';

const CLOUD_KEY = 'sy_progress_v1';
// iCloud allows 1 MB per app; progress is normally a few dozen KB. Stay well clear of the limit.
const MAX_BYTES = 900_000;

export const cloudAvailable = () => !!ICloudKv;

/** The progress stored in iCloud (Apple's on-device copy, updated in the background). */
export function readCloud(): Progress | null {
  try {
    return parse(ICloudKv?.getString(CLOUD_KEY));
  } catch {
    return null;
  }
}

let lastSent = '';

/** Stores progress in iCloud, merged with whatever is there so another device's games are kept. */
export function writeCloud(p: Progress): Progress {
  if (!ICloudKv) return p;
  try {
    const merged = merge(p, readCloud()) ?? p;
    const json = stableJson(forCloud(merged));
    if (json !== lastSent && json.length < MAX_BYTES) {
      ICloudKv.setString(CLOUD_KEY, json);
      lastSent = json;
    }
    return merged;
  } catch {
    return p;
  }
}

/** Asks iCloud to fetch and send changes soon (for example when the app comes back to the screen). */
export function nudgeCloud() {
  try {
    ICloudKv?.synchronize();
  } catch {}
}

/**
 * Calls back when another device changed the progress in iCloud.
 * A change of Apple ID is ignored: that iCloud copy belongs to someone else.
 */
export function onCloudChange(cb: (remote: Progress | null) => void) {
  if (!ICloudKv) return () => {};
  try {
    const sub = ICloudKv.addListener('onChange', (e) => {
      if (e.reason === 'account' || e.reason === 'quota') return;
      if (e.keys.length && !e.keys.includes(CLOUD_KEY)) return;
      cb(readCloud());
    });
    return () => sub.remove();
  } catch {
    return () => {};
  }
}
