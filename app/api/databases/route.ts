import { NextResponse } from "next/server";
import type { ListDatabasesRequestBody } from "@/lib/types";
import { listFirestoreDatabases } from "@/lib/firestore/databases";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as ListDatabasesRequestBody;

    if (!body.credentials?.project_id || !body.credentials?.private_key) {
      return NextResponse.json(
        { error: "Valid service account credentials are required." },
        { status: 400 },
      );
    }

    const databases = await listFirestoreDatabases(body.credentials);

    return NextResponse.json({
      projectId: body.credentials.project_id,
      databases,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to list databases";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
