import type { ServiceAccountCredentials } from "@/lib/types";

export function parseServiceAccountJson(raw: string): ServiceAccountCredentials {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Invalid JSON. Paste a full Firebase service account key file.");
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Service account JSON must be an object.");
  }

  const obj = parsed as Record<string, unknown>;
  const project_id = String(obj.project_id ?? "");
  const private_key = String(obj.private_key ?? "");
  const client_email = String(obj.client_email ?? "");

  if (!project_id || !private_key || !client_email) {
    throw new Error(
      "Service account must include project_id, private_key, and client_email.",
    );
  }

  return {
    type: obj.type ? String(obj.type) : undefined,
    project_id,
    private_key,
    client_email,
    private_key_id: obj.private_key_id ? String(obj.private_key_id) : undefined,
    client_id: obj.client_id ? String(obj.client_id) : undefined,
  };
}

export function normalizePrivateKey(key: string): string {
  return key.replace(/\\n/g, "\n");
}
