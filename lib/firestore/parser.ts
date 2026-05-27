import Papa from "papaparse";
import { GeoPoint, Timestamp } from "firebase-admin/firestore";
import {
  extractPathVariables,
  formatDocumentPath,
  normalizeCollectionAndDocumentId,
} from "@/lib/firestore/path";
import type { ParsedRow, RowError, UploadOptions } from "@/lib/types";

const EMPTY_VALUES = new Set(["", "null", "undefined", "NULL", "N/A", "n/a"]);

function isEmptyValue(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string" && EMPTY_VALUES.has(value.trim())) return true;
  return false;
}

export function normalizeCsvInput(csv: string): string {
  return csv.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

const DELIMITER_CANDIDATES = [",", ";", "\t", "|"] as const;

export function detectDelimiter(csv: string): string {
  const lines = csv.split("\n").filter((line) => line.trim().length > 0);
  const header = lines[0] ?? "";
  const sample = lines[1] ?? header;

  let best = ",";
  let bestScore = 0;
  for (const delimiter of DELIMITER_CANDIDATES) {
    const score =
      Math.max(0, header.split(delimiter).length - 1) +
      Math.max(0, sample.split(delimiter).length - 1);
    if (score > bestScore) {
      bestScore = score;
      best = delimiter;
    }
  }
  return best;
}

/** Match column names case-insensitively and tolerate BOM on first header. */
export function findColumnKey(
  row: Record<string, string>,
  columnName: string,
): string | undefined {
  const target = columnName.trim().toLowerCase();
  if (!target) return undefined;

  for (const key of Object.keys(row)) {
    if (key.trim().toLowerCase() === target) return key;
  }
  return undefined;
}

function getRowValue(
  row: Record<string, string>,
  columnName: string,
): string | undefined {
  const key = findColumnKey(row, columnName);
  if (!key) return undefined;
  const value = row[key];
  return value === undefined ? undefined : String(value);
}

function isExcludedColumn(key: string, exclude: Set<string>): boolean {
  const normalizedKey = key.trim().toLowerCase();
  for (const ex of exclude) {
    if (ex.trim().toLowerCase() === normalizedKey) return true;
  }
  return false;
}

function inferValue(raw: string, typeInference: boolean): unknown {
  const trimmed = raw.trim();
  if (!typeInference) return trimmed;
  if (EMPTY_VALUES.has(trimmed)) return null;

  if (trimmed === "true") return true;
  if (trimmed === "false") return false;

  if (/^-?\d+$/.test(trimmed)) return Number.parseInt(trimmed, 10);
  if (/^-?\d+\.\d+$/.test(trimmed)) return Number.parseFloat(trimmed);

  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed;
    }
  }

  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    const date = new Date(trimmed);
    if (!Number.isNaN(date.getTime())) {
      return Timestamp.fromDate(date);
    }
  }

  return trimmed;
}

function setNestedValue(
  target: Record<string, unknown>,
  path: string,
  value: unknown,
): void {
  const parts = path.split(".").filter(Boolean);
  let current: Record<string, unknown> = target;

  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    const existing = current[part];
    if (
      existing &&
      typeof existing === "object" &&
      !Array.isArray(existing) &&
      !(existing instanceof Timestamp) &&
      !(existing instanceof GeoPoint)
    ) {
      current = existing as Record<string, unknown>;
    } else {
      const next: Record<string, unknown> = {};
      current[part] = next;
      current = next;
    }
  }

  current[parts[parts.length - 1]] = value;
}

function normalizeExcludeColumns(excludeColumns: unknown): string[] {
  if (Array.isArray(excludeColumns)) {
    return excludeColumns.map((c) => String(c).trim()).filter(Boolean);
  }
  if (typeof excludeColumns === "string" && excludeColumns.trim()) {
    return excludeColumns.split(",").map((c) => c.trim()).filter(Boolean);
  }
  return [];
}

function buildExcludeSet(
  row: Record<string, string>,
  options: UploadOptions,
  pathVariables: string[],
): Set<string> {
  const exclude = new Set(normalizeExcludeColumns(options.excludeColumns));

  const idColumn = options.documentIdColumn?.trim();
  const idKey = idColumn ? findColumnKey(row, idColumn) : undefined;

  if (
    options.stripDocumentIdFromData &&
    options.documentIdMode === "column" &&
    idKey
  ) {
    exclude.add(idKey);
  }

  if (options.stripPathVariablesFromData) {
    for (const variable of pathVariables) {
      const trimmed = variable.trim();
      if (idColumn && trimmed.toLowerCase() === idColumn.toLowerCase()) {
        continue;
      }
      const key = findColumnKey(row, trimmed);
      if (key) exclude.add(key);
    }
  }

  return exclude;
}

export function getAppliedExcludes(
  row: Record<string, string>,
  options: UploadOptions,
  pathVariables: string[],
): string[] {
  return [...buildExcludeSet(row, options, pathVariables)];
}

function buildDocumentData(
  row: Record<string, string>,
  exclude: Set<string>,
  options: UploadOptions,
): Record<string, unknown> {
  const data: Record<string, unknown> = {};

  for (const [key, raw] of Object.entries(row)) {
    if (isExcludedColumn(key, exclude)) continue;
    if (isEmptyValue(raw)) continue;

    const geoMatch = key.match(/^(.+)_lat$/);
    if (geoMatch) {
      const base = geoMatch[1];
      const lngKey = `${base}_lng`;
      const lat = Number.parseFloat(String(raw));
      const lngRaw = getRowValue(row, lngKey) ?? row[lngKey];
      if (lngRaw !== undefined && lngRaw !== "") {
        const lng = Number.parseFloat(String(lngRaw));
        if (!Number.isNaN(lat) && !Number.isNaN(lng)) {
          setNestedValue(data, base, new GeoPoint(lat, lng));
          const resolvedLngKey = findColumnKey(row, lngKey);
          if (resolvedLngKey) exclude.add(resolvedLngKey);
          continue;
        }
      }
    }

    if (key.endsWith("_lng") && isExcludedColumn(key, exclude)) continue;

    const value = inferValue(String(raw), options.typeInference);
    if (key.includes(".")) {
      setNestedValue(data, key, value);
    } else {
      data[key] = value;
    }
  }

  return data;
}

export function resolvePathTemplate(
  template: string,
  flatRow: Record<string, string>,
  data: Record<string, unknown>,
): string {
  return template.replace(/\{([^}]+)\}/g, (_, key: string) => {
    const trimmedKey = key.trim();
    const fromRow = getRowValue(flatRow, trimmedKey);
    if (fromRow !== undefined && fromRow !== "") return fromRow.trim();

    const fromData = data[trimmedKey];
    if (fromData !== undefined && fromData !== null && fromData !== "") {
      return String(fromData);
    }

    throw new Error(`Missing path variable "{${trimmedKey}}" for collection path.`);
  });
}

function withDefaults(options: UploadOptions): UploadOptions {
  return {
    ...options,
    excludeColumns: normalizeExcludeColumns(options.excludeColumns),
    stripPathVariablesFromData: options.stripPathVariablesFromData ?? false,
  };
}

export function validateCollectionPathTemplate(
  template: string,
  columns: string[],
): string | null {
  const pathVariables = extractPathVariables(template);
  if (pathVariables.length === 0) return null;

  const columnLower = new Set(columns.map((c) => c.toLowerCase()));
  const dataVars = pathVariables.filter((v) => {
    const key = v.trim().toLowerCase();
    if (key === "ns_id" || key === "id" || key.endsWith("_id")) return false;
    return columnLower.has(key);
  });

  if (dataVars.length > 0) {
    return `Collection path uses data columns as {variables}: ${dataVars.join(", ")}. Use a collection path like "IFRCSocieties" and set document ID column to "ns_id" instead.`;
  }
  return null;
}

export function parseCsvToRows(
  csv: string,
  options: UploadOptions,
): { rows: ParsedRow[]; errors: RowError[]; columns: string[] } {
  const opts = withDefaults(options);
  const normalizedCsv = normalizeCsvInput(csv);
  const pathVariables = extractPathVariables(opts.collectionPath);

  const delimiter = detectDelimiter(normalizedCsv);
  const parsed = Papa.parse<Record<string, string>>(normalizedCsv, {
    header: true,
    delimiter,
    skipEmptyLines: "greedy",
    transformHeader: (h) => h.replace(/^\uFEFF/, "").trim(),
    transform: (value) => (typeof value === "string" ? value.trim() : value),
  });

  if (parsed.errors.length > 0) {
    const first = parsed.errors[0];
    throw new Error(
      `CSV parse error at row ${first.row ?? "?"}: ${first.message}`,
    );
  }

  const columns = (parsed.meta.fields ?? []).map((f) =>
    f.replace(/^\uFEFF/, "").trim(),
  );
  const errors: RowError[] = [];
  const rows: ParsedRow[] = [];

  parsed.data.forEach((rawRow, index) => {
    const rowIndex = index + 2;
    const flatRow = rawRow ?? {};

    const hasContent = Object.values(flatRow).some((v) => !isEmptyValue(v));
    if (!hasContent) {
      if (opts.skipEmptyRows) return;
      errors.push({ row: rowIndex, message: "Empty row" });
      return;
    }

    try {
      const exclude = buildExcludeSet(flatRow, opts, pathVariables);
      const data = buildDocumentData(flatRow, exclude, opts);
      const resolvedPath = resolvePathTemplate(
        opts.collectionPath,
        flatRow,
        data,
      );

      let documentId: string | undefined;
      if (opts.documentIdMode === "column") {
        const col = opts.documentIdColumn?.trim();
        if (!col) {
          throw new Error("Document ID column is required.");
        }
        const idValue = getRowValue(flatRow, col);
        if (isEmptyValue(idValue)) {
          throw new Error(`Document ID column "${col}" is empty.`);
        }
        documentId = String(idValue).trim();
      }

      const { collectionPath, documentId: normalizedDocId } =
        normalizeCollectionAndDocumentId(resolvedPath, documentId);

      rows.push({
        rowIndex,
        documentId: normalizedDocId,
        collectionPath,
        data,
      });
    } catch (err) {
      errors.push({
        row: rowIndex,
        message: err instanceof Error ? err.message : "Unknown row error",
      });
    }
  });

  return { rows, errors, columns };
}

export function getSampleRawRow(csv: string): Record<string, string> | null {
  const normalizedCsv = normalizeCsvInput(csv);
  const parsed = Papa.parse<Record<string, string>>(normalizedCsv, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.replace(/^\uFEFF/, "").trim(),
  });
  return parsed.data[0] ?? null;
}

export function serializeForPreview(
  data: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value instanceof Timestamp) {
      out[key] = value.toDate().toISOString();
    } else if (value instanceof GeoPoint) {
      out[key] = {
        _geo: true,
        latitude: value.latitude,
        longitude: value.longitude,
      };
    } else if (value && typeof value === "object" && !Array.isArray(value)) {
      out[key] = serializeForPreview(value as Record<string, unknown>);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export { formatDocumentPath };
