import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { saveRoomCode } from '../utils/storage';

export default function RoomSetupScreen({ navigation }) {
  const [code, setCode] = useState('');

  const generate = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let result = '';
    for (let i = 0; i < 6; i++) {
      result += chars[Math.floor(Math.random() * chars.length)];
    }
    setCode(result);
  };

  const join = async () => {
    const trimmed = code.trim().toUpperCase();
    if (trimmed.length < 4) {
      Alert.alert('', 'Room code must be at least 4 characters.');
      return;
    }
    await saveRoomCode(trimmed);
    navigation.replace('Chat', { roomCode: trimmed });
  };

  return (
    <KeyboardAvoidingView
      style={s.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={s.inner}>
        <Text style={s.title}>Room Code</Text>
        <Text style={s.sub}>
          Both people must enter the same code.{'\n'}Share it over a call or in person.
        </Text>

        <TextInput
          style={s.input}
          value={code}
          onChangeText={(t) => setCode(t.toUpperCase())}
          placeholder="e.g. ALPHA7"
          placeholderTextColor="#555"
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={12}
        />

        <TouchableOpacity style={s.generateBtn} onPress={generate}>
          <Text style={s.generateLabel}>Generate random code</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[s.joinBtn, !code.trim() && s.joinBtnDisabled]}
          onPress={join}
          disabled={!code.trim()}
        >
          <Text style={s.joinLabel}>Enter Room</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#111',
  },
  inner: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  title: {
    color: '#fff',
    fontSize: 28,
    fontWeight: '600',
    marginBottom: 10,
  },
  sub: {
    color: '#666',
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 32,
  },
  input: {
    backgroundColor: '#222',
    color: '#fff',
    fontSize: 22,
    letterSpacing: 4,
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
    textAlign: 'center',
  },
  generateBtn: {
    alignItems: 'center',
    marginBottom: 32,
    paddingVertical: 8,
  },
  generateLabel: {
    color: '#ff9f0a',
    fontSize: 15,
  },
  joinBtn: {
    backgroundColor: '#ff9f0a',
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
  },
  joinBtnDisabled: {
    opacity: 0.4,
  },
  joinLabel: {
    color: '#000',
    fontSize: 18,
    fontWeight: '700',
  },
});
