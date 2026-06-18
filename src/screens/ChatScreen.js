import React, { useState, useEffect, useRef, useCallback } from 'react';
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
} from 'react-native';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';
import AudioRecorderPlayer from 'react-native-audio-recorder-player';
import { getDeviceId, clearRoomCode } from '../utils/storage';
import {
  subscribeToMessages,
  sendMessage,
  markMessageSeen,
  deleteMessage,
  purgeStaleMessages,
  uploadMedia,
} from '../services/firebase';

const VANISH_DELAY = 5000;
const audioRecorderPlayer = new AudioRecorderPlayer();

// ─── MessageBubble ────────────────────────────────────────────────────────────

function AudioBubble({ url, isOwn }) {
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [dur, setDur] = useState(0);

  const toggle = useCallback(async () => {
    if (playing) {
      await audioRecorderPlayer.stopPlayer();
      audioRecorderPlayer.removePlayBackListener();
      setPlaying(false);
    } else {
      setPlaying(true);
      await audioRecorderPlayer.startPlayer(url);
      audioRecorderPlayer.addPlayBackListener((e) => {
        setPos(e.currentPosition);
        setDur(e.duration);
        if (e.currentPosition >= e.duration) {
          audioRecorderPlayer.stopPlayer();
          audioRecorderPlayer.removePlayBackListener();
          setPlaying(false);
          setPos(0);
        }
      });
    }
  }, [playing, url]);

  const secs = dur > 0 ? Math.ceil((dur - pos) / 1000) : '—';

  return (
    <TouchableOpacity onPress={toggle} style={[s.audioBubbleInner, isOwn && s.audioBubbleOwn]}>
      <Text style={[s.audioIcon, isOwn && s.audioIconOwn]}>{playing ? '⏸' : '▶'}</Text>
      <Text style={[s.audioDur, isOwn && s.audioDurOwn]}>{playing ? `${secs}s` : 'voice'}</Text>
    </TouchableOpacity>
  );
}

function MessageBubble({ msg, isOwn }) {
  const [secsLeft, setSecsLeft] = useState(null);

  useEffect(() => {
    if (!msg.seenAt) return;
    const tick = () => {
      const remaining = Math.max(0, VANISH_DELAY - (Date.now() - msg.seenAt));
      setSecsLeft(Math.ceil(remaining / 1000));
    };
    tick();
    const iv = setInterval(tick, 250);
    return () => clearInterval(iv);
  }, [msg.seenAt]);

  const isSeen   = msg.seenAt !== null && msg.seenAt !== undefined;
  const isVanish = isSeen && secsLeft !== null;

  const renderContent = () => {
    if (msg.mediaType === 'image' && msg.mediaUrl) {
      return (
        <Image
          source={{ uri: msg.mediaUrl }}
          style={s.mediaImage}
          resizeMode="cover"
        />
      );
    }
    if (msg.mediaType === 'video' && msg.mediaUrl) {
      return (
        <TouchableOpacity onPress={() => Linking.openURL(msg.mediaUrl)}>
          <View style={s.videoBubble}>
            <Text style={s.videoIcon}>▶</Text>
            <Text style={[s.videoLabel, isOwn && s.videoLabelOwn]}>Video</Text>
          </View>
        </TouchableOpacity>
      );
    }
    if (msg.mediaType === 'audio' && msg.mediaUrl) {
      return <AudioBubble url={msg.mediaUrl} isOwn={isOwn} />;
    }
    return (
      <Text style={[s.msgText, isOwn ? s.ownText : s.theirText]}>
        {msg.text}
      </Text>
    );
  };

  return (
    <View style={[s.bubble, isOwn ? s.ownBubble : s.theirBubble]}>
      {renderContent()}
      {isVanish && (
        <Text style={[s.countdown, isOwn ? s.countdownOwn : s.countdownTheir]}>
          {secsLeft > 0 ? `${secsLeft}s` : '✓'}
        </Text>
      )}
      {isOwn && !isSeen && (
        <Text style={s.sentMark}>sent</Text>
      )}
    </View>
  );
}

// ─── ChatScreen ───────────────────────────────────────────────────────────────

export default function ChatScreen({ route, navigation }) {
  const { roomCode } = route.params;
  const [messages, setMessages]     = useState([]);
  const [input, setInput]           = useState('');
  const [deviceId, setDeviceId]     = useState(null);
  const [isUploading, setUploading] = useState(false);
  const [isRecording, setRecording] = useState(false);
  const [recSecs, setRecSecs]       = useState(0);
  const timers    = useRef({});
  const recTimer  = useRef(null);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      navigation.navigate('Calculator');
      return true;
    });
    return () => sub.remove();
  }, [navigation]);

  useEffect(() => {
    getDeviceId().then(setDeviceId);
    purgeStaleMessages(roomCode).catch(() => {});
  }, [roomCode]);

  useEffect(() => {
    if (!deviceId) return;
    const unsub = subscribeToMessages(roomCode, (msgs) => {
      setMessages(msgs);
      msgs
        .filter((m) => m.senderId !== deviceId && !m.seenAt)
        .forEach((m) => markMessageSeen(roomCode, m.id).catch(() => {}));
    });
    return unsub;
  }, [roomCode, deviceId]);

  useEffect(() => {
    messages.forEach((msg) => {
      if (msg.seenAt && !timers.current[msg.id]) {
        const delay = Math.max(0, VANISH_DELAY - (Date.now() - msg.seenAt));
        timers.current[msg.id] = setTimeout(() => {
          deleteMessage(roomCode, msg.id, msg.mediaPath).catch(() => {});
          delete timers.current[msg.id];
        }, delay);
      }
    });
  }, [messages, roomCode]);

  useEffect(() => {
    return () => {
      Object.values(timers.current).forEach(clearTimeout);
      if (recTimer.current) clearInterval(recTimer.current);
    };
  }, []);

  const handleSend = useCallback(async () => {
    const text = input.trim();
    if (!text || !deviceId) return;
    setInput('');
    await sendMessage(roomCode, text, deviceId).catch(() => {});
  }, [input, roomCode, deviceId]);

  const sendMedia = useCallback(async (uri, mimeType, mediaType) => {
    if (!deviceId) return;
    setUploading(true);
    try {
      const { url, path } = await uploadMedia(roomCode, uri, mimeType);
      await sendMessage(roomCode, null, deviceId, { type: mediaType, url, path });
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
        const mediaType = mime.startsWith('video') ? 'video' : 'image';
        sendMedia(asset.uri, mime, mediaType);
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
        const mediaType = mime.startsWith('video') ? 'video' : 'image';
        sendMedia(asset.uri, mime, mediaType);
      },
    );
  }, [sendMedia]);

  const startRecording = useCallback(async () => {
    try {
      setRecording(true);
      setRecSecs(0);
      await audioRecorderPlayer.startRecorder();
      recTimer.current = setInterval(() => setRecSecs((s) => s + 1), 1000);
    } catch {
      setRecording(false);
      Alert.alert('Mic error', 'Could not access microphone.');
    }
  }, []);

  const stopRecording = useCallback(async () => {
    clearInterval(recTimer.current);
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
      { text: isRecording ? 'Stop Recording' : 'Record Voice', onPress: isRecording ? stopRecording : startRecording },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, [pickFromGallery, openCamera, isRecording, startRecording, stopRecording]);

  const leaveRoom = () => {
    clearRoomCode();
    navigation.replace('RoomSetup');
  };

  return (
    <KeyboardAvoidingView
      style={s.root}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={0}
    >
      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity onPress={() => navigation.navigate('Calculator')} hitSlop={16}>
          <Text style={s.backArrow}>‹</Text>
        </TouchableOpacity>
        <Text style={s.roomLabel}>#{roomCode}</Text>
        <TouchableOpacity onPress={leaveRoom} hitSlop={16}>
          <Text style={s.leaveBtn}>Leave</Text>
        </TouchableOpacity>
      </View>

      {/* Recording indicator */}
      {isRecording && (
        <View style={s.recBanner}>
          <View style={s.recDot} />
          <Text style={s.recText}>Recording… {recSecs}s</Text>
          <TouchableOpacity onPress={stopRecording} hitSlop={12}>
            <Text style={s.recStop}>Send</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Messages */}
      <FlatList
        data={[...messages].reverse()}
        keyExtractor={(item) => item.id}
        inverted
        contentContainerStyle={s.list}
        renderItem={({ item }) => (
          <MessageBubble msg={item} isOwn={item.senderId === deviceId} />
        )}
        ListEmptyComponent={
          <Text style={s.emptyHint}>Messages vanish after being read.</Text>
        }
      />

      {/* Upload indicator */}
      {isUploading && (
        <View style={s.uploadBar}>
          <ActivityIndicator size="small" color="#ff9f0a" />
          <Text style={s.uploadText}>Uploading…</Text>
        </View>
      )}

      {/* Input bar */}
      <View style={s.inputBar}>
        <TouchableOpacity onPress={showAttachSheet} style={s.attachBtn} hitSlop={8}>
          <Text style={s.attachIcon}>+</Text>
        </TouchableOpacity>
        <TextInput
          style={s.textInput}
          value={input}
          onChangeText={setInput}
          placeholder="Message"
          placeholderTextColor="#555"
          multiline
          maxLength={1000}
          returnKeyType="send"
          onSubmitEditing={handleSend}
          blurOnSubmit={false}
        />
        <TouchableOpacity
          onPress={handleSend}
          disabled={!input.trim()}
          style={[s.sendBtn, !input.trim() && s.sendBtnDisabled]}
        >
          <Text style={s.sendArrow}>↑</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0a0a0a' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 48,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#1e1e1e',
  },
  backArrow: { color: '#ff9f0a', fontSize: 32, lineHeight: 32 },
  roomLabel: { color: '#888', fontSize: 14, letterSpacing: 2, fontWeight: '600' },
  leaveBtn:  { color: '#555', fontSize: 14 },

  recBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1a0000',
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 10,
  },
  recDot:  { width: 10, height: 10, borderRadius: 5, backgroundColor: '#ff3b30' },
  recText: { color: '#ff3b30', flex: 1, fontSize: 14 },
  recStop: { color: '#ff9f0a', fontSize: 14, fontWeight: '600' },

  list: {
    paddingHorizontal: 12,
    paddingVertical: 16,
    flexGrow: 1,
    justifyContent: 'flex-end',
  },
  emptyHint: { color: '#333', fontSize: 13, textAlign: 'center', marginTop: 60 },

  bubble: {
    maxWidth: '78%',
    borderRadius: 18,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginVertical: 3,
    overflow: 'hidden',
  },
  ownBubble: {
    alignSelf: 'flex-end',
    backgroundColor: '#ff9f0a',
    borderBottomRightRadius: 4,
  },
  theirBubble: {
    alignSelf: 'flex-start',
    backgroundColor: '#222',
    borderBottomLeftRadius: 4,
  },

  msgText: { fontSize: 16, lineHeight: 22 },
  ownText:   { color: '#000' },
  theirText: { color: '#fff' },

  mediaImage: { width: 200, height: 200, borderRadius: 10 },

  videoBubble: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  videoIcon:  { fontSize: 20, color: '#fff' },
  videoLabel: { color: '#fff', fontSize: 15 },
  videoLabelOwn: { color: '#000' },

  audioBubbleInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 2,
  },
  audioBubbleOwn: {},
  audioIcon:    { fontSize: 22, color: '#fff' },
  audioIconOwn: { color: '#000' },
  audioDur:     { fontSize: 14, color: '#ccc' },
  audioDurOwn:  { color: '#000' },

  countdown:      { fontSize: 10, textAlign: 'right', marginTop: 3 },
  countdownOwn:   { color: 'rgba(0,0,0,0.5)' },
  countdownTheir: { color: 'rgba(255,255,255,0.4)' },
  sentMark: { fontSize: 10, color: 'rgba(0,0,0,0.4)', textAlign: 'right', marginTop: 2 },

  uploadBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 6,
    backgroundColor: '#111',
  },
  uploadText: { color: '#888', fontSize: 13 },

  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    padding: 10,
    paddingBottom: 20,
    borderTopWidth: 1,
    borderTopColor: '#1e1e1e',
    backgroundColor: '#0a0a0a',
  },
  attachBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#1c1c1e',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
    marginBottom: 2,
  },
  attachIcon: { color: '#ff9f0a', fontSize: 22, fontWeight: '300', lineHeight: 24 },
  textInput: {
    flex: 1,
    backgroundColor: '#1c1c1e',
    color: '#fff',
    fontSize: 16,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    maxHeight: 120,
    marginRight: 8,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#ff9f0a',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sendBtnDisabled: { backgroundColor: '#333' },
  sendArrow: { color: '#000', fontSize: 20, fontWeight: '700' },
});
