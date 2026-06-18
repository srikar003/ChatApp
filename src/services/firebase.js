import { initializeApp } from 'firebase/app';
import {
  getFirestore,
  collection,
  addDoc,
  deleteDoc,
  doc,
  query,
  orderBy,
  onSnapshot,
  serverTimestamp,
  limit,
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

export function subscribeToMessages(roomCode, onMessages) {
  // clientTimestamp is a plain number so ordering works immediately on pending writes
  const q = query(messagesRef(roomCode), orderBy('clientTimestamp', 'asc'), limit(100));
  return onSnapshot(q, (snapshot) => {
    const msgs = snapshot.docs.map((d) => {
      const data = d.data();
      return {
        id:              d.id,
        senderId:        data.senderId,
        clientTimestamp: data.clientTimestamp,
        text:      data.text      ? decryptMessage(data.text,      roomCode) : null,
        mediaType: data.mediaType || null,
        mediaUrl:  data.mediaUrl  ? decryptMessage(data.mediaUrl,  roomCode) : null,
        mediaPath: data.mediaPath ? decryptMessage(data.mediaPath, roomCode) : null,
      };
    });
    onMessages(msgs);
  });
}

export async function sendMessage(roomCode, text, senderId, mediaInfo) {
  await addDoc(messagesRef(roomCode), {
    text:            text           ? encryptMessage(text,           roomCode) : null,
    senderId,
    clientTimestamp: Date.now(),   // plain number — always present for immediate ordering
    timestamp:       serverTimestamp(), // kept for server-side reference
    mediaType: mediaInfo?.type  || null,
    mediaUrl:  mediaInfo?.url   ? encryptMessage(mediaInfo.url,   roomCode) : null,
    mediaPath: mediaInfo?.path  ? encryptMessage(mediaInfo.path,  roomCode) : null,
  });
}

export async function deleteMessage(roomCode, messageId, mediaPath) {
  if (mediaPath) await deleteMedia(mediaPath).catch(() => {});
  const ref = doc(db, 'rooms', roomCode.toUpperCase(), 'messages', messageId);
  await deleteDoc(ref);
}

// Wipe all messages when either user leaves — Snapchat-style ephemeral session
export async function deleteAllMessages(roomCode) {
  const { getDocs } = await import('firebase/firestore');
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

// Fallback: purge orphaned messages older than 1 h (handles crashes / force-close)
export async function purgeStaleMessages(roomCode) {
  const cutoff = Date.now() - 60 * 60 * 1000;
  const { getDocs } = await import('firebase/firestore');
  const snap = await getDocs(messagesRef(roomCode));
  const deletes = snap.docs
    .filter((d) => {
      const ts = d.data().clientTimestamp;
      return ts && ts < cutoff;
    })
    .map((d) => {
      const mp = d.data().mediaPath
        ? decryptMessage(d.data().mediaPath, roomCode)
        : null;
      if (mp) deleteMedia(mp).catch(() => {});
      return deleteDoc(d.ref);
    });
  await Promise.all(deletes);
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
