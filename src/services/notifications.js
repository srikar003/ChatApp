// Full push (Option A, killed-app coverage) — adds FCM on top of the interim
// unreadDot.js path so the dot also lights when Android has fully force-killed
// the process (unreadDot.js alone only covers foreground/background-but-alive,
// via App.js's live Firestore listener).
//
// A new message triggers a DATA-ONLY FCM push (see functions/index.js). The
// client turns that into the same silent Notifee dot defined in unreadDot.js —
// no text preview, no count, no sound, nothing on the lock screen.
//
// ⚠️ This module additionally imports the native package
// @react-native-firebase/messaging. It is intentionally NOT imported anywhere
// yet, so the JS bundle keeps building before that package is installed.
// Activate it by following NOTIFICATIONS_SETUP.md (install deps + wire into
// index.js/ChatScreen; requires google-services.json + Blaze plan).

import messaging from '@react-native-firebase/messaging';
import notifee from '@notifee/react-native';
import { registerDevice, setDeviceNotify } from './firebase';
import { getDeviceId, getNotifyEnabled, setNotifyEnabled } from '../utils/storage';
import { showUnreadDot, clearUnreadDot, requestNotifPermission } from './unreadDot';

export { showUnreadDot, clearUnreadDot };

// Decide whether an incoming push should light the dot: never for our own
// messages, never when the user has muted notifications on this device.
async function handleRemoteMessage(remoteMessage) {
  const data = (remoteMessage && remoteMessage.data) || {};
  const myId = await getDeviceId();
  if (data.senderId && data.senderId === myId) return;
  if (!(await getNotifyEnabled())) return;
  await showUnreadDot();
}

// Register this module's background handler. Call once at app startup, OUTSIDE
// the React tree (in index.js), so it fires even when the app is killed.
export function registerBackgroundHandler() {
  messaging().setBackgroundMessageHandler(handleRemoteMessage);
  notifee.onBackgroundEvent(async () => {});
}

// Called when the chat screen mounts: request permission, publish this device's
// FCM token for the room, and listen for foreground pushes. Returns an
// unsubscribe function for the foreground listener.
export async function initNotifications(roomCode) {
  await requestNotifPermission();
  await messaging().requestPermission();

  const deviceId = await getDeviceId();
  const enabled = await getNotifyEnabled();
  const token = await messaging().getToken();
  await registerDevice(roomCode, deviceId, token, enabled).catch(() => {});

  const unsubToken = messaging().onTokenRefresh(async (t) => {
    await registerDevice(roomCode, await getDeviceId(), t, await getNotifyEnabled()).catch(() => {});
  });
  const unsubMsg = messaging().onMessage(handleRemoteMessage);

  return () => { unsubToken(); unsubMsg(); };
}

// The one-click toggle: persist locally, update the room device doc (so the
// Cloud Function stops/starts pushing), and clear any existing dot when muting.
export async function setRoomNotify(roomCode, enabled) {
  await setNotifyEnabled(enabled);
  const deviceId = await getDeviceId();
  await setDeviceNotify(roomCode, deviceId, enabled).catch(() => {});
  if (!enabled) await clearUnreadDot();
}
