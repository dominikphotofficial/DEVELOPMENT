import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';
import {
  getFirestore,
  doc,
  getDocFromServer,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';

export const ADMIN_EMAIL = 'dominikphotofficial.lt@gmail.com';

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
});

let firebaseApp = null;
let firestoreDb = null;
let firebaseAuth = null;
let googleProvider = null;
let initPromise = null;
let connectionTested = false;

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
    firebaseAuth = getAuth(firebaseApp);
    googleProvider = new GoogleAuthProvider();
    googleProvider.setCustomParameters({ prompt: 'select_account' });

    if (typeof window !== 'undefined' && !connectionTested) {
      connectionTested = true;
      testConnection(firestoreDb);
    }

    return {
      app: firebaseApp,
      db: firestoreDb,
      auth: firebaseAuth,
      config: firebaseConfig,
    };
  })();
  return initPromise;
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
  const user = firebaseAuth?.currentUser;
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
          providerId: provider.providerId,
          email: provider.email,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isAdminUser(user) {
  return Boolean(user && user.emailVerified && user.email === ADMIN_EMAIL);
}

export async function signInWithGoogle() {
  const { auth } = await initFirebase();
  return signInWithPopup(auth, googleProvider);
}

export async function logOut() {
  const { auth } = await initFirebase();
  return signOut(auth);
}

export async function subscribeAuth(callback) {
  const { auth } = await initFirebase();
  return onAuthStateChanged(auth, (user) => callback(user, auth));
}

export async function getFirebaseServices() {
  return initFirebase();
}
