import * as admin from "firebase-admin";
import type { ServiceAccountCredentials } from "@/lib/types";
import { normalizePrivateKey } from "@/lib/firestore/credentials";
import { formatDatabaseLabel } from "@/lib/firestore/admin";

export interface FirestoreDatabaseInfo {
  id: string;
  label: string;
  type?: string;
  locationId?: string;
}

function certCredential(credentials: ServiceAccountCredentials) {
  return admin.credential.cert({
    projectId: credentials.project_id,
    clientEmail: credentials.client_email,
    privateKey: normalizePrivateKey(credentials.private_key),
  });
}

export async function listFirestoreDatabases(
  credentials: ServiceAccountCredentials,
): Promise<FirestoreDatabaseInfo[]> {
  const credential = certCredential(credentials);
  const token = await credential.getAccessToken();
  if (!token?.access_token) {
    throw new Error("Could not obtain access token for Firestore Admin API.");
  }

  const projectId = credentials.project_id;
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token.access_token}` },
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(
      `Failed to list Firestore databases (${res.status}): ${body.slice(0, 300)}`,
    );
  }

  const data = (await res.json()) as {
    databases?: Array<{
      name?: string;
      type?: string;
      locationId?: string;
    }>;
  };

  const databases =
    data.databases?.map((db) => {
      const id = db.name?.split("/").pop() ?? "(default)";
      return {
        id,
        label: formatDatabaseLabel(id),
        type: db.type,
        locationId: db.locationId,
      };
    }) ?? [];

  if (databases.length === 0) {
    return [{ id: "(default)", label: "(default)" }];
  }

  return databases.sort((a, b) => {
    if (a.id === "(default)") return -1;
    if (b.id === "(default)") return 1;
    return a.id.localeCompare(b.id);
  });
}
