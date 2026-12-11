import { FIREBASE_PROJECT_ID, FIRESTORE_DATABASE_ID } from './firebaseAdminAuth.ts';

interface FirestoreRestValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  nullValue?: null;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
}

interface FirestoreRestDoc {
  name?: string;
  fields?: Record<string, FirestoreRestValue>;
}

function decodeValue(val: FirestoreRestValue): unknown {
  if (val.stringValue !== undefined) return val.stringValue;
  if (val.booleanValue !== undefined) return val.booleanValue;
  if (val.integerValue !== undefined) return Number(val.integerValue);
  if (val.doubleValue !== undefined) return Number(val.doubleValue);
  if (val.timestampValue !== undefined) return Date.parse(val.timestampValue);
  if (val.nullValue !== undefined) return null;
  if (val.arrayValue !== undefined) {
    return (val.arrayValue.values ?? []).map(decodeValue);
  }
  if (val.mapValue !== undefined) {
    return decodeFields(val.mapValue.fields ?? {});
  }
  return null;
}

export function decodeFields(fields: Record<string, FirestoreRestValue>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeValue(v);
  }
  return out;
}

function baseUrl() {
  return `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents`;
}

export async function getFirestoreDocRest(
  path: string,
  bearerToken?: string,
): Promise<Record<string, unknown> | null> {
  const headers: Record<string, string> = {};
  if (bearerToken) {
    headers['Authorization'] = `Bearer ${bearerToken}`;
  }
  const res = await fetch(`${baseUrl()}/${path}`, { headers });
  if (res.status === 404 || res.status === 403) {
    return null;
  }
  if (!res.ok) {
    throw new Error(`Firestore REST GET ${path} failed with ${res.status}`);
  }
  const doc = (await res.json()) as FirestoreRestDoc;
  const id = doc.name ? doc.name.split('/').pop() : undefined;
  return { id, ...decodeFields(doc.fields ?? {}) };
}

export async function listFirestoreCollectionRest(
  collectionPath: string,
  bearerToken?: string,
  pageSize = 50,
): Promise<Record<string, unknown>[]> {
  const headers: Record<string, string> = {};
  if (bearerToken) {
    headers['Authorization'] = `Bearer ${bearerToken}`;
  }
  const res = await fetch(`${baseUrl()}/${collectionPath}?pageSize=${pageSize}`, { headers });
  if (!res.ok) {
    return [];
  }
  const body = (await res.json()) as { documents?: FirestoreRestDoc[] };
  return (body.documents ?? []).map((doc) => {
    const id = doc.name ? doc.name.split('/').pop() : undefined;
    return { id, ...decodeFields(doc.fields ?? {}) };
  });
}
