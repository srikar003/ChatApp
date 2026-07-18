import React, { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import CalculatorScreen from './src/screens/CalculatorScreen';
import RoomSetupScreen from './src/screens/RoomSetupScreen';
import ChatScreen from './src/screens/ChatScreen';
import { getRoomCode, getDeviceId, getNotifyEnabled } from './src/utils/storage';
import { subscribeToMessages } from './src/services/firebase';
import { showUnreadDot, clearUnreadDot, requestNotifPermission } from './src/services/unreadDot';

const Stack = createStackNavigator();

// Interim unread-dot coverage: works whenever the app process is alive
// (foreground or backgrounded), piggybacking on the existing Firestore
// listener instead of native push. Runs app-wide (not tied to ChatScreen's
// lifecycle) so it still fires if the user has navigated back to the
// calculator. Killed-app coverage requires FCM — see NOTIFICATIONS_SETUP.md.
function useBackgroundUnreadWatcher() {
  const appStateRef = useRef(AppState.currentState);
  const lastTsRef = useRef(null); // null = not yet seeded from the first snapshot

  useEffect(() => {
    let unsub = null;
    let cancelled = false;

    (async () => {
      await requestNotifPermission();
      const [room, deviceId] = await Promise.all([getRoomCode(), getDeviceId()]);
      if (!room || cancelled) return;

      unsub = subscribeToMessages(room, async (msgs) => {
        if (!msgs.length) return;
        const maxTs = msgs.reduce((m, x) => Math.max(m, x.clientTimestamp || 0), 0);

        if (lastTsRef.current === null) {
          lastTsRef.current = maxTs; // seed on first snapshot; no dot for existing history
          return;
        }
        if (maxTs <= lastTsRef.current) return;

        const newest = msgs.reduce(
          (best, x) => (x.clientTimestamp > (best?.clientTimestamp || 0) ? x : best),
          null,
        );
        lastTsRef.current = maxTs;

        if (
          newest &&
          newest.senderId !== deviceId &&
          appStateRef.current !== 'active' &&
          (await getNotifyEnabled())
        ) {
          showUnreadDot();
        }
      });
    })();

    const sub = AppState.addEventListener('change', (next) => {
      if (appStateRef.current !== 'active' && next === 'active') {
        clearUnreadDot();
      }
      appStateRef.current = next;
    });

    return () => {
      cancelled = true;
      if (unsub) unsub();
      sub.remove();
    };
  }, []);
}

export default function App() {
  useBackgroundUnreadWatcher();

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <NavigationContainer>
        <Stack.Navigator
          screenOptions={{ headerShown: false, animationEnabled: false }}
          initialRouteName="Calculator"
        >
          <Stack.Screen name="Calculator" component={CalculatorScreen} />
          <Stack.Screen name="RoomSetup" component={RoomSetupScreen} />
          <Stack.Screen name="Chat" component={ChatScreen} />
        </Stack.Navigator>
      </NavigationContainer>
    </GestureHandlerRootView>
  );
}
