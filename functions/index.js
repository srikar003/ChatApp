// Cloud Function: on each new chat message, send a DATA-ONLY push to the other
// devices in the room so their app can light the silent unread dot.
//
// Data-only (no `notification` block) is deliberate: the OS renders nothing on
// its own — the client's Notifee builds the silent, content-free dot. That
// keeps the disguise (no preview, no count) and lets a muted device suppress it.

const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');

initializeApp();

exports.onMessageCreated = onDocumentCreated(
  'rooms/{room}/messages/{msgId}',
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const msg = snap.data() || {};
    const room = event.params.room;
    const senderId = String(msg.senderId || '');

    const devicesSnap = await getFirestore()
      .collection(`rooms/${room}/devices`)
      .get();

    const targets = []; // { token, ref }
    devicesSnap.forEach((d) => {
      const dev = d.data() || {};
      if (d.id === senderId) return;           // never notify the sender
      if (dev.notifyEnabled === false) return; // device muted via the toggle
      if (dev.token) targets.push({ token: dev.token, ref: d.ref });
    });
    if (!targets.length) return;

    const res = await getMessaging().sendEachForMulticast({
      tokens: targets.map((t) => t.token),
      data: { roomCode: String(room), senderId },
      android: { priority: 'high' },
    });

    // Prune tokens the FCM backend reports as permanently invalid.
    const cleanup = [];
    res.responses.forEach((r, i) => {
      const code = r.success ? null : r.error && r.error.code;
      if (
        code === 'messaging/registration-token-not-registered' ||
        code === 'messaging/invalid-argument'
      ) {
        cleanup.push(targets[i].ref.delete().catch(() => {}));
      }
    });
    await Promise.all(cleanup);
  },
);
