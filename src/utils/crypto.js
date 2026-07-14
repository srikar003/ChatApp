import CryptoJS from 'crypto-js';
import { APP_SECRET } from '../../firebaseConfig';

// Derive a deterministic key+IV so crypto-js never needs crypto.getRandomValues()
function deriveKeyAndIV(roomCode) {
  const keyHex = CryptoJS.SHA256(APP_SECRET + roomCode.toUpperCase()).toString();
  const ivHex  = CryptoJS.SHA256(keyHex).toString().slice(0, 32); // 128-bit IV
  return {
    key: CryptoJS.enc.Hex.parse(keyHex),
    iv:  CryptoJS.enc.Hex.parse(ivHex),
  };
}

export function encryptMessage(text, roomCode) {
  const { key, iv } = deriveKeyAndIV(roomCode);
  return CryptoJS.AES.encrypt(text, key, { iv }).toString();
}

export function decryptMessage(ciphertext, roomCode) {
  try {
    const { key, iv } = deriveKeyAndIV(roomCode);
    const bytes = CryptoJS.AES.decrypt(ciphertext, key, { iv });
    return bytes.toString(CryptoJS.enc.Utf8) || '[unable to decrypt]';
  } catch {
    return '[unable to decrypt]';
  }
}
