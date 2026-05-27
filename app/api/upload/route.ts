import { NextResponse } from "next/server";
import type { UploadRequestBody } from "@/lib/types";
import { formatDatabaseLabel, getFirestore } from "@/lib/firestore/admin";
import { listFirestoreDatabases } from "@/lib/firestore/databases";
import {
  getAppliedExcludes,
  getSampleRawRow,
  validateCollectionPathTemplate,
} from "@/lib/firestore/parser";
import { extractPathVariables } from "@/lib/firestore/path";
import {
  countEmptyDocumentRows,
  prepareUpload,
  uploadToFirestore,
} from "@/lib/firestore/uploader";

export const maxDuration = 300;

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as UploadRequestBody;

    const options = {
      ...body.options,
      stripPathVariablesFromData: body.options.stripPathVariablesFromData ?? false,
    };

    if (
      !options.dryRun &&
      (!body.credentials?.project_id || !body.credentials?.private_key)
    ) {
      return NextResponse.json(
        { error: "Valid service account credentials are required." },
        { status: 400 },
      );
    }

    if (!body.csv?.trim()) {
      return NextResponse.json(
        { error: "CSV content is required." },
        { status: 400 },
      );
    }

    if (!body.options?.collectionPath?.trim()) {
      return NextResponse.json(
        { error: "Collection path is required." },
        { status: 400 },
      );
    }

    const prepared = prepareUpload(body.csv, options);

    const pathError = validateCollectionPathTemplate(
      options.collectionPath,
      prepared.columns,
    );
    if (pathError) {
      return NextResponse.json({ error: pathError }, { status: 400 });
    }

    const sampleRow = getSampleRawRow(body.csv);
    const appliedExcludes = sampleRow
      ? getAppliedExcludes(
          sampleRow,
          options,
          extractPathVariables(options.collectionPath),
        )
      : [];

    const emptyRows = countEmptyDocumentRows(prepared.rows);
    const allEmpty = emptyRows > 0 && emptyRows === prepared.rows.length;
    const blockUpload = allEmpty || (!options.dryRun && emptyRows > 0);
    if (blockUpload && prepared.rows.length > 0) {
      const excludeHint =
        appliedExcludes.length > 0
          ? ` Columns excluded from document body: ${appliedExcludes.join(", ")}.`
          : "";
      return NextResponse.json(
        {
          error: `Refusing upload: ${emptyRows} of ${prepared.rows.length} rows have no document fields after parsing.${excludeHint} Use collection path "IFRCSocieties" (not "IFRCSocieties/{ns_id}/..."), document ID column "ns_id", clear "Exclude columns", and turn off "Exclude {path variables}" unless you use subcollection paths.`,
          previews: prepared.previews,
          emptyRows,
          totalRows: prepared.rows.length,
          appliedExcludes,
          excludeColumns: options.excludeColumns,
          pathVariables: extractPathVariables(options.collectionPath),
        },
        { status: 400 },
      );
    }

    if (options.dryRun) {
      const result = await uploadToFirestore(null, body.csv, options);
      return NextResponse.json({
        ...result,
        firestoreDatabaseId: formatDatabaseLabel(body.firestoreDatabaseId),
      });
    }

    let databaseIds: string[] | undefined;
    try {
      const listed = await listFirestoreDatabases(body.credentials);
      databaseIds = listed.map((d) => d.id);
    } catch {
      databaseIds = undefined;
    }

    const databaseId = body.firestoreDatabaseId?.trim() || undefined;
    if (databaseIds?.length) {
      const target = databaseId || "(default)";
      const exists = databaseIds.some(
        (id) =>
          id === target ||
          (target === "(default)" &&
            (id === "(default)" || id === "default")),
      );
      if (databaseId && !exists) {
        return NextResponse.json(
          {
            error: `Firestore database "${databaseId}" was not found. Available: ${databaseIds.join(", ")}`,
          },
          { status: 400 },
        );
      }
    }

    const db = getFirestore(body.credentials, databaseId);
    const result = await uploadToFirestore(db, body.csv, options);

    return NextResponse.json({
      ...result,
      firestoreDatabaseId: formatDatabaseLabel(databaseId),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upload failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
