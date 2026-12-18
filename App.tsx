import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import * as SplashScreen from 'expo-splash-screen';
import * as StoreReview from 'expo-store-review';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Linking, Platform, StyleSheet, useColorScheme } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { View } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import GAME_HTML from './src/gameHtml';
import { nudgeCloud, onCloudChange, readCloud, writeCloud } from './src/cloudSync';
import { buy, initPurchases, isConfigured, onPremiumChange, restore } from './src/purchases';
import { sendTestReminder, syncReminders } from './src/reminders';
import { GameState } from './src/state';
import { askTrackingOnce } from './src/tracking';
import { merge, parse, Progress, sameProgress } from './src/syncMerge';

SplashScreen.preventAutoHideAsync().catch(() => {});

const STATE_KEY = 'sy_state_v1';
const PREM_KEY = 'sy_prem_v1';
// Pages the game may link to; they open in the phone's browser.
const LINK_HOSTS = ['sharpyearsapp.com', 'www.sharpyearsapp.com'];

type Boot = { state: string | null; prem: boolean; prices: { m: string; y: string } | null };

export default function App() {
  const scheme = useColorScheme();
  const bg = scheme === 'dark' ? '#0b1330' : '#f3f6ff';
  const card = scheme === 'dark' ? '#152150' : '#ffffff';
  const [tabs, setTabs] = useState(true);
  const web = useRef<WebView<{}>>(null);
  const [boot, setBoot] = useState<Boot | null>(null);
  const latest = useRef<GameState | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load saved progress and subscription status before showing the game.
  useEffect(() => {
    (async () => {
      const [state, storedPrem] = await Promise.all([
        AsyncStorage.getItem(STATE_KEY).catch(() => null),
        AsyncStorage.getItem(PREM_KEY).catch(() => null),
      ]);
      const rc = await Promise.race([
        initPurchases(),
        new Promise<{ prem: null; prices: null }>((r) => setTimeout(() => r({ prem: null, prices: null }), 3000)),
      ]);
      const prem = rc.prem ?? storedPrem === '1';
      if (rc.prem != null) AsyncStorage.setItem(PREM_KEY, rc.prem ? '1' : '0');
      // Bring in progress from the player's other Apple devices (iOS only; nothing happens on Android).
      const local = parse(state);
      const combined = merge(local, readCloud());
      const progress = combined ? writeCloud(combined) : null;
      const merged = progress ? JSON.stringify(progress) : null;
      if (progress && merged && !sameProgress(local, progress)) AsyncStorage.setItem(STATE_KEY, merged);
      if (progress) latest.current = progress as GameState;
      setBoot({ state: merged, prem, prices: rc.prices });
      if (progress) syncReminders(progress as GameState).catch(() => {});
    })().catch(() => setBoot({ state: null, prem: false, prices: null }));
  }, []);

  // Safety net: never leave the splash screen up, even if the game page fails to report ready.
  useEffect(() => {
    const t = setTimeout(() => SplashScreen.hideAsync().catch(() => {}), 8000);
    return () => clearTimeout(t);
  }, []);

  const inject = useCallback((js: string) => web.current?.injectJavaScript(`${js};true;`), []);

  // Saves progress on the device, plans reminders, and shows it in the game if the game doesn't have it yet.
  const keep = useCallback(
    (p: Progress, shown: Progress | null) => {
      latest.current = p as GameState;
      AsyncStorage.setItem(STATE_KEY, JSON.stringify(p));
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => syncReminders(p as GameState).catch(() => {}), 800);
      if (!sameProgress(p, shown)) inject(`window.syState && window.syState(${JSON.stringify(p)})`);
    },
    [inject]
  );

  // Another iPhone or iPad on the same Apple ID changed the progress: merge it in.
  useEffect(() => {
    if (!boot) return;
    const pull = (remote: Progress | null) => {
      const cur = latest.current as Progress | null;
      const merged = merge(cur, remote);
      if (!merged || sameProgress(merged, cur)) return;
      keep(writeCloud(merged), cur);
    };
    const off = onCloudChange(pull);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        nudgeCloud();
        pull(readCloud());
      }
    });
    return () => {
      off();
      sub.remove();
    };
  }, [boot, keep]);

  const setPremium = useCallback(
    (prem: boolean, message?: string) => {
      AsyncStorage.setItem(PREM_KEY, prem ? '1' : '0');
      inject(`window.syPremium && window.syPremium(${prem}, ${JSON.stringify(message ?? '')})`);
    },
    [inject]
  );

  // Subscription renewals, cancellations and family sharing changes.
  useEffect(() => onPremiumChange((p) => setPremium(p)), [boot, setPremium]);

  // Re-plan reminders when the app comes back to the foreground (a new day may have started).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && latest.current) syncReminders(latest.current).catch(() => {});
    });
    return () => sub.remove();
  }, []);

  // Android back button: close a dialog, leave a game, or go to Today before leaving the app.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      inject(
        `if(!(window.syBack&&window.syBack()))window.ReactNativeWebView.postMessage(JSON.stringify({type:'exit'}))`
      );
      return true;
    });
    return () => sub.remove();
  }, [inject]);

  const onMessage = useCallback(
    async (e: WebViewMessageEvent) => {
      let m: any;
      try {
        m = JSON.parse(e.nativeEvent.data);
      } catch {
        return;
      }
      switch (m.type) {
        case 'ready':
        case 'save': {
          // The game's copy leads; anything it is missing from the other device is merged back in.
          const shown = m.state as Progress;
          keep(writeCloud(merge(shown, latest.current as Progress | null) ?? shown), shown);
          if (m.type === 'ready') SplashScreen.hideAsync().catch(() => {});
          break;
        }
        case 'hap': {
          const k = m.k as string;
          if (k === 'good') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          else if (k === 'bad') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          else if (k === 'trophy' || k === 'cheer') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
          break;
        }
        case 'buy': {
          const r = await buy(m.plan === 'm' ? 'm' : 'y');
          setPremium(r.prem, r.message);
          break;
        }
        case 'restore': {
          const r = await restore();
          setPremium(r.prem, r.message);
          break;
        }
        case 'testNotif':
          sendTestReminder(String(m.body ?? 'Time for your brain workout.')).catch(() => {});
          break;
        case 'open': {
          try {
            const u = new URL(m.url);
            if (u.protocol === 'https:' && LINK_HOSTS.includes(u.hostname)) Linking.openURL(u.toString());
          } catch {}
          break;
        }
        case 'ui':
          setTabs(!!m.tabs);
          break;
        case 'exit':
          BackHandler.exitApp();
          break;
        case 'att':
          // A game was just finished: ask Apple's tracking question if it hasn't been answered yet.
          askTrackingOnce(isConfigured());
          break;
        case 'rate':
          // Asks the store for its own rating prompt; the store decides whether to show it.
          StoreReview.isAvailableAsync()
            .then((ok) => (ok ? StoreReview.requestReview() : undefined))
            .catch(() => {});
          break;
      }
    },
    [setPremium, keep]
  );

  if (!boot) return null;

  const native = JSON.stringify({ platform: Platform.OS, state: boot.state, prem: boot.prem, prices: boot.prices });
  const before = `window.SY_NATIVE=${native};true;`;
  const html = GAME_HTML.replace('<head>', `<head><script>window.SY_NATIVE=${native.replace(/</g, '\\u003c')};</script>`);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={[styles.fill, { backgroundColor: tabs ? card : bg }]} edges={['top', 'left', 'right', 'bottom']}>
        <StatusBar style="auto" />
        <View style={[styles.top, { backgroundColor: bg }]} />
        <WebView<{}>
          ref={web}
          style={[styles.fill, { backgroundColor: bg }]}
          source={{ html, baseUrl: 'https://app.sharpyearsapp.com/' }}
          originWhitelist={['*']}
          injectedJavaScriptBeforeContentLoaded={before}
          onMessage={onMessage}
          onShouldStartLoadWithRequest={(r: { url: string }) => r.url.startsWith('https://app.sharpyearsapp.com') || r.url === 'about:blank'}
          mediaPlaybackRequiresUserAction={false}
          allowsInlineMediaPlayback
          bounces={false}
          overScrollMode="never"
          textZoom={100}
          setSupportMultipleWindows={false}
          allowsBackForwardNavigationGestures={false}
          automaticallyAdjustContentInsets={false}
          contentInsetAdjustmentBehavior="never"
          onContentProcessDidTerminate={() => web.current?.reload()}
          onRenderProcessGone={() => web.current?.reload()}
          onError={() => SplashScreen.hideAsync().catch(() => {})}
          onLoadEnd={() => setTimeout(() => SplashScreen.hideAsync().catch(() => {}), 1500)}
        />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

// The strip behind the status bar matches the page; the strip under the tab bar matches the tabs.
const styles = StyleSheet.create({ fill: { flex: 1 }, top: { position: 'absolute', top: -200, left: 0, right: 0, height: 400 } });
