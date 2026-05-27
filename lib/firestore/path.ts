import type {
  CollectionReference,
  DocumentReference,
  Firestore,
} from "firebase-admin/firestore";

export function extractPathVariables(template: string): string[] {
  const vars: string[] = [];
  const re = /\{([^}]+)\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(template)) !== null) {
    vars.push(match[1].trim());
  }
  return vars;
}

export function formatDocumentPath(
  collectionPath: string,
  documentId?: string,
): string {
  if (!documentId) return collectionPath;
  return `${collectionPath}/${documentId}`;
}

/** Split a resolved path into Firestore collection path + document id when needed. */
export function normalizeCollectionAndDocumentId(
  resolvedPath: string,
  documentIdFromColumn?: string,
): { collectionPath: string; documentId?: string } {
  const parts = resolvedPath.split("/").filter(Boolean);

  if (parts.length === 0) {
    throw new Error("Collection path is empty.");
  }

  if (documentIdFromColumn) {
    if (parts.length >= 2 && parts[parts.length - 1] === documentIdFromColumn) {
      return {
        collectionPath: parts.slice(0, -1).join("/"),
        documentId: documentIdFromColumn,
      };
    }
    return { collectionPath: resolvedPath, documentId: documentIdFromColumn };
  }

  if (parts.length % 2 === 0) {
    return {
      collectionPath: parts.slice(0, -1).join("/"),
      documentId: parts[parts.length - 1],
    };
  }

  return { collectionPath: resolvedPath, documentId: undefined };
}

export function getDocumentRef(
  db: Firestore,
  collectionPath: string,
  documentId?: string,
): DocumentReference {
  const parts = collectionPath.split("/").filter(Boolean);
  if (parts.length === 0) {
    throw new Error("Invalid collection path.");
  }

  if (parts.length === 1) {
    const col = db.collection(parts[0]);
    return documentId ? col.doc(documentId) : col.doc();
  }

  let ref: CollectionReference | DocumentReference = db.collection(parts[0]);

  for (let i = 1; i < parts.length; i++) {
    if (i % 2 === 1) {
      ref = (ref as CollectionReference).doc(parts[i]);
    } else {
      ref = (ref as DocumentReference).collection(parts[i]);
    }
  }

  if (parts.length % 2 === 0) {
    throw new Error(
      `Path "${collectionPath}" points to a document; omit document ID or use a collection path.`,
    );
  }

  const collectionRef = ref as CollectionReference;
  return documentId ? collectionRef.doc(documentId) : collectionRef.doc();
}
