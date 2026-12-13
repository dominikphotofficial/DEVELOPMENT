import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import {
  getFirestore,
  doc,
  getDocFromServer,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
});

export const ADMIN_EMAILS = Object.freeze([
  'dominikphotofficial.lt@gmail.com',
  'dev@dominikphotofficial.lt',
]);

let firebaseApp = null;
let firestoreDb = null;
let firebaseAuth = null;
let initPromise = null;
let authInitPromise = null;
let connectionTested = false;

export function isAdminUser(user) {
  if (!user || !user.email || user.emailVerified !== true) return false;
  return ADMIN_EMAILS.includes(user.email.toLowerCase());
}

export async function initFirebase() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const configUrl = new URL('../firebase-applet-config.json', import.meta.url);
    const response = await fetch(configUrl);
    if (!response.ok) {
      throw new Error(`Failed to load Firebase config: ${response.status}`);
    }
    const firebaseConfig = await response.json();
    firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
    firestoreDb = getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);

    if (typeof window !== 'undefined' && !connectionTested) {
      connectionTested = true;
      testConnection(firestoreDb);
    }

    return {
      app: firebaseApp,
      db: firestoreDb,
      config: firebaseConfig,
    };
  })();
  return initPromise;
}

export async function initFirebaseAuth() {
  if (authInitPromise) return authInitPromise;
  authInitPromise = (async () => {
    const { app, db, config } = await initFirebase();
    const authModule = await import('https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js');
    firebaseAuth = authModule.getAuth(app);
    const googleProvider = new authModule.GoogleAuthProvider();
    googleProvider.setCustomParameters({ prompt: 'select_account' });
    return {
      app,
      db,
      config,
      auth: firebaseAuth,
      googleProvider,
      authModule,
    };
  })();
  return authInitPromise;
}

async function testConnection(db) {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export function handleFirestoreError(error, operationType, path) {
  const user = firebaseAuth?.currentUser ?? null;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: user?.uid ?? null,
      email: user?.email ?? null,
      emailVerified: user?.emailVerified ?? null,
      isAnonymous: user?.isAnonymous ?? null,
      tenantId: user?.tenantId ?? null,
      providerInfo:
        user?.providerData?.map((provider) => ({
          providerId: provider.providerId ?? null,
          displayName: provider.displayName ?? null,
          email: provider.email ?? null,
          photoUrl: provider.photoURL ?? null,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function getFirebaseServices() {
  return initFirebase();
}
