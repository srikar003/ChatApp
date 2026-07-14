import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  Vibration,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { hasPin, savePin, verifyPin } from '../utils/storage';
import { getRoomCode } from '../utils/storage';

// ─── layout ──────────────────────────────────────────────────────────────────
const ROWS = [
  ['AC', '±', '%', '÷'],
  ['7',  '8', '9', '×'],
  ['4',  '5', '6', '−'],
  ['1',  '2', '3', '+'],
  ['0',  '.',  '⌫', '='],
];
const OPS = ['÷', '×', '−', '+'];

export default function CalculatorScreen({ navigation }) {
  const insets = useSafeAreaInsets();

  const [display, setDisplay]               = useState('0');
  const [prevValue, setPrevValue]           = useState(null);
  const [operator, setOperator]             = useState(null);
  const [waitingForOperand, setWaiting]     = useState(false);
  const [pinReady, setPinReady]             = useState(false);
  const [pinExists, setPinExists]           = useState(false);
  const [setupMode, setSetupMode]           = useState(false);
  const [setupStep, setSetupStep]           = useState(1); // 1=enter, 2=confirm
  const [setupFirst, setSetupFirst]         = useState('');

  useEffect(() => {
    hasPin().then((exists) => {
      setPinExists(exists);
      setPinReady(true);
      if (!exists) setSetupMode(true);
    });
  }, []);

  // ── calculator core ────────────────────────────────────────────────────────

  const inputDigit = (digit) => {
    if (waitingForOperand) {
      setDisplay(String(digit));
      setWaiting(false);
    } else {
      setDisplay((prev) => (prev === '0' ? String(digit) : prev + digit));
    }
  };

  const inputDecimal = () => {
    if (waitingForOperand) { setDisplay('0.'); setWaiting(false); return; }
    if (!display.includes('.')) setDisplay((prev) => prev + '.');
  };

  const inputOperator = (op) => {
    const current = parseFloat(display);
    if (prevValue !== null && !waitingForOperand) {
      const result = compute(prevValue, current, operator);
      const str = formatResult(result);
      setDisplay(str);
      setPrevValue(parseFloat(str));
    } else {
      setPrevValue(current);
    }
    setOperator(op);
    setWaiting(true);
  };

  const compute = (a, b, op) => {
    switch (op) {
      case '+': return a + b;
      case '−': return a - b;
      case '×': return a * b;
      case '÷': return b !== 0 ? a / b : 0;
      default:  return b;
    }
  };

  const formatResult = (n) => {
    if (!isFinite(n)) return '0';
    const s = parseFloat(n.toFixed(9)).toString();
    return s.length > 10 ? parseFloat(n.toPrecision(8)).toString() : s;
  };

  const pressAC = () => {
    setDisplay('0');
    setPrevValue(null);
    setOperator(null);
    setWaiting(false);
  };

  const pressBackspace = () => {
    setDisplay((prev) => (prev.length > 1 ? prev.slice(0, -1) : '0'));
  };

  const pressPercent = () => setDisplay(formatResult(parseFloat(display) / 100));
  const pressSign    = () => setDisplay(formatResult(parseFloat(display) * -1));

  // ── secret PIN equals handler ──────────────────────────────────────────────

  const pressEquals = async () => {
    if (!pinReady) return;

    const rawInput = display;

    if (setupMode) {
      if (!rawInput.match(/^\d{4,8}$/)) {
        normalEquals();
        return;
      }
      if (setupStep === 1) {
        setSetupFirst(rawInput);
        setSetupStep(2);
        setDisplay('0');
        return;
      }
      if (setupStep === 2) {
        if (rawInput === setupFirst) {
          await savePin(rawInput);
          setPinExists(true);
          setSetupMode(false);
          Vibration.vibrate(100);
          openChat();
        } else {
          setSetupStep(1);
          setSetupFirst('');
          setDisplay('E');
          setTimeout(() => setDisplay('0'), 800);
        }
        return;
      }
    }

    const ok = await verifyPin(rawInput);
    if (ok) {
      Vibration.vibrate(50);
      openChat();
      setDisplay('0');
    } else {
      normalEquals();
    }
  };

  const openChat = async () => {
    const room = await getRoomCode();
    if (room) {
      navigation.navigate('Chat', { roomCode: room });
    } else {
      navigation.navigate('RoomSetup');
    }
  };

  const normalEquals = () => {
    if (prevValue !== null && operator && !waitingForOperand) {
      const result = compute(prevValue, parseFloat(display), operator);
      setDisplay(formatResult(result));
      setPrevValue(null);
      setOperator(null);
      setWaiting(true);
    }
  };

  // ── button handler ─────────────────────────────────────────────────────────

  const handleButton = (btn) => {
    if ('0123456789'.includes(btn)) return inputDigit(btn);
    if (btn === '.')  return inputDecimal();
    if (OPS.includes(btn)) return inputOperator(btn);
    if (btn === '=')  return pressEquals();
    if (btn === 'AC') return pressAC();
    if (btn === '⌫')  return pressBackspace();
    if (btn === '%')  return pressPercent();
    if (btn === '±')  return pressSign();
  };

  const isFuncBtn = (btn) => ['AC', '±', '%', '⌫'].includes(btn);
  const isOpBtn   = (btn) => OPS.includes(btn) || btn === '=';

  const getSubtitle = () => {
    if (!setupMode) return '';
    if (setupStep === 1) return 'Type your secret PIN, then =';
    return 'Type it again, then =';
  };

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor="#000" />

      {/* Display — respects status bar / notch */}
      <View style={[s.display, { paddingTop: insets.top + 12 }]}>
        {setupMode ? (
          <Text style={s.hint}>{getSubtitle()}</Text>
        ) : null}
        <Text style={s.displayText} numberOfLines={1} adjustsFontSizeToFit>
          {display}
        </Text>
      </View>

      {/* Buttons — respects gesture nav bar */}
      <View style={[s.pad, { paddingBottom: Math.max(insets.bottom + 12, 24) }]}>
        {ROWS.map((row, ri) => (
          <View key={ri} style={s.row}>
            {row.map((btn) => (
              <TouchableOpacity
                key={btn}
                onPress={() => handleButton(btn)}
                activeOpacity={0.6}
                style={[
                  s.btn,
                  isFuncBtn(btn) && s.funcBtn,
                  isOpBtn(btn)   && s.opBtn,
                ]}
                accessibilityLabel={btn}
                accessibilityRole="button"
              >
                <Text style={[
                  s.btnLabel,
                  isFuncBtn(btn) && s.funcLabel,
                  isOpBtn(btn)   && s.opLabel,
                ]}>
                  {btn}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

const BTN_SIZE = 78;

const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000',
  },
  display: {
    flex: 1,
    justifyContent: 'flex-end',
    paddingHorizontal: 24,
    paddingBottom: 12,
  },
  hint: {
    color: '#444',
    fontSize: 13,
    textAlign: 'right',
    marginBottom: 4,
  },
  displayText: {
    color: '#fff',
    fontSize: 72,
    fontWeight: '200',
    textAlign: 'right',
  },
  pad: {
    paddingHorizontal: 12,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  btn: {
    width: BTN_SIZE,
    height: BTN_SIZE,
    borderRadius: BTN_SIZE / 2,
    backgroundColor: '#333',
    justifyContent: 'center',
    alignItems: 'center',
  },
  funcBtn: { backgroundColor: '#a5a5a5' },
  opBtn:   { backgroundColor: '#ff9f0a' },
  btnLabel: {
    color: '#fff',
    fontSize: 30,
    fontWeight: '400',
  },
  funcLabel: { color: '#000', fontWeight: '600' },
  opLabel:   { color: '#fff', fontWeight: '500' },
});
