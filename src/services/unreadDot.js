// Silent unread-dot notification (Notifee only — no Firebase Cloud Messaging).
//
// This is the interim delivery path: it works whenever the app process is
// alive, foreground or backgrounded, because it's driven by the existing
// Firestore web-SDK listener (see watchForBackgroundMessages in App.js)
// rather than native push. It stops working once Android force-kills the
// process — that upgrade requires FCM (see notifications.js and
// NOTIFICATIONS_SETUP.md), which also reuses this exact channel/notification.
//
// LOW importance = silent, no heads-up banner, but still lights the launcher
// dot. SECRET visibility keeps it off the lock screen. No text, no count —
// the dot is the only signal.
import notifee, { AndroidImportance, AndroidVisibility } from '@notifee/react-native';

const CHANNEL_ID = 'unread';
const NOTIF_ID = 'unread'; // fixed id → a single dot, never a stack/count

export async function ensureChannel() {
  await notifee.createChannel({
    id: CHANNEL_ID,
    name: 'General',
    importance: AndroidImportance.LOW,
    visibility: AndroidVisibility.SECRET,
    badge: true,
    vibration: false,
  });
}

export async function requestNotifPermission() {
  await notifee.requestPermission().catch(() => {});
}

export async function showUnreadDot() {
  await ensureChannel();
  await notifee.displayNotification({
    id: NOTIF_ID,
    title: 'Calculator',
    android: {
      channelId: CHANNEL_ID,
      importance: AndroidImportance.LOW,
      visibility: AndroidVisibility.SECRET,
      smallIcon: 'ic_launcher',
      pressAction: { id: 'default' },
      onlyAlertOnce: true,
      showTimestamp: false,
      autoCancel: true,
    },
  });
}

export async function clearUnreadDot() {
  await notifee.cancelAllNotifications().catch(() => {});
}
