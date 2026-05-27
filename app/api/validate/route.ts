import { NextResponse } from "next/server";
import type { UploadRequestBody } from "@/lib/types";
import {
  getAppliedExcludes,
  getSampleRawRow,
  validateCollectionPathTemplate,
} from "@/lib/firestore/parser";
import { extractPathVariables } from "@/lib/firestore/path";
import { prepareUpload } from "@/lib/firestore/uploader";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as UploadRequestBody;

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

    if (
      body.options.documentIdMode === "column" &&
      !body.options.documentIdColumn?.trim()
    ) {
      return NextResponse.json(
        { error: "Document ID column is required when using column IDs." },
        { status: 400 },
      );
    }

    const options = {
      ...body.options,
      stripPathVariablesFromData: body.options.stripPathVariablesFromData ?? false,
    };
    const prepared = prepareUpload(body.csv, options);

    const warnings: string[] = [];
    const pathError = validateCollectionPathTemplate(
      options.collectionPath,
      prepared.columns,
    );
    if (pathError) warnings.push(pathError);
    if (prepared.rows.length === 0) {
      warnings.push("No valid rows found in CSV.");
    }
    const emptyBodyPreviews = prepared.previews.filter(
      (p) => Object.keys(p.data).length === 0,
    );
    if (emptyBodyPreviews.length > 0 && prepared.rows.length > 0) {
      const sample = getSampleRawRow(body.csv);
      const appliedExcludes = sample
        ? getAppliedExcludes(
            sample,
            options,
            extractPathVariables(options.collectionPath),
          )
        : [];
      const sampleValues = sample
        ? Object.entries(sample)
            .map(([k, v]) => `${k}=${v ? `"${String(v).slice(0, 40)}..."` : "(empty)"}`)
            .join(", ")
        : "unavailable";
      warnings.push(
        "Document body is empty for one or more rows. Common causes: (1) collection path includes {data columns} with \"Exclude {path variables}\" enabled, (2) \"Exclude columns\" lists your data columns, (3) CSV delimiter mismatch.",
      );
      if (appliedExcludes.length > 0) {
        warnings.push(`Excluded from document body: ${appliedExcludes.join(", ")}`);
      }
      warnings.push(`Sample CSV row: ${sampleValues}`);
    }
    if (
      options.documentIdMode === "column" &&
      options.documentIdColumn &&
      !prepared.columns.some(
        (c) => c.toLowerCase() === options.documentIdColumn!.trim().toLowerCase(),
      )
    ) {
      warnings.push(
        `Document ID column "${options.documentIdColumn}" was not found in CSV headers: ${prepared.columns.join(", ")}`,
      );
    }
    if (
      options.documentIdMode === "auto" &&
      options.writeMode === "merge"
    ) {
      warnings.push(
        "Auto-generated IDs with merge mode always create new documents.",
      );
    }

    return NextResponse.json({
      valid: prepared.errors.length === 0 && prepared.rows.length > 0,
      rowCount: prepared.rows.length,
      columns: prepared.columns,
      previews: prepared.previews,
      errors: prepared.errors,
      warnings,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Validation failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
