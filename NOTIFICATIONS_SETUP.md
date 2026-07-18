# Unread-dot notifications

## Current status: interim version is LIVE

The app now shows a silent unread dot on the Calculator launcher icon —
**no text, no count, no sound, nothing on the lock screen** — using Notifee
local notifications driven by the existing Firestore listener. No
`google-services.json` or Blaze plan needed for this part; it's already
wired in and working (verified on-device).

**Real limitation, tested and confirmed:** Android 12+ freezes a backgrounded
app's process after a few seconds to save battery (`ActivityManager: freezing
<pid> com.chatapp` in logcat). While frozen, no JS timer or network callback
can run, so the Firestore listener can't see new messages. In testing, the
dot reliably appeared for messages that arrived **within roughly the first
second or two after backgrounding**; messages arriving later than that are
missed until the app is reopened. There is no way around this without either:
- **FCM push** (Step 1 below) — the OS explicitly exempts push delivery from
  the freezer, so this is the only way to get reliable coverage regardless of
  how long the app has been backgrounded, and it also covers the app being
  fully killed.
- A foreground service — rejected earlier, since Android requires a visible,
  persistent notification for any foreground service, which would blow the
  calculator disguise.

So: the dot works today for "just switched away," but for anything longer,
FCM is required. That's the only remaining gap.

## What's live now
- `src/services/unreadDot.js` — Notifee channel + show/clear dot. No FCM dependency.
- `App.js` — app-wide watcher (`useBackgroundUnreadWatcher`): subscribes to the
  saved room's messages regardless of which screen is showing, tracks
  `AppState`, and shows the dot when a message arrives from someone else while
  backgrounded (before the freeze) and notifications are enabled. Clears the
  dot when the app returns to foreground.
- `src/screens/ChatScreen.js` — 🔔 toggle (persists locally, clears the dot
  when turned off); opening the chat also clears the dot.
- `AndroidManifest.xml` — `POST_NOTIFICATIONS` permission added and requested
  at runtime.

## What still requires the steps below: killed-app / long-background coverage
- `src/services/notifications.js` — adds FCM on top of the same Notifee dot
  (imports `@react-native-firebase/messaging`, which isn't installed yet).
  Not imported anywhere yet, so the JS bundle keeps building without it.
- `src/services/firebase.js` — `registerDevice` / `setDeviceNotify` device
  helpers (live, Web SDK, no native deps — already usable).
- `functions/` — Firestore-triggered Cloud Function that sends the data-only push.
- `firebase.json`, `.firebaserc`, updated `firestore.rules` — deploy config for the above.

## Prerequisites (one-time)
1. **Enable the Blaze plan** on Firebase project `chatapp-276f7` (Cloud Functions need it; $0 at personal usage).
2. In the Firebase console, add an **Android app** if one isn't registered (use the
   `applicationId` from `android/app/build.gradle`), then download **`google-services.json`**
   and place it at `android/app/google-services.json`.
3. `npm install -g firebase-tools` (if needed) and `firebase login`.

## Step 1 — install native packages
```bash
npm install @react-native-firebase/app @react-native-firebase/messaging
```
(`@notifee/react-native` is already installed.)

## Step 2 — Android native config
`android/build.gradle` — add to `buildscript { dependencies { … } }`:
```gradle
classpath 'com.google.gms:google-services:4.4.2'
```
`android/app/build.gradle` — add near the top, just after the existing `apply plugin` lines:
```gradle
apply plugin: 'com.google.gms.google-services'
```
(`POST_NOTIFICATIONS` is already in the manifest.)

## Step 3 — register the background handler (index.js)
Add near the top of `index.js`, before `AppRegistry.registerComponent`:
```js
import { registerBackgroundHandler } from './src/services/notifications';
registerBackgroundHandler();
```

## Step 4 — upgrade the chat screen to also register for push
In `src/screens/ChatScreen.js`, replace the `unreadDot` import with `notifications`:
```js
import { initNotifications, clearUnreadDot, setRoomNotify } from '../services/notifications';
```
In the mount effect, also do:
```js
let unsub;
initNotifications(roomCode).then((u) => { unsub = u; });
return () => { if (unsub) unsub(); };
```
And change `toggleNotify` to drive the room registration too — replace the
`setNotifyEnabledStorage(next)` line with:
```js
await setRoomNotify(roomCode, next);   // persists locally + updates the device doc + clears dot when muting
```

## Step 5 — deploy backend
```bash
cd functions && npm install && cd ..
firebase deploy --only functions,firestore:rules
```

## Step 6 — rebuild & verify
```bash
npm run android
```
Two devices in the same room, toggle **On**: background/kill the receiver for
longer than a few seconds (past the freeze point), send a message from the
other device. Expected: the dot still appears (this is the case the interim
version can't reliably catch). Toggle **Off** → no dot. The sender's own
device never dots itself.
