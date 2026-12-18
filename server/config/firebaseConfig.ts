import fs from 'node:fs';
import path from 'node:path';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

export interface VerifiedUserContext {
  uid: string;
  emailVerified: boolean;
  idToken: string;
}

let cachedConfig: FirebaseAppletConfig | null | undefined;

export function loadFirebaseConfig(): FirebaseAppletConfig | null {
  if (cachedConfig !== undefined) {
    return cachedConfig;
  }

  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (!fs.existsSync(configPath)) {
    cachedConfig = null;
    return null;
  }

  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<FirebaseAppletConfig>;
    if (
      !parsed.projectId ||
      parsed.projectId === 'remixed-project-id' ||
      !parsed.firestoreDatabaseId ||
      parsed.firestoreDatabaseId === 'remixed-firestore-database-id'
    ) {
      cachedConfig = null;
      return null;
    }

    cachedConfig = {
      projectId: parsed.projectId,
      appId: parsed.appId || '',
      apiKey: parsed.apiKey || '',
      authDomain: parsed.authDomain || '',
      firestoreDatabaseId: parsed.firestoreDatabaseId,
      storageBucket: parsed.storageBucket,
      messagingSenderId: parsed.messagingSenderId,
    };
    return cachedConfig;
  } catch {
    cachedConfig = null;
    return null;
  }
}

/**
 * Verifies Firebase ID tokens using only the public projectId.
 * Needs no Cloud IAM roles and works on both Starter Tier and user-owned projects.
 */
export async function verifyBearerToken(
  authorizationHeader?: string,
): Promise<VerifiedUserContext | null> {
  const cfg = loadFirebaseConfig();
  if (!cfg) {
    return null;
  }

  if (!authorizationHeader || !authorizationHeader.startsWith('Bearer ')) {
    return null;
  }

  const idToken = authorizationHeader.slice('Bearer '.length).trim();
  if (!idToken || idToken.length > 8192) {
    return null;
  }

  try {
    const app = getApps().length
      ? getApp()
      : initializeApp({ projectId: cfg.projectId });
    const decoded = await getAuth(app).verifyIdToken(idToken);
    if (!decoded.uid || decoded.email_verified !== true) {
      return null;
    }
    return {
      uid: decoded.uid,
      emailVerified: true,
      idToken,
    };
  } catch {
    return null;
  }
}
