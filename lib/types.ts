export interface ServiceAccountCredentials {
  type?: string;
  project_id: string;
  private_key: string;
  client_email: string;
  private_key_id?: string;
  client_id?: string;
}

export type DocumentIdMode = "auto" | "column";
export type WriteMode = "set" | "merge" | "create";

export interface UploadOptions {
  collectionPath: string;
  documentIdMode: DocumentIdMode;
  documentIdColumn?: string;
  writeMode: WriteMode;
  batchSize: number;
  dryRun: boolean;
  skipEmptyRows: boolean;
  typeInference: boolean;
  excludeColumns: string[];
  stripDocumentIdFromData: boolean;
  /** Remove {placeholders} used in collection path from document body (default on). */
  stripPathVariablesFromData: boolean;
}

export interface ParsedRow {
  rowIndex: number;
  documentId: string | undefined;
  collectionPath: string;
  data: Record<string, unknown>;
}

export interface RowError {
  row: number;
  message: string;
}

export interface UploadResult {
  success: number;
  failed: number;
  skipped: number;
  totalRows: number;
  errors: RowError[];
  dryRun: boolean;
  firestoreDatabaseId?: string;
  previews: Array<{
    row: number;
    documentId: string;
    path: string;
    data: Record<string, unknown>;
  }>;
}

export interface ValidateResult {
  valid: boolean;
  rowCount: number;
  columns: string[];
  previews: UploadResult["previews"];
  errors: RowError[];
  warnings: string[];
}

export interface UploadRequestBody {
  credentials: ServiceAccountCredentials;
  csv: string;
  options: UploadOptions;
  /** Named Firestore database in the project; omit or "(default)" for the default DB. */
  firestoreDatabaseId?: string;
}

export interface ListDatabasesRequestBody {
  credentials: ServiceAccountCredentials;
}

export interface ListDatabasesResult {
  projectId: string;
  databases: Array<{
    id: string;
    label: string;
    type?: string;
    locationId?: string;
  }>;
}
