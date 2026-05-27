export interface SecurityRuleExample {
  id: string;
  title: string;
  description: string;
  rules: string;
  notes?: string;
}

export const SECURITY_RULE_EXAMPLES: SecurityRuleExample[] = [
  {
    id: "admin-only",
    title: "Admin SDK only (server writes)",
    description:
      "Client apps cannot write; your uploader uses the Admin SDK and bypasses these rules. Still lock down client access.",
    rules: `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if false;
    }
  }
}`,
    notes:
      "Service account uploads ignore security rules. Use this when all writes go through trusted backends.",
  },
  {
    id: "authenticated-read",
    title: "Authenticated read, no client write",
    description: "Signed-in users can read; only Admin SDK can write (e.g. bulk CSV import).",
    rules: `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /products/{productId} {
      allow read: if request.auth != null;
      allow write: if false;
    }
  }
}`,
  },
  {
    id: "owner-documents",
    title: "User owns their documents",
    description: "Users can read/write only documents where userId matches auth uid.",
    rules: `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId}/{document=**} {
      allow read, write: if request.auth != null
        && request.auth.uid == userId;
    }
  }
}`,
    notes:
      "Use path templates like users/{userId}/orders when uploading to subcollections.",
  },
  {
    id: "csv-import-collection",
    title: "Import collection with validation",
    description:
      "Allow creates with required fields and types—useful if clients also write to the same collection.",
    rules: `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /catalog/{itemId} {
      allow read: if true;
      allow create: if request.resource.data.keys().hasAll(['name', 'sku', 'price'])
        && request.resource.data.price is number
        && request.resource.data.sku is string;
      allow update: if request.resource.data.diff(resource.data)
        .affectedKeys().hasOnly(['price', 'stock']);
      allow delete: if false;
    }
  }
}`,
  },
  {
    id: "role-based",
    title: "Custom claims (admin role)",
    description: "Admins (custom claim) can write; others read only.",
    rules: `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /reports/{reportId} {
      allow read: if request.auth != null;
      allow write: if request.auth != null
        && request.auth.token.admin == true;
    }
  }
}`,
  },
];

export const UPLOAD_TIPS = [
  "Projects can have multiple Firestore databases—pick the correct one before upload (not just the default).",
  "Admin SDK bypasses security rules—test imports in a staging project first.",
  "Use dry run to preview document paths and IDs before committing.",
  "Collection paths support variables: orgs/{orgId}/members reads orgId from CSV.",
  "Use merge mode to update existing documents without overwriting untouched fields.",
  "Use create mode to fail when a document ID already exists.",
  "Column headers with dots (address.city) become nested objects.",
  "Columns ending in _lat and _lng (same prefix) become GeoPoint fields.",
  "ISO date strings are converted to Firestore Timestamps when type inference is on.",
];
