"use client";

import Papa from "papaparse";
import { useCallback, useMemo, useState } from "react";
import {
  SECURITY_RULE_EXAMPLES,
  UPLOAD_TIPS,
} from "@/lib/security-rules-reference";
import { parseServiceAccountJson } from "@/lib/firestore/credentials";
import type {
  ListDatabasesResult,
  ServiceAccountCredentials,
  UploadOptions,
  UploadResult,
  ValidateResult,
} from "@/lib/types";
import Image from "next/image";

const DEFAULT_OPTIONS: UploadOptions = {
  collectionPath: "IFRCSocieties",
  documentIdMode: "column",
  documentIdColumn: "ns_id",
  writeMode: "merge",
  batchSize: 400,
  dryRun: false,
  skipEmptyRows: true,
  typeInference: true,
  excludeColumns: [],
  stripDocumentIdFromData: true,
  stripPathVariablesFromData: false,
};

function detectColumnsFromCsv(text: string): string[] {
  const normalized = text.replace(/^\uFEFF/, "");
  const parsed = Papa.parse<Record<string, string>>(normalized, {
    header: true,
    preview: 1,
    skipEmptyLines: true,
    transformHeader: (h) => h.replace(/^\uFEFF/, "").trim(),
  });
  return (parsed.meta.fields ?? [])
    .map((h) => h.replace(/^\uFEFF/, "").trim())
    .filter(Boolean);
}

function parseLocalFirstRow(text: string): Record<string, string> | null {
  const normalized = text.replace(/^\uFEFF/, "");
  const parsed = Papa.parse<Record<string, string>>(normalized, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.replace(/^\uFEFF/, "").trim(),
    transform: (v) => (typeof v === "string" ? v.trim() : v),
  });
  return parsed.data[0] ?? null;
}

async function readFileAsText(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(buffer);
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(buffer);
  }
  return new TextDecoder("utf-8").decode(buffer);
}

function suggestIdColumn(columns: string[]): string | undefined {
  const lower = columns.map((c) => c.toLowerCase());
  const preferred = ["ns_id", "id", "doc_id", "document_id", "key", "sku"];
  for (const name of preferred) {
    const idx = lower.indexOf(name);
    if (idx >= 0) return columns[idx];
  }
  return columns[0];
}

type Tab = "upload" | "rules";

function classNames(...parts: (string | false | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

export function FirestoreUploader() {
  const [tab, setTab] = useState<Tab>("upload");
  const [credentialsJson, setCredentialsJson] = useState("");
  const [credentials, setCredentials] = useState<ServiceAccountCredentials | null>(
    null,
  );
  const [credError, setCredError] = useState<string | null>(null);
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [options, setOptions] = useState<UploadOptions>(DEFAULT_OPTIONS);
  const [excludeInput, setExcludeInput] = useState("");
  const [loading, setLoading] = useState<"validate" | "upload" | null>(null);
  const [validation, setValidation] = useState<ValidateResult | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [copiedRuleId, setCopiedRuleId] = useState<string | null>(null);
  const [localPreview, setLocalPreview] = useState<Record<string, string> | null>(
    null,
  );
  const [firestoreDatabaseId, setFirestoreDatabaseId] = useState("");
  const [databases, setDatabases] = useState<ListDatabasesResult["databases"]>(
    [],
  );
  const [loadingDatabases, setLoadingDatabases] = useState(false);
  const [databaseError, setDatabaseError] = useState<string | null>(null);

  const parsedExclude = useMemo(
    () =>
      excludeInput
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    [excludeInput],
  );

  const optionsWithExclude = useMemo(
    () => ({ ...options, excludeColumns: parsedExclude }),
    [options, parsedExclude],
  );

  const parseCredentials = useCallback(() => {
    try {
      const parsed = parseServiceAccountJson(credentialsJson);
      setCredentials(parsed);
      setCredError(null);
      setDatabases([]);
      setDatabaseError(null);
      return parsed;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Invalid credentials";
      setCredError(msg);
      setCredentials(null);
      setDatabases([]);
      return null;
    }
  }, [credentialsJson]);

  const listDatabases = useCallback(
    async (credsOverride?: ServiceAccountCredentials) => {
    const creds = credsOverride ?? credentials ?? parseCredentials();
    if (!creds) {
      setDatabaseError("Parse valid credentials first.");
      return;
    }
    setLoadingDatabases(true);
    setDatabaseError(null);
    try {
      const res = await fetch("/api/databases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credentials: creds }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to list databases");
      const result = data as ListDatabasesResult;
      setDatabases(result.databases);
      if (result.databases.length === 1) {
        setFirestoreDatabaseId(result.databases[0].id);
      }
    } catch (err) {
      setDatabaseError(
        err instanceof Error ? err.message : "Failed to list databases",
      );
      setDatabases([]);
    } finally {
      setLoadingDatabases(false);
    }
  },
    [credentials, parseCredentials],
  );

  const uploadPayload = (creds: ServiceAccountCredentials | null, dryRun: boolean) => ({
    credentials: creds ?? { project_id: "", private_key: "", client_email: "" },
    csv,
    firestoreDatabaseId: firestoreDatabaseId.trim() || undefined,
    options: { ...optionsWithExclude, dryRun },
  });

  const runValidateWithCsv = useCallback(
    async (csvText: string, opts: UploadOptions) => {
      const res = await fetch("/api/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          credentials: {},
          csv: csvText,
          options: opts,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Validation failed");
      return data as ValidateResult;
    },
    [],
  );

  const handleFile = useCallback(
    async (file: File) => {
      if (!file.name.toLowerCase().endsWith(".csv")) {
        setApiError("Only CSV files are supported.");
        return;
      }
      try {
        const text = await readFileAsText(file);
        setCsv(text);
        setFileName(file.name);
        setValidation(null);
        setResult(null);
        setApiError(null);
        setExcludeInput("");
        setLocalPreview(parseLocalFirstRow(text));

        const columns = detectColumnsFromCsv(text);
        let validateOpts: UploadOptions | null = null;

        setOptions((o) => {
          const idCol =
            columns.length > 0 ? suggestIdColumn(columns) : o.documentIdColumn;
          const braceCount = (o.collectionPath.match(/\{/g) ?? []).length;
          const collectionPath =
            o.collectionPath.includes("{ns_name") || braceCount > 1
              ? "IFRCSocieties"
              : o.collectionPath;
          const next = {
            ...o,
            documentIdColumn: idCol ?? "ns_id",
            documentIdMode: "column" as const,
            excludeColumns: [],
            collectionPath,
            stripPathVariablesFromData: false,
          };
          validateOpts = { ...next, excludeColumns: [] };
          return next;
        });

        if (validateOpts) {
          const validationResult = await runValidateWithCsv(text, validateOpts);
          setValidation(validationResult);
        }
      } catch (err) {
        setApiError(
          err instanceof Error ? err.message : "Could not read the CSV file.",
        );
      }
    },
    [runValidateWithCsv],
  );

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      const file = e.dataTransfer.files[0];
      if (file) handleFile(file);
    },
    [handleFile],
  );

  const runValidate = async () => {
    if (!csv.trim()) {
      setApiError("Upload a CSV file first.");
      return;
    }
    setLoading("validate");
    setApiError(null);
    setValidation(null);
    setResult(null);
    setLocalPreview(parseLocalFirstRow(csv));

    try {
      const res = await fetch("/api/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credentials: credentials ?? {}, csv, options: optionsWithExclude }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Validation failed");
      setValidation(data as ValidateResult);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : "Validation failed");
    } finally {
      setLoading(null);
    }
  };

  const runUpload = async (dryRun: boolean) => {
    const creds = credentials ?? parseCredentials();
    if (!dryRun && !creds) {
      setApiError("Parse valid service account credentials before uploading.");
      return;
    }
    if (!csv.trim()) {
      setApiError("Upload a CSV file first.");
      return;
    }

    setLoading("upload");
    setApiError(null);
    setValidation(null);
    if (dryRun) setResult(null);

    try {
      const res = await fetch("/api/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          uploadPayload(creds, dryRun),
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        const detail =
          data.appliedExcludes?.length > 0
            ? ` Excluded: ${data.appliedExcludes.join(", ")}.`
            : "";
        throw new Error((data.error ?? "Upload failed") + detail);
      }
      setResult(data as UploadResult);
      if (dryRun) setValidation(null);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setLoading(null);
    }
  };

  const activePreviews = result?.previews ?? validation?.previews ?? [];
  const showValidationMeta = validation && !result;

  const copyRules = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedRuleId(id);
    setTimeout(() => setCopiedRuleId(null), 2000);
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10">
      <header className="relative overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-lg shadow-black/20">
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[var(--mosaic-lime)] to-transparent opacity-80"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute -right-24 -top-24 h-48 w-48 rounded-full bg-[var(--mosaic-lime)]/10 blur-3xl"
          aria-hidden
        />
        <div className="relative flex flex-col gap-6 px-6 py-7 sm:flex-row sm:items-center sm:justify-between sm:gap-8 sm:px-8 sm:py-8">
          <div className="shrink-0">
            <Image
              src="/Primary_logo.png"
              alt="MOSAIC — Monash Students For AI With Communities"
              width={280}
              height={72}
              priority
              className="h-14 w-auto max-w-[min(100%,280px)] object-contain object-left sm:h-16"
            />
          </div>
          <div className="min-w-0 sm:max-w-md sm:border-l sm:border-zinc-800 sm:pl-8">
            <p className="text-xs font-medium uppercase tracking-widest text-[var(--mosaic-lime)]">
              Internal tool
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              Firestore CSV Uploader
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-zinc-400">
              Bulk import CSV rows into Firestore with preview, validation, and merge
              or create modes.
            </p>
          </div>
        </div>
        <div
          className="h-1 bg-gradient-to-r from-[var(--mosaic-lime)]/80 via-[var(--mosaic-lime)] to-[var(--mosaic-lime)]/80"
          aria-hidden
        />
      </header>

      <nav className="flex gap-2 border-b border-zinc-200 dark:border-zinc-800">
        {(
          [
            ["upload", "Upload"],
            ["rules", "Security rules"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={classNames(
              "border-b-2 px-4 py-2 text-sm font-medium transition-colors",
              tab === id
                ? "border-[var(--mosaic-lime)] text-zinc-900 dark:text-[var(--mosaic-lime)]"
                : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200",
            )}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === "rules" ? (
        <section className="space-y-6">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-100">
            <strong>Important:</strong> This tool uses the Firebase Admin SDK. Admin
            requests bypass Firestore security rules. Use a staging project, dry run,
            and least-privilege service accounts in production.
          </div>
          <ul className="grid gap-2 sm:grid-cols-2">
            {UPLOAD_TIPS.map((tip) => (
              <li
                key={tip}
                className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-300"
              >
                {tip}
              </li>
            ))}
          </ul>
          <div className="space-y-4">
            {SECURITY_RULE_EXAMPLES.map((example) => (
              <article
                key={example.id}
                className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800"
              >
                <div className="flex items-start justify-between gap-4 border-b border-zinc-200 bg-zinc-50 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900/60">
                  <div>
                    <h3 className="font-medium text-zinc-900 dark:text-zinc-100">
                      {example.title}
                    </h3>
                    <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                      {example.description}
                    </p>
                    {example.notes && (
                      <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-500">
                        {example.notes}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => copyRules(example.id, example.rules)}
                    className="shrink-0 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium hover:bg-zinc-50 dark:border-zinc-600 dark:bg-zinc-800 dark:hover:bg-zinc-700"
                  >
                    {copiedRuleId === example.id ? "Copied" : "Copy"}
                  </button>
                </div>
                <pre className="overflow-x-auto bg-zinc-950 p-4 text-xs leading-relaxed text-emerald-100">
                  {example.rules}
                </pre>
              </article>
            ))}
          </div>
        </section>
      ) : (
        <div className="grid gap-8 lg:grid-cols-2">
          <div className="space-y-6">
            <section className="rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
              <h2 className="text-lg font-medium">Service account</h2>
              <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                Paste the JSON key from Firebase Console → Project settings →
                Service accounts → Generate new private key. Credentials are sent
                only to your server during upload and are not stored.
              </p>
              <textarea
                value={credentialsJson}
                onChange={(e) => {
                  setCredentialsJson(e.target.value);
                  setCredentials(null);
                  setCredError(null);
                }}
                rows={8}
                placeholder='{"type":"service_account","project_id":"..."}'
                className="mt-3 w-full rounded-lg border border-zinc-300 bg-white p-3 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                spellCheck={false}
              />
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    const parsed = parseCredentials();
                    if (parsed) void listDatabases(parsed);
                  }}
                  className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                >
                  Parse credentials
                </button>
                <button
                  type="button"
                  disabled={loadingDatabases}
                  onClick={() => void listDatabases()}
                  className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-600 dark:hover:bg-zinc-900"
                >
                  {loadingDatabases ? "Listing…" : "List databases"}
                </button>
                {credentials && (
                  <span className="text-sm text-emerald-600 dark:text-emerald-400">
                    Connected to {credentials.project_id}
                  </span>
                )}
                {credError && (
                  <span className="text-sm text-red-600 dark:text-red-400">
                    {credError}
                  </span>
                )}
              </div>
              <div className="mt-4 space-y-3 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                <label className="block">
                  <span className="text-sm font-medium">Firestore database</span>
                  <p className="mt-1 text-xs text-zinc-500">
                    One Firebase project can have multiple Firestore databases. Leave
                    empty or use <code className="text-xs">(default)</code> for the
                    primary database.
                  </p>
                  {databases.length > 0 ? (
                    <select
                      value={firestoreDatabaseId}
                      onChange={(e) => setFirestoreDatabaseId(e.target.value)}
                      className="mt-2 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                    >
                      {!databases.some((db) => db.id === "(default)") && (
                        <option value="">(default)</option>
                      )}
                      {databases.map((db) => (
                        <option
                          key={db.id}
                          value={db.id === "(default)" ? "" : db.id}
                        >
                          {db.label}
                          {db.locationId ? ` · ${db.locationId}` : ""}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={firestoreDatabaseId}
                      onChange={(e) => setFirestoreDatabaseId(e.target.value)}
                      placeholder="(default) or your-database-id"
                      className="mt-2 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                    />
                  )}
                </label>
                {databaseError && (
                  <p className="text-sm text-red-600 dark:text-red-400">
                    {databaseError}
                  </p>
                )}
              </div>
            </section>

            <section className="rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
              <h2 className="text-lg font-medium">CSV file</h2>
              <div
                onDrop={onDrop}
                onDragOver={(e) => e.preventDefault()}
                className="mt-3 flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-zinc-300 bg-zinc-50 px-6 py-10 dark:border-zinc-700 dark:bg-zinc-900/40"
              >
                <p className="text-sm text-zinc-600 dark:text-zinc-400">
                  Drag & drop a .csv file or choose one
                </p>
                <label className="mt-4 cursor-pointer rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500">
                  Select CSV
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleFile(file);
                    }}
                  />
                </label>
                {fileName && (
                  <p className="mt-3 text-sm font-medium text-zinc-800 dark:text-zinc-200">
                    {fileName} · {csv.split("\n").length} lines
                  </p>
                )}
                {localPreview && (
                  <div className="mt-4 w-full rounded-lg border border-zinc-200 bg-white p-3 text-left dark:border-zinc-700 dark:bg-zinc-950">
                    <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                      Raw CSV row (before upload options)
                    </p>
                    <pre className="mt-2 max-h-40 overflow-auto font-mono text-xs text-zinc-700 dark:text-zinc-300">
                      {JSON.stringify(localPreview, null, 2)}
                    </pre>
                  </div>
                )}
                {validation?.previews?.[0] && !result && (
                  <div className="mt-3 w-full rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-left dark:border-emerald-900 dark:bg-emerald-950/30">
                    <p className="text-xs font-medium uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                      Document to upload (with current options)
                    </p>
                    <pre className="mt-2 max-h-40 overflow-auto font-mono text-xs text-emerald-900 dark:text-emerald-100">
                      {JSON.stringify(
                        {
                          path: validation.previews[0].path,
                          ...validation.previews[0].data,
                        },
                        null,
                        2,
                      )}
                    </pre>
                  </div>
                )}
              </div>
            </section>
          </div>

          <div className="space-y-6">
            <section className="rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
              <h2 className="text-lg font-medium">Upload options</h2>
              <div className="mt-4 space-y-4">
                <label className="block">
                  <span className="text-sm font-medium">Collection path</span>
                  <input
                    type="text"
                    value={options.collectionPath}
                    onChange={(e) =>
                      setOptions((o) => ({ ...o, collectionPath: e.target.value }))
                    }
                    placeholder="products or orgs/{orgId}/items"
                    className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                  />
                  <span className="mt-1 block text-xs text-zinc-500">
                    Use <code className="text-xs">IFRCSocieties</code> plus document ID
                    column <code className="text-xs">ns_id</code>. Do not put name columns in
                    the path (wrong:{" "}
                    <code className="text-xs">IFRCSocieties{"{ns_name_en_official}"}</code>).
                  </span>
                </label>

                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-sm font-medium">Document ID</span>
                    <select
                      value={options.documentIdMode}
                      onChange={(e) =>
                        setOptions((o) => ({
                          ...o,
                          documentIdMode: e.target.value as UploadOptions["documentIdMode"],
                        }))
                      }
                      className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                    >
                      <option value="column">From CSV column</option>
                      <option value="auto">Auto-generate</option>
                    </select>
                  </label>
                  {options.documentIdMode === "column" && (
                    <label className="block">
                      <span className="text-sm font-medium">ID column name</span>
                      <input
                        type="text"
                        value={options.documentIdColumn ?? ""}
                        onChange={(e) =>
                          setOptions((o) => ({
                            ...o,
                            documentIdColumn: e.target.value,
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                      />
                    </label>
                  )}
                </div>

                <label className="block">
                  <span className="text-sm font-medium">Write mode</span>
                  <select
                    value={options.writeMode}
                    onChange={(e) =>
                      setOptions((o) => ({
                        ...o,
                        writeMode: e.target.value as UploadOptions["writeMode"],
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                  >
                    <option value="merge">
                      Merge — update existing docs, add fields
                    </option>
                    <option value="set">Set — replace entire document</option>
                    <option value="create">
                      Create — fail if document ID already exists
                    </option>
                  </select>
                </label>

                <label className="block">
                  <span className="text-sm font-medium">Batch size (1–500)</span>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={options.batchSize}
                    onChange={(e) =>
                      setOptions((o) => ({
                        ...o,
                        batchSize: Number(e.target.value) || 400,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </label>

                <label className="block">
                  <span className="text-sm font-medium">
                    Exclude columns (comma-separated)
                  </span>
                  <input
                    type="text"
                    value={excludeInput}
                    onChange={(e) => setExcludeInput(e.target.value)}
                    placeholder="internal_notes, temp_flag"
                    autoComplete="off"
                    name="firestore-uploader-exclude-cols"
                    className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                  />
                  {parsedExclude.length > 0 && (
                    <span className="mt-1 block text-xs text-amber-700 dark:text-amber-300">
                      Excluding: {parsedExclude.join(", ")}
                    </span>
                  )}
                </label>

                <div className="flex flex-col gap-2">
                  {(
                    [
                      ["skipEmptyRows", "Skip empty rows"],
                      ["typeInference", "Infer types (numbers, booleans, JSON, dates)"],
                      [
                        "stripDocumentIdFromData",
                        "Exclude ID column from document body",
                      ],
                      [
                        "stripPathVariablesFromData",
                        "Exclude {path variables} from document body",
                      ],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={options[key]}
                        onChange={(e) =>
                          setOptions((o) => ({ ...o, [key]: e.target.checked }))
                        }
                        className="rounded border-zinc-400"
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </div>
            </section>

            <section className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={loading !== null}
                onClick={runValidate}
                className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-600 dark:hover:bg-zinc-900"
              >
                {loading === "validate" ? "Validating…" : "Validate CSV"}
              </button>
              <button
                type="button"
                disabled={loading !== null}
                onClick={() => runUpload(true)}
                className="rounded-lg border border-emerald-600 px-4 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
              >
                {loading === "upload" ? "Running…" : "Dry run"}
              </button>
              <button
                type="button"
                disabled={loading !== null}
                onClick={() => runUpload(false)}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {loading === "upload" ? "Uploading…" : "Upload to Firestore"}
              </button>
            </section>

            {apiError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                {apiError}
              </div>
            )}

            {(showValidationMeta || result) && (
              <section className="rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
                <h2 className="text-lg font-medium">
                  {result?.dryRun ? "Dry run result" : result ? "Upload result" : "Validation"}
                </h2>
                {showValidationMeta && (
                  <div className="mt-3 space-y-2 text-sm">
                    <p>
                      Status:{" "}
                      <span
                        className={
                          validation.valid
                            ? "font-medium text-emerald-600"
                            : "font-medium text-red-600"
                        }
                      >
                        {validation.valid ? "Valid" : "Issues found"}
                      </span>{" "}
                      · {validation.rowCount} rows · Columns:{" "}
                      {validation.columns.join(", ") || "—"}
                    </p>
                    {validation.warnings.map((w) => (
                      <p key={w} className="text-amber-700 dark:text-amber-300">
                        {w}
                      </p>
                    ))}
                  </div>
                )}
                {result && (
                  <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
                    {result.dryRun ? "Preview only — nothing written." : "Upload complete."}{" "}
                    {result.firestoreDatabaseId && (
                      <>Database: {result.firestoreDatabaseId} · </>
                    )}
                    Success: {result.success} · Failed: {result.failed} · Total:{" "}
                    {result.totalRows}
                  </p>
                )}
                {activePreviews.length > 0 ? (
                  <div className="mt-4 space-y-3">
                    <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                      Preview (first rows)
                    </p>
                    {activePreviews.map((p) => (
                      <div
                        key={`${p.row}-${p.path}`}
                        className="rounded-lg bg-zinc-950 p-3 font-mono text-xs text-zinc-300"
                      >
                        <div className="text-emerald-400">
                          Row {p.row}: {p.path}
                        </div>
                        <pre className="mt-2 overflow-x-auto whitespace-pre-wrap">
                          {JSON.stringify(p.data, null, 2)}
                        </pre>
                      </div>
                    ))}
                  </div>
                ) : null}
                {((validation?.errors ?? result?.errors) ?? []).length > 0 && (
                  <div className="mt-4">
                    <p className="text-sm font-medium text-red-600">Errors</p>
                    <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-sm">
                      {(validation?.errors ?? result?.errors ?? []).map((err) => (
                        <li key={`${err.row}-${err.message}`} className="text-red-700 dark:text-red-300">
                          Row {err.row}: {err.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
