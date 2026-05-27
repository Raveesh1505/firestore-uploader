import type { Firestore } from "firebase-admin/firestore";
import type { ParsedRow, UploadOptions, UploadResult } from "@/lib/types";
import { getDocumentRef } from "@/lib/firestore/path";
import {
  formatDocumentPath,
  parseCsvToRows,
  serializeForPreview,
} from "@/lib/firestore/parser";

const MAX_BATCH = 500;

function clampBatchSize(size: number): number {
  return Math.min(Math.max(1, size), MAX_BATCH);
}

export function countEmptyDocumentRows(rows: ParsedRow[]): number {
  return rows.filter((row) => Object.keys(row.data).length === 0).length;
}

export function prepareUpload(
  csv: string,
  options: UploadOptions,
): Pick<UploadResult, "previews" | "errors" | "totalRows" | "skipped"> & {
  rows: ParsedRow[];
  columns: string[];
} {
  const { rows, errors, columns } = parseCsvToRows(csv, options);

  const previews = rows.slice(0, 5).map((row) => {
    const documentId = row.documentId ?? "(auto-generated)";
    const path =
      documentId === "(auto-generated)"
        ? row.collectionPath
        : formatDocumentPath(row.collectionPath, row.documentId);
    return {
      row: row.rowIndex,
      documentId,
      path,
      data: serializeForPreview(row.data),
    };
  });

  return {
    rows,
    columns,
    previews,
    errors,
    totalRows: rows.length,
    skipped: errors.length,
  };
}

async function writeRow(
  db: Firestore,
  row: ParsedRow,
  options: UploadOptions,
): Promise<void> {
  const docRef = getDocumentRef(db, row.collectionPath, row.documentId);

  if (options.writeMode === "create") {
    if (row.documentId) {
      const snap = await docRef.get();
      if (snap.exists) {
        throw new Error(`Document already exists: ${docRef.path}`);
      }
    }
    await docRef.create(row.data);
    return;
  }

  if (options.writeMode === "merge") {
    await docRef.set(row.data, { merge: true });
    return;
  }

  await docRef.set(row.data);
}

export async function uploadToFirestore(
  db: Firestore | null,
  csv: string,
  options: UploadOptions,
): Promise<UploadResult> {
  const prepared = prepareUpload(csv, options);
  const batchSize = clampBatchSize(options.batchSize);

  if (options.dryRun || !db) {
    return {
      success: prepared.rows.length,
      failed: prepared.errors.length,
      skipped: prepared.errors.length,
      totalRows: prepared.totalRows,
      errors: prepared.errors,
      dryRun: true,
      previews: prepared.previews,
    };
  }

  let success = 0;
  let failed = prepared.errors.length;
  const errors = [...prepared.errors];

  if (options.writeMode === "create") {
    for (const row of prepared.rows) {
      try {
        await writeRow(db, row, options);
        success += 1;
      } catch (err) {
        failed += 1;
        errors.push({
          row: row.rowIndex,
          message: err instanceof Error ? err.message : "Write failed",
        });
      }
    }
  } else {
    for (let i = 0; i < prepared.rows.length; i += batchSize) {
      const chunk = prepared.rows.slice(i, i + batchSize);
      const batch = db.batch();
      const batchRows: ParsedRow[] = [];

      for (const row of chunk) {
        try {
          const docRef = getDocumentRef(db, row.collectionPath, row.documentId);

          if (options.writeMode === "merge") {
            batch.set(docRef, row.data, { merge: true });
          } else {
            batch.set(docRef, row.data);
          }
          batchRows.push(row);
        } catch (err) {
          failed += 1;
          errors.push({
            row: row.rowIndex,
            message:
              err instanceof Error ? err.message : "Batch prepare failed",
          });
        }
      }

      if (batchRows.length === 0) continue;

      try {
        await batch.commit();
        success += batchRows.length;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Batch commit failed";
        failed += batchRows.length;
        for (const row of batchRows) {
          errors.push({ row: row.rowIndex, message });
        }
      }
    }
  }

  return {
    success,
    failed,
    skipped: errors.length,
    totalRows: prepared.totalRows,
    errors,
    dryRun: false,
    previews: prepared.previews,
  };
}
