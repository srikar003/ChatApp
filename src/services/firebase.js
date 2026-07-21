import { initializeApp } from 'firebase/app';
import {
  getFirestore,
  collection,
  addDoc,
  deleteDoc,
  doc,
  setDoc,
  query,
  onSnapshot,
  serverTimestamp,
  orderBy,
  limitToLast,
  endBefore,
  getDocs,
} from 'firebase/firestore';
import {
  getStorage,
  ref as storageRef,
  uploadBytes,
  getDownloadURL,
  deleteObject,
} from 'firebase/storage';
import firebaseConfig from '../../firebaseConfig';
import { encryptMessage, decryptMessage } from '../utils/crypto';

const app = initializeApp(firebaseConfig);
const db  = getFirestore(app);
const storage = getStorage(app);

function messagesRef(roomCode) {
  return collection(db, 'rooms', roomCode.toUpperCase(), 'messages');
}

// ─── Firestore ────────────────────────────────────────────────────────────────

const PAGE_SIZE = 50;

function mapMessageDoc(d, roomCode) {
  const data = d.data();
  return {
    id:              d.id,
    senderId:        data.senderId,
    clientTimestamp: data.clientTimestamp || 0,
    text:      data.text      ? decryptMessage(data.text,      roomCode) : null,
    mediaType: data.mediaType || null,
    mediaUrl:  data.mediaUrl  ? decryptMessage(data.mediaUrl,  roomCode) : null,
    mediaPath: data.mediaPath ? decryptMessage(data.mediaPath, roomCode) : null,
    replyTo: data.replyToId
      ? {
          id:     decryptMessage(data.replyToId, roomCode),
          text:   data.replyToText ? decryptMessage(data.replyToText, roomCode) : '',
          sender: data.replyToSender || null,
        }
      : null,
  };
}

export function subscribeToMessages(roomCode, onMessages) {
  // orderBy + limitToLast(100) deterministically keeps the newest 100 docs.
  // A bare limit(100) with no orderBy can return an arbitrary 100 (effectively
  // sorted by random doc ID), silently dropping fresh messages once a room
  // passes 100 docs. Single-field orderBy needs no composite index. Anything
  // older than this live window is backfilled on demand by fetchOlderMessages.
  const q = query(messagesRef(roomCode), orderBy('clientTimestamp', 'asc'), limitToLast(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const msgs = snapshot.docs
        .map((d) => mapMessageDoc(d, roomCode))
        .sort((a, b) => a.clientTimestamp - b.clientTimestamp);
      onMessages(msgs);
    },
    (err) => console.error('[firebase] onSnapshot error:', err),
  );
}

// One-time fetch of the page of messages immediately older than
// `beforeTimestamp`, for backfilling history as the user scrolls up past the
// live-subscribed window. Returns fewer than PAGE_SIZE messages once the
// start of the room's history has been reached.
export async function fetchOlderMessages(roomCode, beforeTimestamp, pageSize = PAGE_SIZE) {
  const q = query(
    messagesRef(roomCode),
    orderBy('clientTimestamp', 'asc'),
    endBefore(beforeTimestamp),
    limitToLast(pageSize),
  );
  const snapshot = await getDocs(q);
  const messages = snapshot.docs
    .map((d) => mapMessageDoc(d, roomCode))
    .sort((a, b) => a.clientTimestamp - b.clientTimestamp);
  return { messages, hasMore: messages.length === pageSize };
}

export async function sendMessage(roomCode, text, senderId, mediaInfo, replyTo) {
  try {
    await addDoc(messagesRef(roomCode), {
      text:            text          ? encryptMessage(text,          roomCode) : null,
      senderId,
      clientTimestamp: Date.now(),
      timestamp:       serverTimestamp(),
      mediaType: mediaInfo?.type || null,
      mediaUrl:  mediaInfo?.url  ? encryptMessage(mediaInfo.url,  roomCode) : null,
      mediaPath: mediaInfo?.path ? encryptMessage(mediaInfo.path, roomCode) : null,
      replyToId:     replyTo ? encryptMessage(replyTo.id, roomCode)   : null,
      replyToText:   replyTo ? encryptMessage(replyTo.text, roomCode) : null,
      replyToSender: replyTo ? replyTo.sender                          : null,
    });
  } catch (err) {
    console.error('[firebase] sendMessage error:', err);
    throw err;
  }
}

export async function deleteMessage(roomCode, messageId, mediaPath) {
  if (mediaPath) await deleteMedia(mediaPath).catch(() => {});
  const ref = doc(db, 'rooms', roomCode.toUpperCase(), 'messages', messageId);
  await deleteDoc(ref);
}

// Delete every message in a room (utility; not called automatically anymore).
export async function deleteAllMessages(roomCode) {
  const snap = await getDocs(messagesRef(roomCode));
  await Promise.all(
    snap.docs.map((d) => {
      const mp = d.data().mediaPath
        ? decryptMessage(d.data().mediaPath, roomCode)
        : null;
      if (mp) deleteMedia(mp).catch(() => {});
      return deleteDoc(d.ref);
    }),
  );
}

// ─── Device registration (for push notifications) ───────────────────────────
// One doc per device in a room holds its FCM token + notify preference. The
// Cloud Function reads these to decide who to push (skipping the sender and any
// muted device). Storing the token is safe: encryption keys never leave devices.
function deviceRef(roomCode, deviceId) {
  return doc(db, 'rooms', roomCode.toUpperCase(), 'devices', deviceId);
}

export async function registerDevice(roomCode, deviceId, token, notifyEnabled) {
  await setDoc(
    deviceRef(roomCode, deviceId),
    { token, notifyEnabled: !!notifyEnabled, updatedAt: Date.now() },
    { merge: true },
  );
}

export async function setDeviceNotify(roomCode, deviceId, notifyEnabled) {
  await setDoc(
    deviceRef(roomCode, deviceId),
    { notifyEnabled: !!notifyEnabled, updatedAt: Date.now() },
    { merge: true },
  );
}

// ─── Firebase Storage ─────────────────────────────────────────────────────────

export async function uploadMedia(roomCode, uri, mimeType) {
  const ext  = mimeType.split('/')[1]?.split(';')[0] || 'bin';
  const name = `${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  const path = `rooms/${roomCode.toUpperCase()}/${name}`;
  const sRef = storageRef(storage, path);

  const response = await fetch(uri);
  const blob     = await response.blob();

  await uploadBytes(sRef, blob, { contentType: mimeType });
  const url = await getDownloadURL(sRef);
  return { url, path };
}

async function deleteMedia(path) {
  if (!path) return;
  await deleteObject(storageRef(storage, path)).catch(() => {});
}
