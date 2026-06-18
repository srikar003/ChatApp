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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';
import AudioRecorderPlayer from 'react-native-audio-recorder-player';
import { getDeviceId, clearRoomCode } from '../utils/storage';
import {
  subscribeToMessages,
  sendMessage,
  deleteAllMessages,
  purgeStaleMessages,
  uploadMedia,
} from '../services/firebase';

const audioRecorderPlayer = new AudioRecorderPlayer();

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
    <TouchableOpacity onPress={toggle} style={s.audioRow} activeOpacity={0.7}>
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

function MessageBubble({ msg, isOwn }) {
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
        <TouchableOpacity
          onPress={() => Linking.openURL(msg.mediaUrl)}
          activeOpacity={0.8}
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
        {msg.text}
      </Text>
    );
  };

  return (
    <View style={[s.bubble, isOwn ? s.ownBubble : s.theirBubble]}>
      {renderContent()}
      {isOwn && (
        <Text style={s.sentMark}>sent</Text>
      )}
    </View>
  );
}

// ─── ChatScreen ───────────────────────────────────────────────────────────────

export default function ChatScreen({ route, navigation }) {
  const { roomCode } = route.params;
  const insets = useSafeAreaInsets();

  const [messages, setMessages]     = useState([]);
  const [input, setInput]           = useState('');
  const [deviceId, setDeviceId]     = useState(null);
  const [isUploading, setUploading] = useState(false);
  const [isRecording, setRecording] = useState(false);
  const [recSecs, setRecSecs]       = useState(0);
  const recTimer = useRef(null);

  // Leave the room — delete all messages (Snapchat: messages die when you exit)
  const leaveRoom = useCallback(async () => {
    clearRoomCode();
    await deleteAllMessages(roomCode).catch(() => {});
    navigation.replace('RoomSetup');
  }, [roomCode, navigation]);

  // Back button → calculator (without deleting messages — just hides the chat)
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      navigation.navigate('Calculator');
      return true;
    });
    return () => sub.remove();
  }, [navigation]);

  useEffect(() => {
    getDeviceId().then(setDeviceId);
    purgeStaleMessages(roomCode).catch(() => {}); // clean up crash orphans
  }, [roomCode]);

  useEffect(() => {
    if (!deviceId) return;
    const unsub = subscribeToMessages(roomCode, (msgs) => {
      setMessages(msgs);
    });
    return unsub;
  }, [roomCode, deviceId]);

  // Clean up recording timer on unmount
  useEffect(() => {
    return () => {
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
      {
        text: isRecording ? 'Stop Recording' : 'Record Voice',
        onPress: isRecording ? stopRecording : startRecording,
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, [pickFromGallery, openCamera, isRecording, startRecording, stopRecording]);

  return (
    <KeyboardAvoidingView
      style={s.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={0}
    >
      {/* Header — respects status bar height */}
      <View style={[s.header, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity
          onPress={() => navigation.navigate('Calculator')}
          hitSlop={16}
          style={s.headerBtn}
        >
          <Text style={s.backArrow}>‹</Text>
        </TouchableOpacity>
        <Text style={s.roomLabel}>#{roomCode}</Text>
        <TouchableOpacity onPress={leaveRoom} hitSlop={16} style={s.headerBtn}>
          <Text style={s.leaveBtn}>Leave</Text>
        </TouchableOpacity>
      </View>

      {/* Recording banner */}
      {isRecording && (
        <View style={s.recBanner}>
          <View style={s.recDot} />
          <Text style={s.recText}>Recording… {recSecs}s</Text>
          <TouchableOpacity onPress={stopRecording} hitSlop={12}>
            <Text style={s.recStop}>Send</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Message list */}
      <FlatList
        data={[...messages].reverse()}
        keyExtractor={(item) => item.id}
        inverted
        contentContainerStyle={s.list}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <MessageBubble msg={item} isOwn={item.senderId === deviceId} />
        )}
        ListEmptyComponent={
          <Text style={s.emptyHint}>Messages vanish when you leave.</Text>
        }
      />

      {/* Upload indicator */}
      {isUploading && (
        <View style={s.uploadBar}>
          <ActivityIndicator size="small" color="#ff9f0a" />
          <Text style={s.uploadText}>Uploading…</Text>
        </View>
      )}

      {/* Input bar — sits above gesture nav bar */}
      <View style={[s.inputBar, { paddingBottom: Math.max(16, insets.bottom) }]}>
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
          // Android multiline swallows Enter; this re-enables it as send
          onKeyPress={({ nativeEvent }) => {
            if (nativeEvent.key === 'Enter') handleSend();
          }}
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

// ─── Styles ───────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0a0a0a' },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#2a2a2a',
  },
  headerBtn: { minWidth: 44, justifyContent: 'center' },
  backArrow: { color: '#ff9f0a', fontSize: 34 },
  roomLabel: {
    color: '#888',
    fontSize: 15,
    letterSpacing: 2,
    fontWeight: '600',
  },
  leaveBtn: { color: '#555', fontSize: 15, textAlign: 'right' },

  recBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1a0000',
    paddingHorizontal: 18,
    paddingVertical: 10,
    gap: 12,
  },
  recDot:  { width: 10, height: 10, borderRadius: 5, backgroundColor: '#ff3b30' },
  recText: { color: '#ff3b30', flex: 1, fontSize: 14 },
  recStop: { color: '#ff9f0a', fontSize: 14, fontWeight: '600' },

  list: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    flexGrow: 1,
    justifyContent: 'flex-end',
  },
  emptyHint: {
    color: '#2a2a2a',
    fontSize: 14,
    textAlign: 'center',
    marginTop: 60,
  },

  bubble: {
    maxWidth: '78%',
    borderRadius: 20,
    paddingVertical: 10,
    paddingHorizontal: 16,
    marginVertical: 4,
    overflow: 'hidden',
  },
  ownBubble: {
    alignSelf: 'flex-end',
    backgroundColor: '#ff9f0a',
    borderBottomRightRadius: 5,
  },
  theirBubble: {
    alignSelf: 'flex-start',
    backgroundColor: '#1e1e1e',
    borderBottomLeftRadius: 5,
  },

  msgText: { fontSize: 16, lineHeight: 22 },
  ownText:   { color: '#000' },
  theirText: { color: '#fff' },

  sentMark: {
    fontSize: 11,
    color: 'rgba(0,0,0,0.38)',
    textAlign: 'right',
    marginTop: 3,
  },

  mediaImage: { width: 220, height: 220, borderRadius: 12 },

  videoRow:      { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  videoIcon:     { fontSize: 22, color: '#fff' },
  videoLabel:    { color: '#fff', fontSize: 14 },
  videoLabelOwn: { color: '#000' },

  audioRow:     { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  audioIcon:    { fontSize: 22, color: '#fff' },
  audioIconOwn: { color: '#000' },
  audioDur:     { fontSize: 14, color: '#aaa' },
  audioDurOwn:  { color: '#000' },

  uploadBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 8,
    backgroundColor: '#111',
  },
  uploadText: { color: '#888', fontSize: 13 },

  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingTop: 10,
    paddingHorizontal: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#2a2a2a',
    backgroundColor: '#0a0a0a',
  },
  attachBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#1c1c1e',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
    marginBottom: 2,
  },
  attachIcon: { color: '#ff9f0a', fontSize: 24, fontWeight: '300', lineHeight: 26 },
  textInput: {
    flex: 1,
    backgroundColor: '#1c1c1e',
    color: '#fff',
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
    backgroundColor: '#ff9f0a',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 1,
  },
  sendBtnDisabled: { backgroundColor: '#2a2a2a' },
  sendArrow: { color: '#000', fontSize: 21, fontWeight: '700' },
});
