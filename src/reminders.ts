import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { currentStreak, GameState, playedOn } from './state';

const CHANNEL = 'reminders';
const DAYS_AHEAD = 14; // re-planned every time the app saves, so this only matters if the app isn't opened for 2 weeks
const SAVER_HOUR = 20;

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

async function ensureChannel() {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'Daily reminders',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
}

async function hasPermission(ask: boolean) {
  await ensureChannel();
  const cur = await Notifications.getPermissionsAsync();
  if (cur.granted || cur.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL) return true;
  if (!ask || !cur.canAskAgain) return false;
  const req = await Notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowSound: true, allowBadge: false },
  });
  return req.granted;
}

const GENERIC = [
  'Time for your brain workout. About 8 minutes.',
  'Four short games are waiting for you today.',
  'A few minutes of brain exercise keeps the habit going.',
  'Ready for today’s workout? Your games are waiting.',
];

function at(base: Date, addDays: number, hour: number) {
  const d = new Date(base);
  d.setDate(d.getDate() + addDays);
  d.setHours(hour, 0, 0, 0);
  return d;
}

let asked = false;

/**
 * Plans the next two weeks of reminders from the saved game state.
 * Called after every save, so a day's reminders disappear once the user plays that day.
 */
export async function syncReminders(state: GameState) {
  const remHour = state.set?.rem ? Number(state.set.rem) : null;
  if (remHour == null || Number.isNaN(remHour)) {
    await Notifications.cancelAllScheduledNotificationsAsync();
    return;
  }
  // Ask for permission only once the person has finished a game, so the request makes sense to them.
  const ask = !asked && (state.hist?.length ?? 0) > 0;
  if (ask) asked = true;
  if (!(await hasPermission(ask))) return;

  await Notifications.cancelAllScheduledNotificationsAsync();
  const now = new Date();
  const streak = currentStreak(state, now);
  const playedToday = playedOn(state, now);
  const saver = state.set?.ss !== false && remHour < SAVER_HOUR;

  const jobs: Promise<string>[] = [];
  const add = (date: Date, body: string) => {
    if (date.getTime() <= now.getTime() + 60_000) return;
    jobs.push(
      Notifications.scheduleNotificationAsync({
        content: { title: 'Sharp Years', body },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date, channelId: CHANNEL },
      })
    );
  };

  for (let i = 0; i < DAYS_AHEAD; i++) {
    if (i === 0 && playedToday) continue;
    // The streak is still alive on day 0, and on day 1 if they played today.
    const alive = streak > 0 && (i === 0 || (i === 1 && playedToday));
    add(
      at(now, i, remHour),
      alive ? `Your ${streak}-day streak is waiting. A short workout keeps it going.` : GENERIC[i % GENERIC.length]
    );
    if (saver) {
      add(
        at(now, i, SAVER_HOUR),
        alive
          ? `Don’t lose your ${streak}-day streak! There’s still time to play today.`
          : 'There’s still time for today’s brain workout.'
      );
    }
  }
  await Promise.all(jobs);
}

export async function sendTestReminder(body: string) {
  if (!(await hasPermission(true))) return false;
  await Notifications.scheduleNotificationAsync({
    content: { title: 'Sharp Years', body },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 5, channelId: CHANNEL },
  });
  return true;
}
