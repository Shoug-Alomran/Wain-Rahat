import "server-only";
import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

/**
 * Firebase Admin SDK (server only). All reads and writes go through here;
 * Firestore Security Rules deny direct browser access entirely.
 *
 * Credentials (never exposed to the browser):
 *   FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY
 * With the local emulators (FIRESTORE_EMULATOR_HOST / FIREBASE_AUTH_EMULATOR_HOST)
 * only the project id is needed.
 */
function app(): App {
  const existing = getApps()[0];
  if (existing) return existing;

  const projectId = process.env.FIREBASE_PROJECT_ID ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  // Vercel stores multi-line secrets with literal "\n".
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  const usingEmulators = Boolean(process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST);

  if (!projectId) throw new Error("FIREBASE_PROJECT_ID is not set. Copy .env.example to .env.local.");
  if (usingEmulators || !clientEmail || !privateKey) {
    if (!usingEmulators && process.env.NODE_ENV === "production") {
      throw new Error("FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY are required in production");
    }
    // Emulators, or Google Application Default Credentials.
    return initializeApp({ projectId });
  }
  return initializeApp({ credential: cert({ projectId, clientEmail, privateKey }), projectId });
}

let firestore: Firestore | null = null;

export function db(): Firestore {
  if (!firestore) {
    firestore = getFirestore(app());
    firestore.settings({ ignoreUndefinedProperties: true });
  }
  return firestore;
}

export function adminAuth() {
  return getAuth(app());
}
