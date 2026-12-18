import { Platform } from 'react-native';
import { AppEventsLogger } from 'react-native-fbsdk-next';
import Purchases from 'react-native-purchases';
import { getTrackingPermissionsAsync, requestTrackingPermissionsAsync } from 'expo-tracking-transparency';

// Ad measurement for Meta (Facebook and Instagram) ads.
// The Meta SDK starts by itself from app.json and reports installs and app opens.
// Subscriptions and trials are sent to Meta by RevenueCat from its servers (Integrations > Meta Ads),
// so nothing here logs purchases; that keeps each purchase from being counted twice.

/** Gives RevenueCat the IDs Meta needs to match a subscription to the ad that brought the player in.
 * Call right after Purchases.configure. Never throws. */
export async function linkAdAttribution(): Promise<void> {
  try {
    await Purchases.collectDeviceIdentifiers();
  } catch {}
  try {
    const anon = await AppEventsLogger.getAnonymousID();
    if (anon) await Purchases.setFBAnonymousID(anon);
  } catch {}
}

let asking = false;

/** iPhone and iPad only: asks Apple's "Allow tracking?" question once, after the player has finished a game.
 * Does nothing if it was already answered, on Android, or while purchases aren't set up. Never throws. */
export async function askTrackingOnce(purchasesReady: boolean): Promise<void> {
  if (Platform.OS !== 'ios' || asking) return;
  asking = true;
  try {
    const now = await getTrackingPermissionsAsync();
    if (now.status !== 'undetermined' || !now.canAskAgain) return;
    const answer = await requestTrackingPermissionsAsync();
    // Refresh the device IDs RevenueCat holds so the advertising ID is included when allowed.
    if (answer.granted && purchasesReady) await Purchases.collectDeviceIdentifiers().catch(() => {});
  } catch {
  } finally {
    asking = false;
  }
}
