# Sharp Years — iPhone and Android app

Brain-exercise games for adults 50+, by GNR Innovations LLC. Built with Expo (React Native).

## How it's put together

| Part | Where | What it does |
|---|---|---|
| Games and screens | `web/game.html` | The whole game: Today, Progress, Trophies, Premium, Settings, 6 games + 2 bonus games. Runs offline inside the app. Open it in any browser to try it. |
| Generated copy | `src/gameHtml.ts` | `web/game.html` with fonts embedded. Rebuilt automatically by `npm install` (or `npm run game`). Never edit by hand. |
| App shell | `App.tsx` | Loads the game, saves progress on the phone, haptics, Android back button, opens website links in the browser. |
| Reminders | `src/reminders.ts` | Daily reminder (default 5 PM) and 8 PM streak saver as local notifications. Re-planned every time the game saves, so a day's reminders disappear once the user has played. |
| iCloud sync | `modules/icloud-kv`, `src/cloudSync.ts`, `src/syncMerge.ts` | Copies progress to iCloud key-value storage so it follows the player between iPhone and iPad on the same Apple ID. Merge rules are in `src/syncMerge.ts` (tests: `npm test`). |
| Subscriptions | `src/purchases.ts` | RevenueCat: $3.99/month or $40/year, entitlement `premium`, Restore purchases. |

Progress is stored on the device (no accounts, no server). On iPhone and iPad it is also copied to the player's own iCloud (key-value storage), so it carries between their Apple devices on the same Apple ID:

- Saved after every game and settings change, and pulled in when the app opens or another device changes it. It can take a few seconds to a minute to arrive.
- If both devices played while apart, nothing is lost: all games, days and trophies from both are kept, best scores and furthest levels take the higher value, and the current level and settings follow the most recent change. Text size stays per device.
- Premium is never synced through iCloud: it comes from RevenueCat (Restore purchases on the second device).
- Signed out of iCloud: progress stays on the device, with no message to the player.
- Android: progress stays on the device for now.
- Needs the iCloud capability (key-value storage) on the App ID. `app.json` → `ios.entitlements` declares it, and EAS turns it on during the build.

## Building and releasing

Builds run in Expo's cloud (EAS); no Mac needed.

- Everyday work goes on the `main` branch. Nothing is built.
- Pushing to the `release` branch runs `.eas/workflows/release.yml`: builds both apps, sends iPhone to TestFlight and Android to Google Play internal testing (as a draft).
- Version numbers: `version` in `app.json` is the store version (1.0.0). Build numbers go up automatically.

## One-time setup still needed

1. **Expo project**: set `expo.owner` and `expo.extra.eas.projectId` in `app.json`, and link this GitHub repo in the Expo project's GitHub settings.
2. **Apple**: create the app in App Store Connect with bundle ID `com.gnrinnovations.sharpyears`; add an App Store Connect API key in Expo (Credentials). Put the app's Apple ID number in `eas.json` → `submit.production.ios.ascAppId`.
3. **Google Play**: create the app with package `com.gnrinnovations.sharpyears`; upload the first build by hand (Google requires it); add a Google service-account key in Expo.
4. **Subscriptions**: create the two products in both stores, connect them in RevenueCat (entitlement `premium`, offering with monthly + annual packages), then put RevenueCat's public SDK keys in `eas.json` → `build.production.env`.

## Checks

```
npm run typecheck
npx expo-doctor
```
