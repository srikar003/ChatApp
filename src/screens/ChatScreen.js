import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  BackHandler,
  Image,
  ActivityIndicator,
  Alert,
  Linking,
  Vibration,
  Dimensions,
  Modal,
  Pressable,
  Animated,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';
import {
  Swipeable,
  PinchGestureHandler,
  PanGestureHandler,
  State,
  GestureHandlerRootView,
} from 'react-native-gesture-handler';
import Clipboard from '@react-native-clipboard/clipboard';
import AudioRecorderPlayer from 'react-native-audio-recorder-player';
import {
  getDeviceId,
  clearRoomCode,
  getClearedAt,
  setClearedAt as setClearedAtStorage,
  getLastRead,
  setLastRead,
  getNotifyEnabled,
  setNotifyEnabled as setNotifyEnabledStorage,
} from '../utils/storage';
import {
  subscribeToMessages,
  fetchOlderMessages,
  sendMessage,
  uploadMedia,
} from '../services/firebase';
import { clearUnreadDot } from '../services/unreadDot';
import { C } from '../theme/colors';

const audioRecorderPlayer = new AudioRecorderPlayer();
const MAX_BUBBLE_WIDTH = Math.min(Dimensions.get('window').width * 0.75, 320);
const MAX_RECORD_SECS = 60;

// ─── AudioBubble ──────────────────────────────────────────────────────────────

function AudioBubble({ url, isOwn }) {
  const [playing, setPlaying] = useState(false);
  const [secsLeft, setSecsLeft] = useState(null);

  const toggle = useCallback(async () => {
    if (playing) {
      await audioRecorderPlayer.stopPlayer();
      audioRecorderPlayer.removePlayBackListener();
      setPlaying(false);
    } else {
      setPlaying(true);
      await audioRecorderPlayer.startPlayer(url);
      audioRecorderPlayer.addPlayBackListener((e) => {
        const remaining = Math.max(0, e.duration - e.currentPosition);
        setSecsLeft(Math.ceil(remaining / 1000));
        if (e.currentPosition >= e.duration) {
          audioRecorderPlayer.stopPlayer();
          audioRecorderPlayer.removePlayBackListener();
          setPlaying(false);
          setSecsLeft(null);
        }
      });
    }
  }, [playing, url]);

  return (
    <TouchableOpacity
      onPress={toggle}
      style={s.audioRow}
      activeOpacity={0.7}
      accessibilityLabel={playing ? 'Pause voice message' : 'Play voice message'}
      accessibilityRole="button"
    >
      <Text style={[s.audioIcon, isOwn && s.audioIconOwn]}>
        {playing ? '⏸' : '▶'}
      </Text>
      <Text style={[s.audioDur, isOwn && s.audioDurOwn]}>
        {playing && secsLeft !== null ? `${secsLeft}s` : 'voice'}
      </Text>
    </TouchableOpacity>
  );
}

// ─── MessageBubble ────────────────────────────────────────────────────────────

function formatTime(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

// Matches http(s):// URLs and bare www.* hosts so they can be split out and
// rendered as tappable links inside an otherwise plain message. String.split
// with a capturing group interleaves the captured matches at odd indices, so
// we don't need to re-test each part (avoids lastIndex statefulness bugs).
const URL_REGEX = /((?:https?:\/\/|www\.)[^\s]+)/gi;

function renderTextWithLinks(text, isOwn) {
  const parts = text.split(URL_REGEX);
  return parts.map((part, i) => {
    if (!part) return null;
    const isUrl = i % 2 === 1;
    if (isUrl) {
      const href = part.startsWith('http') ? part : `https://${part}`;
      return (
        <Text
          key={i}
          style={isOwn ? s.linkTextOwn : s.linkText}
          onPress={() => Linking.openURL(href).catch(() => {})}
        >
          {part}
        </Text>
      );
    }
    return part;
  });
}

// Short label used for a reply preview when the quoted message is media.
function mediaPreviewLabel(msg) {
  if (msg.text) return msg.text;
  if (msg.mediaType === 'image') return 'Photo';
  if (msg.mediaType === 'video') return 'Video';
  if (msg.mediaType === 'audio') return 'Voice message';
  return '';
}

function MessageBubble({ msg, isOwn, deviceId, onImagePress, onLongPress }) {
  const renderContent = () => {
    if (msg.mediaType === 'image' && msg.mediaUrl) {
      return (
        <TouchableOpacity
          onPress={() => onImagePress(msg.mediaUrl)}
          activeOpacity={0.85}
          accessibilityLabel="View image full screen"
          accessibilityRole="button"
        >
          <Image
            source={{ uri: msg.mediaUrl }}
            style={s.mediaImage}
            resizeMode="cover"
            accessibilityLabel="Shared image"
          />
        </TouchableOpacity>
      );
    }
    if (msg.mediaType === 'video' && msg.mediaUrl) {
      return (
        <TouchableOpacity
          onPress={() => Linking.openURL(msg.mediaUrl)}
          activeOpacity={0.8}
          accessibilityLabel="Play video"
          accessibilityRole="button"
        >
          <View style={s.videoRow}>
            <Text style={s.videoIcon}>▶</Text>
            <Text style={[s.videoLabel, isOwn && s.videoLabelOwn]}>
              Video — tap to play
            </Text>
          </View>
        </TouchableOpacity>
      );
    }
    if (msg.mediaType === 'audio' && msg.mediaUrl) {
      return <AudioBubble url={msg.mediaUrl} isOwn={isOwn} />;
    }
    return (
      <Text style={[s.msgText, isOwn ? s.ownText : s.theirText]}>
        {renderTextWithLinks(msg.text, isOwn)}
      </Text>
    );
  };

  return (
    <Pressable
      onLongPress={() => onLongPress(msg)}
      delayLongPress={350}
      style={[s.bubble, isOwn ? s.ownBubble : s.theirBubble]}
    >
      {msg.replyTo && (
        <View style={s.quoteBlock}>
          <Text style={[s.quoteSender, isOwn && s.quoteSenderOwn]}>
            {msg.replyTo.sender === deviceId ? 'You' : 'Them'}
          </Text>
          <Text
            style={[s.quoteText, isOwn && s.quoteTextOwn]}
            numberOfLines={1}
          >
            {msg.replyTo.text}
          </Text>
        </View>
      )}
      {renderContent()}
      <View style={s.bubbleMeta}>
        <Text style={[s.timeText, isOwn && s.timeTextOwn]}>
          {formatTime(msg.clientTimestamp)}
        </Text>
        {isOwn && <Text style={s.sentMark}>sent</Text>}
      </View>
    </Pressable>
  );
}

// ─── ZoomableImage ────────────────────────────────────────────────────────────
// Pinch-to-zoom (clamped 1x–4x) with single-finger panning once zoomed in.
// Panning is disabled at 1x so it never fights the pinch gesture.

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

function ZoomableImage({ uri }) {
  const pinchRef = useRef(null);
  const panRef   = useRef(null);

  const baseScale   = useRef(new Animated.Value(1)).current;
  const pinchScale  = useRef(new Animated.Value(1)).current;
  const scale       = useRef(Animated.multiply(baseScale, pinchScale)).current;
  const panX        = useRef(new Animated.Value(0)).current;
  const panY        = useRef(new Animated.Value(0)).current;
  const gestureX    = useRef(new Animated.Value(0)).current;
  const gestureY    = useRef(new Animated.Value(0)).current;

  const lastScale     = useRef(1);
  const lastTranslate = useRef({ x: 0, y: 0 });
  const [isZoomed, setIsZoomed] = useState(false);

  const onPinchEvent = Animated.event(
    [{ nativeEvent: { scale: pinchScale } }],
    { useNativeDriver: true },
  );

  const onPinchStateChange = (event) => {
    if (event.nativeEvent.oldState === State.ACTIVE) {
      const next = Math.min(Math.max(lastScale.current * event.nativeEvent.scale, MIN_ZOOM), MAX_ZOOM);
      lastScale.current = next;
      baseScale.setValue(next);
      pinchScale.setValue(1);
      const zoomed = next > 1;
      setIsZoomed(zoomed);
      if (!zoomed) {
        lastTranslate.current = { x: 0, y: 0 };
        panX.setValue(0);
        panY.setValue(0);
      }
    }
  };

  const onPanEvent = Animated.event(
    [{ nativeEvent: { translationX: gestureX, translationY: gestureY } }],
    { useNativeDriver: true },
  );

  const onPanStateChange = (event) => {
    if (event.nativeEvent.oldState === State.ACTIVE) {
      lastTranslate.current = {
        x: lastTranslate.current.x + event.nativeEvent.translationX,
        y: lastTranslate.current.y + event.nativeEvent.translationY,
      };
      panX.setValue(lastTranslate.current.x);
      panY.setValue(lastTranslate.current.y);
      gestureX.setValue(0);
      gestureY.setValue(0);
    }
  };

  return (
    <PanGestureHandler
      ref={panRef}
      simultaneousHandlers={pinchRef}
      onGestureEvent={onPanEvent}
      onHandlerStateChange={onPanStateChange}
      enabled={isZoomed}
      minPointers={1}
      maxPointers={1}
      style={StyleSheet.absoluteFill}
    >
      <Animated.View style={StyleSheet.absoluteFill}>
        <PinchGestureHandler
          ref={pinchRef}
          simultaneousHandlers={panRef}
          onGestureEvent={onPinchEvent}
          onHandlerStateChange={onPinchStateChange}
        >
          <Animated.Image
            source={{ uri }}
            style={[
              s.viewerImage,
              {
                transform: [
                  { translateX: Animated.add(panX, gestureX) },
                  { translateY: Animated.add(panY, gestureY) },
                  { scale },
                ],
              },
            ]}
            resizeMode="contain"
            accessibilityLabel="Full screen image"
          />
        </PinchGestureHandler>
      </Animated.View>
    </PanGestureHandler>
  );
}

// ─── ChatScreen ───────────────────────────────────────────────────────────────

export default function ChatScreen({ route, navigation }) {
  const { roomCode } = route.params;
  const insets = useSafeAreaInsets();

  const [messages, setMessages]     = useState([]);
  const [olderMessages, setOlderMessages] = useState([]);
  const [loadingOlder, setLoadingOlder]   = useState(false);
  const [hasMoreOlder, setHasMoreOlder]   = useState(true);
  const [input, setInput]           = useState('');
  const [deviceId, setDeviceId]     = useState(null);
  const [clearedAt, setClearedAt]   = useState(0);
  const [isUploading, setUploading] = useState(false);
  const [isSending, setSending]     = useState(false);
  const [isRecording, setRecording] = useState(false);
  const [recSecs, setRecSecs]       = useState(0);
  const [optionsVisible, setOptionsVisible]           = useState(false);
  const [clearConfirmVisible, setClearConfirmVisible] = useState(false);
  // Unread divider: capture the last-read time once on entry so the divider
  // stays put for this visit even as we mark newer messages read.
  const [lastReadAt, setLastReadAt] = useState(null);
  const [notifyEnabled, setNotifyEnabled] = useState(true);
  const [replyingTo, setReplyingTo] = useState(null);
  const [viewerUrl, setViewerUrl]   = useState(null);
  const [menuMsg, setMenuMsg]       = useState(null);
  const recTimer    = useRef(null);
  const recMaxTimer = useRef(null);
  const swipeRefs   = useRef({});

  const showOptions  = useCallback(() => setOptionsVisible(true), []);
  const hideOptions  = useCallback(() => setOptionsVisible(false), []);

  const openReply  = useCallback((msg) => { setReplyingTo(msg); Vibration.vibrate(15); }, []);
  const cancelReply = useCallback(() => setReplyingTo(null), []);
  const openViewer  = useCallback((url) => setViewerUrl(url), []);
  const closeViewer = useCallback(() => setViewerUrl(null), []);
  const openMenu    = useCallback((msg) => setMenuMsg(msg), []);
  const closeMenu    = useCallback(() => setMenuMsg(null), []);

  const copyMessage = useCallback(() => {
    if (menuMsg?.text) Clipboard.setString(menuMsg.text);
    Vibration.vibrate(15);
    closeMenu();
  }, [menuMsg, closeMenu]);

  const replyFromMenu = useCallback(() => {
    if (menuMsg) openReply(menuMsg);
    closeMenu();
  }, [menuMsg, openReply, closeMenu]);

  // Leave room — messages are kept, this device just returns to setup
  const leaveRoom = useCallback(() => {
    hideOptions();
    clearRoomCode();
    navigation.replace('RoomSetup');
  }, [navigation, hideOptions]);

  const openClearConfirm = useCallback(() => {
    hideOptions();
    setClearConfirmVisible(true);
  }, [hideOptions]);

  const cancelClear = useCallback(() => setClearConfirmVisible(false), []);

  // Clear chat for me — hides existing messages on this device only.
  // Messages stay in Firebase, so the other member is unaffected.
  const confirmClear = useCallback(async () => {
    const ts = Date.now();
    await setClearedAtStorage(roomCode, ts).catch(() => {});
    setClearedAt(ts);
    setClearConfirmVisible(false);
  }, [roomCode]);

  // Back button → calculator (no deletion)
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      navigation.navigate('Calculator');
      return true;
    });
    return () => sub.remove();
  }, [navigation]);

  useEffect(() => {
    getDeviceId().then(setDeviceId);
    getClearedAt(roomCode).then(setClearedAt);
    getLastRead(roomCode).then(setLastReadAt);
    getNotifyEnabled().then(setNotifyEnabled);
    clearUnreadDot(); // opening the chat counts as having read it
    // Reset history pagination for the (possibly new) room.
    setOlderMessages([]);
    setHasMoreOlder(true);
  }, [roomCode]);

  useEffect(() => {
    if (!deviceId) return;
    const unsub = subscribeToMessages(roomCode, (msgs) => {
      setMessages(msgs);
    });
    return unsub;
  }, [roomCode, deviceId]);

  // While the chat is open, everything is considered read: persist the newest
  // message time so the next visit's "Unread" divider lands correctly.
  useEffect(() => {
    if (!messages.length) return;
    const newest = messages.reduce((m, x) => Math.max(m, x.clientTimestamp || 0), 0);
    if (newest) setLastRead(roomCode, newest).catch(() => {});
  }, [messages, roomCode]);

  const toggleNotify = useCallback(async () => {
    const next = !notifyEnabled;
    setNotifyEnabled(next);
    Vibration.vibrate(15);
    await setNotifyEnabledStorage(next).catch(() => {});
    if (!next) await clearUnreadDot();
    // Remote FCM registration (killed-app coverage) is wired once the native
    // messaging package is installed — see src/services/notifications.js.
  }, [notifyEnabled]);

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      if (recTimer.current)    clearInterval(recTimer.current);
      if (recMaxTimer.current) clearTimeout(recMaxTimer.current);
    };
  }, []);

  const handleSend = useCallback(async () => {
    const text = input.trim();
    if (!text || !deviceId || isSending) return;
    const replyTo = replyingTo
      ? { id: replyingTo.id, text: mediaPreviewLabel(replyingTo), sender: replyingTo.senderId }
      : null;
    setInput('');
    setReplyingTo(null);
    setSending(true);
    try {
      await sendMessage(roomCode, text, deviceId, undefined, replyTo);
    } catch {
      setInput(text); // restore unsent text
      if (replyTo) setReplyingTo(replyingTo);
      Alert.alert('Send failed', 'Message not delivered. Please try again.');
    } finally {
      setSending(false);
    }
  }, [input, roomCode, deviceId, isSending, replyingTo]);

  const sendMedia = useCallback(async (uri, mimeType, mediaType) => {
    if (!deviceId) return;
    setUploading(true);
    try {
      const { url, path } = await uploadMedia(roomCode, uri, mimeType);
      await sendMessage(roomCode, null, deviceId, { type: mediaType, url, path });
      Vibration.vibrate(30);
    } catch {
      Alert.alert('Upload failed', 'Could not send the file. Please try again.');
    } finally {
      setUploading(false);
    }
  }, [roomCode, deviceId]);

  const pickFromGallery = useCallback(() => {
    launchImageLibrary(
      { mediaType: 'mixed', quality: 0.8, videoQuality: 'medium' },
      (res) => {
        if (res.didCancel || res.errorCode) return;
        const asset = res.assets?.[0];
        if (!asset) return;
        const mime = asset.type || 'image/jpeg';
        sendMedia(asset.uri, mime, mime.startsWith('video') ? 'video' : 'image');
      },
    );
  }, [sendMedia]);

  const openCamera = useCallback(() => {
    launchCamera(
      { mediaType: 'mixed', quality: 0.8, videoQuality: 'medium', durationLimit: 60 },
      (res) => {
        if (res.didCancel || res.errorCode) return;
        const asset = res.assets?.[0];
        if (!asset) return;
        const mime = asset.type || 'image/jpeg';
        sendMedia(asset.uri, mime, mime.startsWith('video') ? 'video' : 'image');
      },
    );
  }, [sendMedia]);

  const startRecording = useCallback(async () => {
    try {
      setRecording(true);
      setRecSecs(0);
      await audioRecorderPlayer.startRecorder();
      recTimer.current = setInterval(() => setRecSecs((s) => s + 1), 1000);
      // Auto-stop at MAX_RECORD_SECS
      recMaxTimer.current = setTimeout(stopRecording, MAX_RECORD_SECS * 1000);
    } catch {
      setRecording(false);
      Alert.alert('Mic error', 'Could not access microphone.');
    }
  }, []);

  const stopRecording = useCallback(async () => {
    clearInterval(recTimer.current);
    clearTimeout(recMaxTimer.current);
    setRecording(false);
    try {
      const uri = await audioRecorderPlayer.stopRecorder();
      audioRecorderPlayer.removeRecordBackListener();
      if (uri) sendMedia(uri, 'audio/m4a', 'audio');
    } catch {
      Alert.alert('Recording error', 'Could not save the recording.');
    }
  }, [sendMedia]);

  const showAttachSheet = useCallback(() => {
    Alert.alert('Attach', null, [
      { text: 'Photo / Video Library', onPress: pickFromGallery },
      { text: 'Camera', onPress: openCamera },
      {
        text: isRecording
          ? `Stop Recording (${MAX_RECORD_SECS - recSecs}s left)`
          : 'Record Voice',
        onPress: isRecording ? stopRecording : startRecording,
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, [pickFromGallery, openCamera, isRecording, recSecs, startRecording, stopRecording]);

  // Backfilled history (older) + the live-subscribed window (newest 100),
  // deduped by id in case a page boundary ever overlaps.
  const allMessages = useMemo(() => {
    const byId = new Map();
    for (const m of olderMessages) byId.set(m.id, m);
    for (const m of messages) byId.set(m.id, m);
    return [...byId.values()].sort((a, b) => a.clientTimestamp - b.clientTimestamp);
  }, [olderMessages, messages]);

  // Fetches the next page of history once the user scrolls up past what's
  // already loaded. FlatList is inverted, so onEndReached fires at the
  // visual top — exactly when older messages are needed.
  const loadOlderMessages = useCallback(async () => {
    if (loadingOlder || !hasMoreOlder || !allMessages.length) return;
    setLoadingOlder(true);
    try {
      const oldest = allMessages[0].clientTimestamp;
      const { messages: older, hasMore } = await fetchOlderMessages(roomCode, oldest);
      if (older.length) setOlderMessages((prev) => [...older, ...prev]);
      setHasMoreOlder(hasMore);
    } catch {
      // Leave hasMoreOlder as-is; scrolling up again will simply retry.
    } finally {
      setLoadingOlder(false);
    }
  }, [roomCode, allMessages, loadingOlder, hasMoreOlder]);

  // messages arrive oldest→newest; the list is inverted so we feed it reversed.
  const visibleMessages = allMessages.filter((m) => m.clientTimestamp > clearedAt);
  // oldest message from the other person that arrived after our last visit
  const firstUnread = lastReadAt
    ? visibleMessages.find(
        (m) => m.clientTimestamp > lastReadAt && m.senderId !== deviceId,
      )
    : null;
  const firstUnreadId = firstUnread ? firstUnread.id : null;

  return (
    <KeyboardAvoidingView
      style={s.root}
      behavior="padding"
      keyboardVerticalOffset={0}
    >
      {/* Header — respects status bar height */}
      <View style={[s.header, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity
          onPress={() => navigation.navigate('Calculator')}
          hitSlop={16}
          style={s.headerBtn}
          accessibilityLabel="Back to calculator"
          accessibilityRole="button"
        >
          <Text style={s.backArrow}>‹</Text>
        </TouchableOpacity>
        <Text style={s.roomLabel}>#{roomCode}</Text>
        <View style={s.headerRight}>
          <TouchableOpacity
            onPress={toggleNotify}
            hitSlop={12}
            style={s.headerIconBtn}
            accessibilityLabel={notifyEnabled ? 'Notifications on, tap to hide' : 'Notifications off, tap to show'}
            accessibilityRole="button"
          >
            <Text style={[s.bellIcon, !notifyEnabled && s.bellIconOff]}>
              {notifyEnabled ? '🔔' : '🔕'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={showOptions}
            hitSlop={12}
            style={s.headerIconBtn}
            accessibilityLabel="Chat options"
            accessibilityRole="button"
          >
            <Text style={s.optionsBtn}>⋯</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Recording banner */}
      {isRecording && (
        <View style={s.recBanner}>
          <View style={s.recDot} />
          <Text style={s.recText}>
            Recording… {recSecs}s / {MAX_RECORD_SECS}s
          </Text>
          <TouchableOpacity onPress={stopRecording} hitSlop={12}>
            <Text style={s.recStop}>Send</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Message list */}
      <FlatList
        data={[...visibleMessages].reverse()}
        keyExtractor={(item) => item.id}
        inverted
        contentContainerStyle={s.list}
        keyboardShouldPersistTaps="handled"
        onEndReached={loadOlderMessages}
        onEndReachedThreshold={0.3}
        ListFooterComponent={
          loadingOlder ? (
            <View style={s.historyLoading}>
              <ActivityIndicator size="small" color={C.accent} />
            </View>
          ) : null
        }
        renderItem={({ item }) => (
          <>
            {item.id === firstUnreadId && (
              <View style={s.unreadDivider}>
                <View style={s.unreadLine} />
                <Text style={s.unreadLabel}>Unread</Text>
                <View style={s.unreadLine} />
              </View>
            )}
            <Swipeable
              ref={(ref) => { if (ref) swipeRefs.current[item.id] = ref; }}
              renderLeftActions={() => (
                <View style={s.swipeReplyAction}>
                  <Text style={s.swipeReplyIcon}>↩</Text>
                </View>
              )}
              onSwipeableWillOpen={() => {
                openReply(item);
                swipeRefs.current[item.id]?.close();
              }}
              friction={2}
              leftThreshold={40}
              overshootLeft={false}
            >
              <MessageBubble
                msg={item}
                isOwn={item.senderId === deviceId}
                deviceId={deviceId}
                onImagePress={openViewer}
                onLongPress={openMenu}
              />
            </Swipeable>
          </>
        )}
        ListEmptyComponent={
          <Text style={s.emptyHint}>No messages yet.</Text>
        }
      />

      {/* Upload indicator */}
      {isUploading && (
        <View style={s.uploadBar}>
          <ActivityIndicator size="small" color={C.accent} />
          <Text style={s.uploadText}>Uploading…</Text>
        </View>
      )}

      {/* Reply preview strip */}
      {replyingTo && (
        <View style={s.replyBar}>
          <View style={s.replyBarAccent} />
          <View style={s.replyBarBody}>
            <Text style={s.replyBarSender}>
              {replyingTo.senderId === deviceId ? 'You' : 'Them'}
            </Text>
            <Text style={s.replyBarText} numberOfLines={1}>
              {mediaPreviewLabel(replyingTo)}
            </Text>
          </View>
          <TouchableOpacity
            onPress={cancelReply}
            hitSlop={12}
            style={s.replyBarClose}
            accessibilityLabel="Cancel reply"
            accessibilityRole="button"
          >
            <Text style={s.replyBarCloseText}>✕</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Input bar — sits above gesture nav bar */}
      <View style={[s.inputBar, { paddingBottom: Math.max(insets.bottom + 8, 20) }]}>
        <TouchableOpacity
          onPress={showAttachSheet}
          style={s.attachBtn}
          hitSlop={8}
          accessibilityLabel="Attach media"
          accessibilityRole="button"
        >
          <Text style={s.attachIcon}>+</Text>
        </TouchableOpacity>
        <TextInput
          style={s.textInput}
          value={input}
          onChangeText={setInput}
          placeholder="Message"
          placeholderTextColor={C.placeholder}
          multiline
          maxLength={1000}
          returnKeyType="send"
          onSubmitEditing={handleSend}
          blurOnSubmit={false}
        />
        <TouchableOpacity
          onPress={handleSend}
          disabled={!input.trim() || isSending}
          style={[s.sendBtn, (!input.trim() || isSending) && s.sendBtnDisabled]}
          accessibilityLabel="Send message"
          accessibilityRole="button"
        >
          {isSending
            ? <ActivityIndicator size="small" color={C.accent} />
            : <Text style={s.sendArrow}>↑</Text>}
        </TouchableOpacity>
      </View>

      {/* Options bottom sheet */}
      <Modal
        visible={optionsVisible}
        transparent
        animationType="fade"
        onRequestClose={hideOptions}
        statusBarTranslucent
      >
        <View style={s.modalRoot}>
          <Pressable style={StyleSheet.absoluteFill} onPress={hideOptions} />
          <View style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={s.sheetGroup}>
              <TouchableOpacity
                onPress={() => { toggleNotify(); }}
                style={s.sheetRow}
                activeOpacity={0.6}
                accessibilityRole="button"
              >
                <Text style={s.sheetRowText}>
                  {notifyEnabled ? 'Hide notifications' : 'Show notifications'}
                </Text>
              </TouchableOpacity>
              <View style={s.sheetDivider} />
              <TouchableOpacity
                onPress={openClearConfirm}
                style={s.sheetRow}
                activeOpacity={0.6}
                accessibilityRole="button"
              >
                <Text style={s.sheetRowTextDestructive}>Clear chat for me</Text>
              </TouchableOpacity>
              <View style={s.sheetDivider} />
              <TouchableOpacity
                onPress={leaveRoom}
                style={s.sheetRow}
                activeOpacity={0.6}
                accessibilityRole="button"
              >
                <Text style={s.sheetRowText}>Leave room</Text>
              </TouchableOpacity>
            </View>
            <View style={[s.sheetGroup, s.sheetCancelGroup]}>
              <TouchableOpacity
                onPress={hideOptions}
                style={s.sheetRow}
                activeOpacity={0.6}
                accessibilityRole="button"
              >
                <Text style={s.sheetRowTextCancel}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Clear chat confirmation */}
      <Modal
        visible={clearConfirmVisible}
        transparent
        animationType="fade"
        onRequestClose={cancelClear}
        statusBarTranslucent
      >
        <View style={s.modalRootCenter}>
          <Pressable style={StyleSheet.absoluteFill} onPress={cancelClear} />
          <View style={s.dialog}>
            <Text style={s.dialogTitle}>Clear chat?</Text>
            <Text style={s.dialogBody}>
              This clears the conversation on your device only. Messages stay
              for the other person and can't be recovered here.
            </Text>
            <View style={s.dialogActions}>
              <TouchableOpacity onPress={cancelClear} hitSlop={8} activeOpacity={0.6}>
                <Text style={s.dialogCancel}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={confirmClear} hitSlop={8} activeOpacity={0.6}>
                <Text style={s.dialogDestructive}>Clear</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Message long-press menu */}
      <Modal
        visible={!!menuMsg}
        transparent
        animationType="fade"
        onRequestClose={closeMenu}
        statusBarTranslucent
      >
        <View style={s.modalRoot}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeMenu} />
          <View style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={s.sheetGroup}>
              {menuMsg?.text && (
                <>
                  <TouchableOpacity
                    onPress={copyMessage}
                    style={s.sheetRow}
                    activeOpacity={0.6}
                    accessibilityRole="button"
                  >
                    <Text style={s.sheetRowText}>Copy</Text>
                  </TouchableOpacity>
                  <View style={s.sheetDivider} />
                </>
              )}
              <TouchableOpacity
                onPress={replyFromMenu}
                style={s.sheetRow}
                activeOpacity={0.6}
                accessibilityRole="button"
              >
                <Text style={s.sheetRowText}>Reply</Text>
              </TouchableOpacity>
            </View>
            <View style={[s.sheetGroup, s.sheetCancelGroup]}>
              <TouchableOpacity
                onPress={closeMenu}
                style={s.sheetRow}
                activeOpacity={0.6}
                accessibilityRole="button"
              >
                <Text style={s.sheetRowTextCancel}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Full-screen image viewer */}
      <Modal
        visible={!!viewerUrl}
        transparent
        animationType="fade"
        onRequestClose={closeViewer}
        statusBarTranslucent
      >
        <GestureHandlerRootView style={s.viewerRoot}>
          {viewerUrl && <ZoomableImage uri={viewerUrl} />}
          <TouchableOpacity
            onPress={closeViewer}
            hitSlop={16}
            style={[s.viewerClose, { top: insets.top + 12 }]}
            accessibilityLabel="Close image"
            accessibilityRole="button"
          >
            <Text style={s.viewerCloseText}>✕</Text>
          </TouchableOpacity>
        </GestureHandlerRootView>
      </Modal>
    </KeyboardAvoidingView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.border,
  },
  headerBtn: { minWidth: 44, justifyContent: 'center' },
  backArrow: { color: C.accent, fontSize: 34 },
  roomLabel: {
    color: C.textSecondary,
    fontSize: 15,
    letterSpacing: 2,
    fontWeight: '600',
  },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headerIconBtn: { minWidth: 34, alignItems: 'center', justifyContent: 'center' },
  bellIcon: { fontSize: 18 },
  bellIconOff: { opacity: 0.5 },
  optionsBtn: { color: C.accent, fontSize: 28, lineHeight: 28, textAlign: 'right' },

  unreadDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginVertical: 10,
    paddingHorizontal: 8,
  },
  unreadLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: C.accent, opacity: 0.5 },
  unreadLabel: { color: C.accent, fontSize: 11, fontWeight: '700', letterSpacing: 1 },

  recBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.recBanner,
    paddingHorizontal: 18,
    paddingVertical: 10,
    gap: 12,
  },
  recDot:  { width: 10, height: 10, borderRadius: 5, backgroundColor: C.error },
  recText: { color: C.error, flex: 1, fontSize: 14 },
  recStop: { color: C.accent, fontSize: 14, fontWeight: '600' },

  list: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    flexGrow: 1,
    justifyContent: 'flex-end',
  },
  emptyHint: {
    color: C.textDim,
    fontSize: 14,
    textAlign: 'center',
    marginTop: 60,
  },
  historyLoading: {
    paddingVertical: 16,
    alignItems: 'center',
  },

  bubble: {
    maxWidth: MAX_BUBBLE_WIDTH,
    borderRadius: 20,
    paddingVertical: 8,
    paddingHorizontal: 14,
    marginVertical: 3,
    overflow: 'hidden',
  },
  ownBubble: {
    alignSelf: 'flex-end',
    backgroundColor: C.ownBubble,
    borderBottomRightRadius: 5,
  },
  theirBubble: {
    alignSelf: 'flex-start',
    backgroundColor: C.theirBubble,
    borderBottomLeftRadius: 5,
  },

  msgText: { fontSize: 16, lineHeight: 22 },
  ownText:   { color: '#000' },
  theirText: { color: C.textPrimary },
  linkText:    { textDecorationLine: 'underline', color: C.accent },
  linkTextOwn: { textDecorationLine: 'underline', color: '#000' },

  quoteBlock: {
    borderLeftWidth: 3,
    borderLeftColor: C.accent,
    paddingLeft: 8,
    marginBottom: 6,
  },
  quoteSender: {
    fontSize: 12,
    fontWeight: '700',
    color: C.accent,
  },
  quoteSenderOwn: { color: 'rgba(0,0,0,0.55)' },
  quoteText: {
    fontSize: 13,
    color: C.textSecondary,
  },
  quoteTextOwn: { color: 'rgba(0,0,0,0.5)' },

  bubbleMeta: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  timeText:    { fontSize: 10, color: 'rgba(255,255,255,0.45)' },
  timeTextOwn: { color: 'rgba(0,0,0,0.38)' },
  sentMark:    { fontSize: 10, color: 'rgba(0,0,0,0.38)' },

  mediaImage: { width: 200, height: 200, borderRadius: 12 },

  videoRow:      { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  videoIcon:     { fontSize: 22, color: C.textPrimary },
  videoLabel:    { color: C.textPrimary, fontSize: 14 },
  videoLabelOwn: { color: '#000' },

  audioRow:     { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  audioIcon:    { fontSize: 22, color: C.textPrimary },
  audioIconOwn: { color: '#000' },
  audioDur:     { fontSize: 14, color: C.textSecondary },
  audioDurOwn:  { color: '#000' },

  uploadBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 8,
    backgroundColor: '#111',
  },
  uploadText: { color: C.textSecondary, fontSize: 13 },

  swipeReplyAction: {
    justifyContent: 'center',
    alignItems: 'center',
    width: 60,
  },
  swipeReplyIcon: { fontSize: 22, color: C.accent },

  replyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: C.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.border,
  },
  replyBarAccent: {
    width: 3,
    alignSelf: 'stretch',
    backgroundColor: C.accent,
    borderRadius: 2,
    marginRight: 10,
  },
  replyBarBody: { flex: 1 },
  replyBarSender: { color: C.accent, fontSize: 12, fontWeight: '700' },
  replyBarText:   { color: C.textSecondary, fontSize: 13, marginTop: 1 },
  replyBarClose:  { paddingHorizontal: 6, paddingVertical: 4 },
  replyBarCloseText: { color: C.textSecondary, fontSize: 15 },

  viewerRoot: {
    flex: 1,
    backgroundColor: '#000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  viewerImage: { width: '100%', height: '100%' },
  viewerClose: {
    position: 'absolute',
    right: 16,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  viewerCloseText: { color: '#fff', fontSize: 18 },

  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingTop: 10,
    paddingHorizontal: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.border,
    backgroundColor: C.bg,
  },
  attachBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: C.surface,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
    marginBottom: 2,
  },
  attachIcon: { color: C.accent, fontSize: 24, fontWeight: '300', lineHeight: 26 },
  textInput: {
    flex: 1,
    backgroundColor: C.surface,
    color: C.textPrimary,
    fontSize: 16,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 11,
    maxHeight: 130,
    marginRight: 8,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: C.accent,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 1,
  },
  sendBtnDisabled: { backgroundColor: C.border },
  sendArrow: { color: '#000', fontSize: 21, fontWeight: '700' },

  // Options bottom sheet
  // Backdrop is a separate sibling Pressable (see JSX) so it can never
  // steal the touch responder from the buttons it contains.
  modalRoot: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  modalRootCenter: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
  },
  sheet: {
    paddingHorizontal: 12,
    paddingTop: 8,
  },
  sheetGroup: {
    backgroundColor: C.surface,
    borderRadius: 14,
    overflow: 'hidden',
  },
  sheetCancelGroup: {
    marginTop: 8,
  },
  sheetDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: C.border,
  },
  sheetRow: {
    paddingVertical: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetRowText: {
    color: C.textPrimary,
    fontSize: 17,
    fontWeight: '500',
  },
  sheetRowTextDestructive: {
    color: C.error,
    fontSize: 17,
    fontWeight: '500',
  },
  sheetRowTextCancel: {
    color: C.accent,
    fontSize: 17,
    fontWeight: '700',
  },

  // Centered confirmation dialog
  dialog: {
    alignSelf: 'center',
    width: '84%',
    backgroundColor: C.surface,
    borderRadius: 16,
    padding: 22,
  },
  dialogTitle: {
    color: C.textPrimary,
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 10,
  },
  dialogBody: {
    color: C.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 24,
  },
  dialogActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 24,
  },
  dialogCancel: {
    color: C.textSecondary,
    fontSize: 15,
    fontWeight: '600',
  },
  dialogDestructive: {
    color: C.error,
    fontSize: 15,
    fontWeight: '700',
  },
});
