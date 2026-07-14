import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  StyleSheet,
  Alert,
  KeyboardAvoidingView,
  Keyboard,
  Clipboard,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { saveRoomCode } from '../utils/storage';
import { C } from '../theme/colors';

export default function RoomSetupScreen({ navigation }) {
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState(false);
  const insets = useSafeAreaInsets();

  const generate = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let result = '';
    for (let i = 0; i < 6; i++) {
      result += chars[Math.floor(Math.random() * chars.length)];
    }
    setCode(result);
    setCopied(false);
  };

  const copyCode = () => {
    if (!code.trim()) return;
    Clipboard.setString(code.trim());
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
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
    <KeyboardAvoidingView style={s.root} behavior="padding">
      <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
        <View style={[s.inner, { paddingBottom: Math.max(insets.bottom + 24, 40) }]}>
          <Text style={s.title}>Room Code</Text>
          <Text style={s.sub}>
            Both people must enter the same code.{'\n'}Share it over a call or in person.
          </Text>

          <View style={s.inputRow}>
            <TextInput
              style={s.input}
              value={code}
              onChangeText={(t) => { setCode(t.toUpperCase()); setCopied(false); }}
              placeholder="e.g. ALPHA7"
              placeholderTextColor={C.placeholder}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={12}
            />
            {code.trim().length > 0 && (
              <TouchableOpacity
                onPress={copyCode}
                style={s.copyBtn}
                hitSlop={8}
                accessibilityLabel="Copy room code"
                accessibilityRole="button"
              >
                <Text style={s.copyLabel}>{copied ? '✓' : 'Copy'}</Text>
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity
            style={s.generateBtn}
            onPress={generate}
            accessibilityLabel="Generate random room code"
            accessibilityRole="button"
          >
            <Text style={s.generateLabel}>Generate random code</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[s.joinBtn, !code.trim() && s.joinBtnDisabled]}
            onPress={join}
            disabled={!code.trim()}
            accessibilityLabel="Enter room"
            accessibilityRole="button"
          >
            <Text style={s.joinLabel}>Enter Room</Text>
          </TouchableOpacity>
        </View>
      </TouchableWithoutFeedback>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.surface,
  },
  inner: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 32,
    paddingTop: 32,
  },
  title: {
    color: C.textPrimary,
    fontSize: 28,
    fontWeight: '600',
    marginBottom: 10,
  },
  sub: {
    color: C.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 32,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    gap: 10,
  },
  input: {
    flex: 1,
    backgroundColor: C.surface2,
    color: C.textPrimary,
    fontSize: 22,
    letterSpacing: 4,
    padding: 16,
    borderRadius: 12,
    textAlign: 'center',
  },
  copyBtn: {
    backgroundColor: C.surface2,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 60,
  },
  copyLabel: {
    color: C.accent,
    fontSize: 14,
    fontWeight: '600',
  },
  generateBtn: {
    alignItems: 'center',
    marginBottom: 32,
    paddingVertical: 8,
  },
  generateLabel: {
    color: C.accent,
    fontSize: 15,
  },
  joinBtn: {
    backgroundColor: C.accent,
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
