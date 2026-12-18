import { Platform } from 'react-native';
import Purchases, { CustomerInfo, PurchasesOffering } from 'react-native-purchases';
import { linkAdAttribution } from './tracking';

// RevenueCat public SDK keys (safe to ship in the app). Set them in eas.json → build.production.env.
const API_KEY = Platform.select({
  ios: process.env.EXPO_PUBLIC_RC_IOS_KEY,
  android: process.env.EXPO_PUBLIC_RC_ANDROID_KEY,
});
export const ENTITLEMENT = 'premium';

let ready = false;
let offering: PurchasesOffering | null = null;

export const isConfigured = () => ready;
const active = (info: CustomerInfo) => info.entitlements.active[ENTITLEMENT] !== undefined;

export async function initPurchases(): Promise<{ prem: boolean | null; prices: { m: string; y: string } | null }> {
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
    return { prem: active(info), prices: m && y ? { m, y } : null };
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
