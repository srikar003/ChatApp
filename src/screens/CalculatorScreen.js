import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  StatusBar,
  Vibration,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  hasPin, savePin, verifyPin, getRoomCode,
  getHistory, pushHistory, clearHistory,
} from '../utils/storage';
import { evaluate, formatNumber } from '../utils/calc';
import { C } from '../theme/colors';

// ─── keypad definitions ───────────────────────────────────────────────────────
const SCI_ROWS = [
  ['sin', 'cos', 'tan', '√'],
  ['ln', 'log', 'xʸ', 'x²'],
  ['π', 'e', 'n!', '( )'],
];
const STD_ROWS = [
  ['AC', '±', '%', '÷'],
  ['7', '8', '9', '×'],
  ['4', '5', '6', '−'],
  ['1', '2', '3', '+'],
  ['0', '.', '⌫', '='],
];
const OPS = ['÷', '×', '−', '+'];

// small helpers on the raw expression string (display glyphs, no separators)
const endsWithOperator = (e) => /[+\-−×÷^]$/.test(e);
const currentOperand = (e) => {
  const m = e.match(/[0-9.]*$/);
  return m ? m[0] : '';
};

// add thousands separators to number runs, leave operators/glyphs intact
const prettyExpr = (e) =>
  e.replace(/\d+(\.\d+)?/g, (m) => {
    const [i, d] = m.split('.');
    return i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (d ? '.' + d : '');
  });

export default function CalculatorScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();

  const [expr, setExpr] = useState('');
  const [lastResult, setLastResult] = useState(null); // raw string of last '=' result
  const [justEvaluated, setJustEvaluated] = useState(false);
  const [error, setError] = useState(false);

  const [deg, setDeg] = useState(true);
  const [sci, setSci] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [history, setHistory] = useState([]);

  const [pinReady, setPinReady] = useState(false);
  const [setupMode, setSetupMode] = useState(false);
  const [setupStep, setSetupStep] = useState(1);
  const [setupFirst, setSetupFirst] = useState('');

  useEffect(() => {
    hasPin().then((exists) => {
      setPinReady(true);
      if (!exists) setSetupMode(true);
    });
    getHistory().then(setHistory);
  }, []);

  const buzz = () => Vibration.vibrate(10);

  // ── live preview: best-effort evaluation of the current expression ──────────
  const preview = useCallback(() => {
    if (!expr) return '0';
    let s = expr;
    while (s.length) {
      try { return formatNumber(evaluate(s, { deg })); } catch { s = s.slice(0, -1); }
    }
    return '0';
  }, [expr, deg]);

  const mainText = error
    ? 'Error'
    : justEvaluated && lastResult !== null
      ? formatNumber(Number(lastResult))
      : preview();

  const exprText = justEvaluated ? '' : prettyExpr(expr);

  // ── input handling on the expression string ─────────────────────────────────
  // Handlers compute from the current (closure) state and write once, so we
  // never nest setState calls inside an updater.
  const commit = (next) => { setExpr(next); setJustEvaluated(false); setError(false); };

  // token: string to append. fromResult=true continues from the last '=' result
  // (for postfix ops like x², xʸ, n!, %); otherwise a fresh start after '='.
  const append = (token, fromResult = false) => {
    let e = error ? '' : expr;
    if (justEvaluated) e = fromResult ? (lastResult ?? '') : '';
    commit(e + token);
  };

  const inputDigit = (d) => { buzz(); append(d); };

  const inputDecimal = () => {
    buzz();
    if (justEvaluated || error) { commit('0.'); return; }
    const operand = currentOperand(expr);
    if (operand.includes('.')) return;
    commit(expr + (operand === '' ? '0.' : '.'));
  };

  const inputOperator = (op) => {
    buzz();
    let e = error ? '' : expr;
    if (justEvaluated) e = lastResult ?? '';
    if (e === '') { if (op === '−') commit('−'); return; } // leading minus only
    if (endsWithOperator(e)) { commit(e.slice(0, -1) + op); return; } // swap operator
    commit(e + op);
  };

  const inputSign = () => {
    buzz();
    let e = error ? '' : expr;
    if (justEvaluated) e = lastResult ?? '';
    // toggle a unary minus (ASCII '-') in front of the current operand. Binary
    // subtraction uses '−' (U+2212), so the two never collide.
    const m = e.match(/(.*?)(-?)([0-9.]+)$/);
    if (m) { const [, head, minus, num] = m; commit(head + (minus ? '' : '-') + num); }
    else commit(e === '' ? '-' : e);
  };

  const inputParen = () => {
    buzz();
    let e = error ? '' : expr;
    if (justEvaluated) e = '';
    const opens = (e.match(/\(/g) || []).length;
    const closes = (e.match(/\)/g) || []).length;
    const wantClose = opens > closes && /[0-9.)]/.test(e.slice(-1));
    commit(e + (wantClose ? ')' : '('));
  };

  const inputFunc = (label) => {
    buzz();
    const map = {
      'sin': 'sin(', 'cos': 'cos(', 'tan': 'tan(',
      'ln': 'ln(', 'log': 'log(', '√': '√(',
      'x²': '^2', 'xʸ': '^', 'π': 'π', 'e': 'e', 'n!': '!',
    };
    const tok = map[label] ?? label;
    append(tok, ['^2', '^', '!'].includes(tok)); // postfix ops continue from result
  };

  const pressAC = () => {
    buzz();
    setExpr('');
    setLastResult(null);
    setJustEvaluated(false);
    setError(false);
  };

  const pressBackspace = () => {
    buzz();
    if (error) { pressAC(); return; }
    const e = justEvaluated ? (lastResult ?? '') : expr;
    setExpr(e.slice(0, -1));
    setJustEvaluated(false);
  };

  // ── the secret '=' handler (unlock) + normal evaluation ─────────────────────
  const pressEquals = async () => {
    buzz();
    if (!pinReady) return;
    const rawInput = expr;

    if (setupMode) {
      if (!rawInput.match(/^\d{4,8}$/)) { doEvaluate(); return; }
      if (setupStep === 1) {
        setSetupFirst(rawInput);
        setSetupStep(2);
        setExpr('');
        return;
      }
      if (rawInput === setupFirst) {
        await savePin(rawInput);
        setSetupMode(false);
        Vibration.vibrate(100);
        openChat();
        setExpr('');
      } else {
        setSetupStep(1);
        setSetupFirst('');
        setError(true);
        setExpr('');
      }
      return;
    }

    if (rawInput.match(/^\d{4,8}$/) && (await verifyPin(rawInput))) {
      Vibration.vibrate(50);
      openChat();
      setExpr('');
      setJustEvaluated(false);
      return;
    }

    doEvaluate();
  };

  const doEvaluate = () => {
    if (!expr) return;
    try {
      const val = evaluate(expr, { deg });
      const raw = String(parseFloat(val.toFixed(10)));
      pushHistory(prettyExpr(expr), formatNumber(val)).then(getHistory).then(setHistory);
      setLastResult(raw);
      setExpr(raw);
      setJustEvaluated(true);
      setError(false);
    } catch {
      setError(true);
    }
  };

  const openChat = async () => {
    const room = await getRoomCode();
    navigation.navigate(room ? 'Chat' : 'RoomSetup', room ? { roomCode: room } : undefined);
  };

  const onHistoryTap = (item) => {
    buzz();
    setExpr(item.result.replace(/,/g, ''));
    setJustEvaluated(false);
    setShowHistory(false);
  };

  const onClearHistory = () => {
    clearHistory().then(() => setHistory([]));
  };

  // ── rendering ───────────────────────────────────────────────────────────────
  const renderKey = (label) => {
    const isOp = OPS.includes(label) || label === '=';
    const isFunc = ['AC', '±', '%', '⌫'].includes(label);
    const isSci = !isOp && !isFunc && !/^[0-9.]$/.test(label);
    // highlight the pending operator like iOS
    const activeOp = isOp && !justEvaluated && endsWithOperator(expr) &&
      expr.slice(-1) === label;

    const onPress = () => {
      if (/^[0-9]$/.test(label)) return inputDigit(label);
      if (label === '.') return inputDecimal();
      if (OPS.includes(label)) return inputOperator(label);
      if (label === '=') return pressEquals();
      if (label === 'AC') return pressAC();
      if (label === '⌫') return pressBackspace();
      if (label === '%') { buzz(); return append('%', true); }
      if (label === '±') return inputSign();
      if (label === '( )') return inputParen();
      return inputFunc(label);
    };

    return (
      <TouchableOpacity
        key={label}
        onPress={onPress}
        activeOpacity={0.6}
        style={[
          s.key,
          isFunc && s.funcKey,
          isSci && s.sciKey,
          isOp && s.opKey,
          activeOp && s.activeOpKey,
        ]}
        accessibilityLabel={label}
        accessibilityRole="button"
      >
        <Text style={[
          s.keyLabel,
          isFunc && s.funcLabel,
          isSci && s.sciLabel,
          isOp && s.opLabel,
          activeOp && s.activeOpLabel,
          isSci && label.length > 2 && s.sciLabelSmall,
        ]}>
          {label}
        </Text>
      </TouchableOpacity>
    );
  };

  const subtitle = setupMode
    ? (setupStep === 1 ? 'Enter a secret PIN, then =' : 'Confirm your PIN, then =')
    : '';

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <StatusBar barStyle="light-content" backgroundColor={C.calcBg} />

      {/* top bar: history / deg-rad / scientific toggle */}
      <View style={s.topBar}>
        <TouchableOpacity
          onPress={() => { buzz(); setShowHistory((v) => !v); }}
          style={s.topBtn}
          accessibilityLabel="History"
        >
          <Text style={s.topBtnText}>{showHistory ? '×' : '⟲'}</Text>
        </TouchableOpacity>
        <View style={{ flex: 1 }} />
        <TouchableOpacity
          onPress={() => { buzz(); setDeg((v) => !v); }}
          style={s.topBtn}
          accessibilityLabel="Toggle degrees or radians"
        >
          <Text style={s.topBtnText}>{deg ? 'DEG' : 'RAD'}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => { buzz(); setSci((v) => !v); }}
          style={[s.topBtn, sci && s.topBtnActive]}
          accessibilityLabel="Scientific keys"
        >
          <Text style={[s.topBtnText, sci && s.topBtnActiveText]}>ƒx</Text>
        </TouchableOpacity>
      </View>

      {/* display */}
      <View style={s.display}>
        {subtitle ? <Text style={s.hint}>{subtitle}</Text> : null}
        {exprText ? (
          <Text style={s.exprText} numberOfLines={1} adjustsFontSizeToFit>{exprText}</Text>
        ) : null}
        <Text style={s.mainText} numberOfLines={1} adjustsFontSizeToFit>{mainText}</Text>
      </View>

      {/* history panel OR keypad */}
      {showHistory ? (
        <View style={s.historyPanel}>
          <View style={s.historyHeader}>
            <Text style={s.historyTitle}>History</Text>
            {history.length > 0 ? (
              <TouchableOpacity onPress={onClearHistory}>
                <Text style={s.historyClear}>Clear</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          <ScrollView style={{ flex: 1 }}>
            {history.length === 0 ? (
              <Text style={s.historyEmpty}>No calculations yet</Text>
            ) : history.map((h, i) => (
              <TouchableOpacity key={i} style={s.historyRow} onPress={() => onHistoryTap(h)}>
                <Text style={s.historyExpr} numberOfLines={1}>{h.expr}</Text>
                <Text style={s.historyResult} numberOfLines={1}>= {h.result}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      ) : (
        <View style={[s.pad, { paddingBottom: Math.max(insets.bottom + 10, 20) }]}>
          {sci && SCI_ROWS.map((row, ri) => (
            <View key={'sci' + ri} style={s.row}>{row.map(renderKey)}</View>
          ))}
          {STD_ROWS.map((row, ri) => (
            <View key={ri} style={[s.row, sci && s.rowCompact]}>{row.map(renderKey)}</View>
          ))}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.calcBg },

  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 8,
    height: 44,
  },
  topBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginLeft: 8,
    borderRadius: 14,
  },
  topBtnActive: { backgroundColor: C.accent },
  topBtnText: { color: C.textSecondary, fontSize: 15, fontWeight: '600' },
  topBtnActiveText: { color: '#000' },

  display: {
    flex: 1,
    justifyContent: 'flex-end',
    paddingHorizontal: 24,
    paddingBottom: 8,
  },
  hint: { color: C.textDim, fontSize: 13, textAlign: 'right', marginBottom: 6 },
  exprText: { color: C.textSecondary, fontSize: 26, textAlign: 'right', marginBottom: 4 },
  mainText: { color: C.textPrimary, fontSize: 68, fontWeight: '200', textAlign: 'right' },

  pad: { paddingHorizontal: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 },
  rowCompact: { marginBottom: 9 },

  key: {
    flex: 1,
    aspectRatio: 1,
    marginHorizontal: 6,
    borderRadius: 100,
    backgroundColor: C.calcBtn,
    justifyContent: 'center',
    alignItems: 'center',
  },
  funcKey: { backgroundColor: C.calcFunc },
  sciKey: { backgroundColor: '#2a2a2c', aspectRatio: 1.6 },
  opKey: { backgroundColor: C.calcOp },
  activeOpKey: { backgroundColor: '#fff' },

  keyLabel: { color: C.textPrimary, fontSize: 30, fontWeight: '400' },
  funcLabel: { color: '#000', fontWeight: '600' },
  sciLabel: { color: C.accent, fontSize: 22, fontWeight: '500' },
  sciLabelSmall: { fontSize: 17 },
  opLabel: { color: '#fff', fontWeight: '500' },
  activeOpLabel: { color: C.accent },

  historyPanel: { flex: 2, paddingHorizontal: 24, paddingBottom: 20 },
  historyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.border,
  },
  historyTitle: { color: C.textPrimary, fontSize: 18, fontWeight: '600' },
  historyClear: { color: C.accent, fontSize: 15 },
  historyEmpty: { color: C.textMuted, fontSize: 15, textAlign: 'center', marginTop: 40 },
  historyRow: {
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.border,
  },
  historyExpr: { color: C.textSecondary, fontSize: 16, textAlign: 'right' },
  historyResult: { color: C.textPrimary, fontSize: 24, textAlign: 'right', marginTop: 2 },
});
