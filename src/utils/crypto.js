import CryptoJS from 'crypto-js';
import { APP_SECRET } from '../../firebaseConfig';

function deriveKey(roomCode) {
  return CryptoJS.SHA256(APP_SECRET + roomCode.toUpperCase()).toString();
}

export function encryptMessage(text, roomCode) {
  const key = deriveKey(roomCode);
  return CryptoJS.AES.encrypt(text, key).toString();
}

export function decryptMessage(ciphertext, roomCode) {
  try {
    const key = deriveKey(roomCode);
    const bytes = CryptoJS.AES.decrypt(ciphertext, key);
    return bytes.toString(CryptoJS.enc.Utf8) || '[unable to decrypt]';
  } catch {
    return '[unable to decrypt]';
  }
}
