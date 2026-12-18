import { Platform } from 'react-native';
import Purchases, { CustomerInfo, PurchasesOffering, PurchasesStoreProduct } from 'react-native-purchases';
import { linkAdAttribution } from './tracking';

// RevenueCat public SDK keys (safe to ship in the app). Set them in eas.json → build.production.env.
const API_KEY = Platform.select({
  ios: process.env.EXPO_PUBLIC_RC_IOS_KEY,
  android: process.env.EXPO_PUBLIC_RC_ANDROID_KEY,
});
export const ENTITLEMENT = 'premium';

let ready = false;
let offering: PurchasesOffering | null = null;

/** Store prices for the paywall. t is the yearly plan's free-trial length in days, or null when this player gets no trial. */
export type Prices = { m: string; y: string; t: number | null };

export const isConfigured = () => ready;

const toDays = (unit: string, n: number) => (unit === 'DAY' ? n : unit === 'WEEK' ? n * 7 : null);

// The free trial is set up in the stores (App Store Connect introductory offer, Google Play base plan offer),
// so the paywall only promises one when the store says this player will get it.
async function trialDays(p: PurchasesStoreProduct | undefined): Promise<number | null> {
  if (!p) return null;
  try {
    if (Platform.OS === 'android') {
      // Google Play only lists offers the player is eligible for, and RevenueCat buys the default one.
      const f = p.defaultOption?.freePhase?.billingPeriod;
      return f ? toDays(f.unit, f.value) : null;
    }
    const i = p.introPrice;
    if (!i || i.price !== 0) return null;
    // Apple gives the trial once per subscription group; show it only when Apple confirms this player can have it.
    const e = await Promise.race([
      Purchases.checkTrialOrIntroductoryPriceEligibility([p.identifier]),
      new Promise<null>((r) => setTimeout(() => r(null), 1500)),
    ]);
    const ok = e?.[p.identifier]?.status === Purchases.INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE;
    return ok ? toDays(i.periodUnit, i.periodNumberOfUnits * Math.max(1, i.cycles)) : null;
  } catch {
    return null;
  }
}
const active = (info: CustomerInfo) => info.entitlements.active[ENTITLEMENT] !== undefined;

export async function initPurchases(): Promise<{ prem: boolean | null; prices: Prices | null }> {
  if (!API_KEY) return { prem: null, prices: null };
  try {
    Purchases.configure({ apiKey: API_KEY });
    ready = true;
    // Lets RevenueCat credit subscribers to the Apple Search Ads keyword that brought them.
    if (Platform.OS === 'ios') Purchases.enableAdServicesAttributionTokenCollection().catch(() => {});
    // Lets RevenueCat tell Meta which Facebook or Instagram ad led to a trial or subscription.
    linkAdAttribution();
    const [info, offerings] = await Promise.all([Purchases.getCustomerInfo(), Purchases.getOfferings()]);
    offering = offerings.current;
    const m = offering?.monthly?.product.priceString;
    const y = offering?.annual?.product.priceString;
    const t = await trialDays(offering?.annual?.product);
    return { prem: active(info), prices: m && y ? { m, y, t } : null };
  } catch {
    return { prem: null, prices: null };
  }
}

export function onPremiumChange(cb: (prem: boolean) => void) {
  if (!ready) return () => {};
  const listener = (info: CustomerInfo) => cb(active(info));
  Purchases.addCustomerInfoUpdateListener(listener);
  return () => Purchases.removeCustomerInfoUpdateListener(listener);
}

export type BuyResult = { prem: boolean; message?: string };

export async function buy(plan: 'm' | 'y'): Promise<BuyResult> {
  if (!ready) return { prem: false, message: 'Purchases are not available yet. Please try again later.' };
  try {
    if (!offering) offering = (await Purchases.getOfferings()).current;
    const pkg = plan === 'm' ? offering?.monthly : offering?.annual;
    if (!pkg) return { prem: false, message: 'This plan is not available right now. Please try again later.' };
    const { customerInfo } = await Purchases.purchasePackage(pkg);
    return { prem: active(customerInfo) };
  } catch (e: any) {
    if (e?.userCancelled) return { prem: false };
    return { prem: false, message: 'The purchase didn’t go through. You have not been charged.' };
  }
}

export async function restore(): Promise<BuyResult> {
  if (!ready) return { prem: false, message: 'Purchases are not available yet. Please try again later.' };
  try {
    const info = await Purchases.restorePurchases();
    return active(info)
      ? { prem: true, message: 'Your Premium subscription has been restored.' }
      : { prem: false, message: 'No active subscription was found for this account.' };
  } catch {
    return { prem: false, message: 'We couldn’t check your purchases. Please try again.' };
  }
}
