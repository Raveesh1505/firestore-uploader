# Firestore CSV Uploader

A Next.js app to bulk-import CSV rows into [Cloud Firestore](https://firebase.google.com/docs/firestore) using a Firebase **service account**. Includes validation, dry run, merge/set/create modes, dynamic collection paths, and a **security rules** reference tab.

## Features

- **Service account auth** — paste your Firebase service account JSON (Admin SDK)
- **CSV upload** — drag-and-drop or file picker (`.csv` only)
- **Collection targeting** — top-level or nested paths with `{column}` placeholders, e.g. `orgs/{orgId}/products`
- **Document IDs** — from a CSV column or auto-generated
- **Write modes**
  - **Merge** — add/update fields on existing documents
  - **Set** — replace the full document
  - **Create** — fail if the document ID already exists
- **Type inference** — numbers, booleans, JSON, ISO dates → Firestore `Timestamp`
- **Nested fields** — column headers like `address.city`
- **GeoPoint** — pair columns `location_lat` / `location_lng`
- **Validate** and **dry run** before writing
- **Security rules** tab with copyable examples and upload tips

## Getting started

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Firebase setup

1. Create or open a project in [Firebase Console](https://console.firebase.google.com/).
2. Enable **Cloud Firestore**.
3. **Project settings → Service accounts → Generate new private key** and paste the JSON into the app.
4. Ensure the service account has permission to write to Firestore (default Editor role is sufficient for imports).
5. If your project has **multiple Firestore databases**, click **List databases** and select the target database (otherwise uploads go to the `(default)` database).

> **Security:** Credentials are sent to your Next.js server only for the upload request and are not persisted by this app. Prefer a staging project and a dedicated import service account.

## CSV format

Example `products.csv`:

```csv
id,name,price,active,address.city
sku-001,Widget,19.99,true,Seattle
sku-002,Gadget,29.5,false,Portland
```

With options: collection `products`, document ID column `id`, write mode **merge**.

### Dynamic collection path

CSV:

```csv
orgId,userId,role
acme,u1,admin
```

Collection path: `orgs/{orgId}/members/{userId}` — each row resolves path segments from columns.

## Scripts

| Command       | Description        |
|---------------|--------------------|
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run start` | Run production   |
| `npm run lint` | ESLint            |

## Deploy

Deploy like any Next.js app (e.g. Vercel). Set no extra env vars unless you later add server-side credential storage.

**Note:** Large CSV uploads may hit serverless body size or timeout limits; split very large files or run locally for big imports.
