// Erasure request: removes a person's submissions and queued email records.
// Run from functions/ with your own Google credentials:
//   gcloud auth application-default login
//   node scripts/delete-person.js YOUR_PROJECT_ID person@example.com          (preview)
//   node scripts/delete-person.js YOUR_PROJECT_ID person@example.com --delete
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const [projectId, rawEmail, flag] = process.argv.slice(2);
if (!projectId || !rawEmail) {
  console.error('Usage: node scripts/delete-person.js PROJECT_ID EMAIL [--delete]');
  process.exit(1);
}
initializeApp({ projectId });
const db = getFirestore();
const email = rawEmail.trim().toLowerCase();
const mail = process.env.MAIL_COLLECTION || 'mail';

for (const [name, field] of [['submissions', 'email'], [mail, 'about']]) {
  const snapshot = await db.collection(name).where(field, '==', email).get();
  console.log(`${name}: ${snapshot.size} record(s)`);
  if (flag === '--delete') await Promise.all(snapshot.docs.map((doc) => doc.ref.delete()));
}
console.log(flag === '--delete' ? 'Deleted. Now remove the messages in your mailbox too.' : 'Nothing deleted. Add --delete to erase.');
