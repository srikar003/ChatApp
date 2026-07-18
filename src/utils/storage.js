import AsyncStorage from '@react-native-async-storage/async-storage';
import CryptoJS from 'crypto-js';

const KEYS = {
  PIN: '@secret_pin',
  ROOM: '@room_code',
  DEVICE_ID: '@device_id',
  HISTORY: '@calc_history',
  NOTIFY: '@notify_enabled',
};

// PIN stored as SHA-256 hash
export async function savePin(pin) {
  const hashed = CryptoJS.SHA256(pin).toString();
  await AsyncStorage.setItem(KEYS.PIN, hashed);
}

export async function verifyPin(pin) {
  const stored = await AsyncStorage.getItem(KEYS.PIN);
  if (!stored) return false;
  const hashed = CryptoJS.SHA256(pin).toString();
  return hashed === stored;
}

export async function hasPin() {
  const stored = await AsyncStorage.getItem(KEYS.PIN);
  return stored !== null;
}

export async function saveRoomCode(code) {
  await AsyncStorage.setItem(KEYS.ROOM, code.toUpperCase());
}

export async function getRoomCode() {
  return AsyncStorage.getItem(KEYS.ROOM);
}

export async function clearRoomCode() {
  await AsyncStorage.removeItem(KEYS.ROOM);
}

// Per-device "cleared before" timestamp — hides older messages locally only.
// Keyed per room so clearing one room doesn't affect another.
const clearedKey = (code) => `@cleared_at_${code.toUpperCase()}`;

export async function getClearedAt(roomCode) {
  const v = await AsyncStorage.getItem(clearedKey(roomCode));
  return v ? Number(v) : 0;
}

export async function setClearedAt(roomCode, ts) {
  await AsyncStorage.setItem(clearedKey(roomCode), String(ts));
}

// ── Calculator history ───────────────────────────────────────────────────────
// A ring of recent { expr, result } entries, newest first, capped at 50.
const HISTORY_MAX = 50;

export async function getHistory() {
  try {
    const raw = await AsyncStorage.getItem(KEYS.HISTORY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export async function pushHistory(expr, result) {
  const list = await getHistory();
  list.unshift({ expr, result, ts: Date.now() });
  await AsyncStorage.setItem(KEYS.HISTORY, JSON.stringify(list.slice(0, HISTORY_MAX)));
}

export async function clearHistory() {
  await AsyncStorage.removeItem(KEYS.HISTORY);
}

// ── Notification toggle (per-device show/hide of the unread dot) ──────────────
// Defaults to ON so a first-time user still gets alerted.
export async function getNotifyEnabled() {
  const v = await AsyncStorage.getItem(KEYS.NOTIFY);
  return v === null ? true : v === '1';
}

export async function setNotifyEnabled(enabled) {
  await AsyncStorage.setItem(KEYS.NOTIFY, enabled ? '1' : '0');
}

// ── Per-room last-read timestamp — drives the in-chat "Unread" divider ────────
const lastReadKey = (code) => `@last_read_${code.toUpperCase()}`;

export async function getLastRead(roomCode) {
  const v = await AsyncStorage.getItem(lastReadKey(roomCode));
  return v ? Number(v) : 0;
}

export async function setLastRead(roomCode, ts) {
  await AsyncStorage.setItem(lastReadKey(roomCode), String(ts));
}

// Stable random device ID generated once on first launch
export async function getDeviceId() {
  let id = await AsyncStorage.getItem(KEYS.DEVICE_ID);
  if (!id) {
    id = Math.random().toString(36).slice(2) + Date.now().toString(36);
    await AsyncStorage.setItem(KEYS.DEVICE_ID, id);
  }
  return id;
}
