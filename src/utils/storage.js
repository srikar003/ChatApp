import AsyncStorage from '@react-native-async-storage/async-storage';
import CryptoJS from 'crypto-js';

const KEYS = {
  PIN: '@secret_pin',
  ROOM: '@room_code',
  DEVICE_ID: '@device_id',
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

// Stable random device ID generated once on first launch
export async function getDeviceId() {
  let id = await AsyncStorage.getItem(KEYS.DEVICE_ID);
  if (!id) {
    id = Math.random().toString(36).slice(2) + Date.now().toString(36);
    await AsyncStorage.setItem(KEYS.DEVICE_ID, id);
  }
  return id;
}
