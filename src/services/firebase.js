import { initializeApp } from 'firebase/app';
import {
  getFirestore,
  collection,
  addDoc,
  updateDoc,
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
  const q = query(messagesRef(roomCode), orderBy('timestamp', 'asc'), limit(100));
  return onSnapshot(q, (snapshot) => {
    const msgs = snapshot.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        senderId:  data.senderId,
        timestamp: data.timestamp,
        seenAt:    data.seenAt,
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
    text:      text              ? encryptMessage(text,              roomCode) : null,
    senderId,
    timestamp: serverTimestamp(),
    seenAt:    null,
    mediaType: mediaInfo?.type   || null,
    mediaUrl:  mediaInfo?.url    ? encryptMessage(mediaInfo.url,    roomCode) : null,
    mediaPath: mediaInfo?.path   ? encryptMessage(mediaInfo.path,   roomCode) : null,
  });
}

export async function markMessageSeen(roomCode, messageId) {
  const ref = doc(db, 'rooms', roomCode.toUpperCase(), 'messages', messageId);
  await updateDoc(ref, { seenAt: Date.now() });
}

export async function deleteMessage(roomCode, messageId, mediaPath) {
  if (mediaPath) await deleteMedia(mediaPath).catch(() => {});
  const ref = doc(db, 'rooms', roomCode.toUpperCase(), 'messages', messageId);
  await deleteDoc(ref);
}

// Clean up stale messages older than 24 h on room entry
export async function purgeStaleMessages(roomCode) {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const q = query(messagesRef(roomCode), orderBy('timestamp', 'asc'));
  const { getDocs } = await import('firebase/firestore');
  const snap = await getDocs(q);
  const deletes = snap.docs
    .filter((d) => {
      const ts = d.data().timestamp;
      return ts && ts.toMillis && ts.toMillis() < cutoff;
    })
    .map((d) => {
      const data = d.data();
      const mediaPath = data.mediaPath
        ? decryptMessage(data.mediaPath, roomCode)
        : null;
      if (mediaPath) deleteMedia(mediaPath).catch(() => {});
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
