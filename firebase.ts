import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  browserLocalPersistence,
  getAuth,
  setPersistence,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;

function createFirestoreInstance() {
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

void setPersistence(auth, browserLocalPersistence).catch(() => {
  // ignore persistence fallback errors in strict private browser modes
});

let connectionCheckPromise: Promise<{ ok: boolean; offline?: boolean; error?: string }> | null =
  null;

export async function verifyFirestoreConnection(): Promise<{
  ok: boolean;
  offline?: boolean;
  error?: string;
}> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, offline: true, error: 'client offline' };
  }

  if (connectionCheckPromise) {
    return connectionCheckPromise;
  }

  connectionCheckPromise = (async () => {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      return { ok: true };
    } catch (error) {
      const code =
        error && typeof error === 'object' && 'code' in error
          ? String((error as { code?: unknown }).code || '').toLowerCase()
          : '';
      const message = error instanceof Error ? error.message : String(error);
      const lowerMsg = message.toLowerCase();

      // Default-deny rule on `test/connection` returns permission-denied from the live Firestore server,
      // which confirms the client reached the project database successfully.
      if (
        code === 'permission-denied' ||
        lowerMsg.includes('permission-denied') ||
        lowerMsg.includes('missing or insufficient permissions')
      ) {
        return { ok: true };
      }

      if (
        code === 'unavailable' ||
        lowerMsg.includes('the client is offline') ||
        lowerMsg.includes('could not reach cloud firestore backend')
      ) {
        return { ok: false, offline: true, error: message };
      }

      return { ok: false, error: message };
    } finally {
      // Allow re-checking on subsequent explicit calls after startup completes
      connectionCheckPromise = null;
    }
  })();

  return connectionCheckPromise;
}

async function testConnection() {
  try {
    const res = await verifyFirestoreConnection();
    if (!res.ok && res.error?.includes('the client is offline')) {
      console.warn('Firestore operating in offline fallback mode:', res.error);
    }
  } catch {
    // Never leave unhandled promise rejection on startup
  }
}

void testConnection();
