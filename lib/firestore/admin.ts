import * as admin from "firebase-admin";
import { getFirestore as getAdminFirestore } from "firebase-admin/firestore";
import type { ServiceAccountCredentials } from "@/lib/types";
import { normalizePrivateKey } from "@/lib/firestore/credentials";

/** Empty, "default", or "(default)" → project's default Firestore database. */
export function normalizeDatabaseId(databaseId?: string): string | undefined {
  const trimmed = databaseId?.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  if (lower === "default" || lower === "(default)") return undefined;
  return trimmed;
}

export function formatDatabaseLabel(databaseId?: string): string {
  const normalized = normalizeDatabaseId(databaseId);
  return normalized ?? "(default)";
}

function getOrCreateApp(credentials: ServiceAccountCredentials): admin.app.App {
  const appName = `uploader-${credentials.project_id}`;

  const existing = admin.apps.find((app) => app?.name === appName);
  if (existing) {
    return existing;
  }

  return admin.initializeApp(
    {
      credential: admin.credential.cert({
        projectId: credentials.project_id,
        clientEmail: credentials.client_email,
        privateKey: normalizePrivateKey(credentials.private_key),
      }),
      projectId: credentials.project_id,
    },
    appName,
  );
}

export function getFirestore(
  credentials: ServiceAccountCredentials,
  databaseId?: string,
) {
  const app = getOrCreateApp(credentials);
  const dbId = normalizeDatabaseId(databaseId);

  if (dbId) {
    return getAdminFirestore(app, dbId);
  }

  return getAdminFirestore(app);
}
