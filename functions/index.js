import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { defineSecret, defineString } from 'firebase-functions/params';
import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { createHandler } from './handler.js';

initializeApp();
const db = getFirestore();

const REGION = 'europe-west1';
const ORIGINS = ['https://dev.dominikphotofficial.lt'];
const RATE_SALT = defineSecret('RATE_SALT');
// Must match the collection your Trigger Email extension is watching.
const MAIL_COLLECTION = defineString('MAIL_COLLECTION', { default: 'mail' });
const NOTIFY_TO = defineString('NOTIFY_TO', { default: 'dev@dominikphotofficial.lt' });

export const submitProject = onRequest(
  { region: REGION, cors: ORIGINS, secrets: [RATE_SALT], maxInstances: 5, memory: '256MiB', timeoutSeconds: 30 },
  (req, res) => createHandler({
    db,
    salt: () => RATE_SALT.value(),
    allowedOrigins: ORIGINS,
    mailCollection: MAIL_COLLECTION.value(),
    notifyTo: NOTIFY_TO.value(),
  })(req, res),
);

// Enforces the retention periods stated in the Privacy Policy.
export const deleteExpired = onSchedule(
  { region: REGION, schedule: 'every 24 hours', maxInstances: 1 },
  async () => {
    for (const name of ['submissions', MAIL_COLLECTION.value(), 'rateLimits']) {
      let size;
      do {
        const snapshot = await db.collection(name).where('expireAt', '<=', new Date()).limit(400).get();
        const batch = db.batch();
        snapshot.docs.forEach((doc) => batch.delete(doc.ref));
        await batch.commit();
        size = snapshot.size;
      } while (size === 400);
    }
  },
);
