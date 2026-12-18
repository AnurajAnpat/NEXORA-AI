import type { FirebaseAppletConfig, VerifiedUserContext } from '../config/firebaseConfig.ts';

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

interface FirestoreDocument {
  name: string;
  fields?: Record<string, FirestoreValue>;
  createTime?: string;
  updateTime?: string;
}

export class FirestoreRestError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 500) {
    super(message);
    this.name = 'FirestoreRestError';
    this.statusCode = statusCode;
  }
}

function encodeValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (Number.isInteger(val)) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.filter((v) => v !== undefined).map((v) => encodeValue(v)),
      },
    };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = encodeValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function decodeValue(val: FirestoreValue | undefined): unknown {
  if (!val) return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number.parseInt(val.integerValue, 10);
  if ('doubleValue' in val) return val.doubleValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('stringValue' in val) return val.stringValue;
  if ('arrayValue' in val) {
    return (val.arrayValue.values ?? []).map((v) => decodeValue(v));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields ?? {})) {
      out[k] = decodeValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeFields(fields?: Record<string, FirestoreValue>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeValue(v);
  }
  return out;
}

function encodeFields(obj: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      fields[k] = encodeValue(v);
    }
  }
  return fields;
}

export class FirestoreRestClient {
  private readonly cfg: FirebaseAppletConfig;

  constructor(cfg: FirebaseAppletConfig) {
    this.cfg = cfg;
  }

  private get databasePath(): string {
    return `projects/${this.cfg.projectId}/databases/${this.cfg.firestoreDatabaseId}`;
  }

  private get documentsRoot(): string {
    return `https://firestore.googleapis.com/v1/${this.databasePath}/documents`;
  }

  private async fetchFirestore(
    url: string,
    idToken: string,
    init?: RequestInit,
  ): Promise<Response> {
    return fetch(url, {
      ...init,
      signal: AbortSignal.timeout(12_000),
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
  }

  private async handleErrorResponse(res: Response, context: string): Promise<never> {
    let detail = `Firestore ${context} failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      if (body?.error?.message) {
        detail = `Firestore ${context}: ${body.error.message}`;
      }
    } catch {
      // ignore json parse failure
    }
    throw new FirestoreRestError(detail, res.status);
  }

  async ensureWorkspace(user: VerifiedUserContext): Promise<void> {
    const docPath = `${this.documentsRoot}/users/${encodeURIComponent(user.uid)}`;
    const existingRes = await this.fetchFirestore(docPath, user.idToken, {
      method: 'GET',
    });

    if (existingRes.ok) {
      return;
    }

    if (existingRes.status !== 404) {
      await this.handleErrorResponse(existingRes, 'workspace lookup');
    }

    const fullDocName = `${this.databasePath}/documents/users/${user.uid}`;
    const commitRes = await this.fetchFirestore(
      `${this.documentsRoot}:commit`,
      user.idToken,
      {
        method: 'POST',
        body: JSON.stringify({
          writes: [
            {
              currentDocument: { exists: false },
              update: {
                name: fullDocName,
                fields: encodeFields({ ownerId: user.uid }),
              },
              updateTransforms: [
                { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
          ],
        }),
      },
    );

    if (!commitRes.ok) {
      // Ignore ALREADY_EXISTS race condition if two concurrent requests created workspace
      const errText = await commitRes.text();
      if (commitRes.status === 409 || errText.includes('ALREADY_EXISTS')) {
        return;
      }
      throw new FirestoreRestError(
        `Firestore workspace creation failed (${commitRes.status}): ${errText}`,
        commitRes.status,
      );
    }
  }

  async getDoc<T extends Record<string, unknown>>(
    user: VerifiedUserContext,
    subpath: string,
  ): Promise<T | null> {
    const res = await this.fetchFirestore(
      `${this.documentsRoot}/${subpath}`,
      user.idToken,
      { method: 'GET' },
    );

    if (res.status === 404) {
      return null;
    }

    if (!res.ok) {
      await this.handleErrorResponse(res, `get ${subpath}`);
    }

    const doc = (await res.json()) as FirestoreDocument;
    return decodeFields(doc.fields) as T;
  }

  async listOwnedSubcollection<T extends Record<string, unknown>>(
    user: VerifiedUserContext,
    collectionId: string,
    limitCount = 100,
  ): Promise<T[]> {
    await this.ensureWorkspace(user);
    const parent = `${this.databasePath}/documents/users/${user.uid}`;
    const res = await this.fetchFirestore(
      `${this.documentsRoot}:runQuery`,
      user.idToken,
      {
        method: 'POST',
        body: JSON.stringify({
          parent,
          structuredQuery: {
            from: [{ collectionId }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'ownerId' },
                op: 'EQUAL',
                value: { stringValue: user.uid },
              },
            },
            limit: limitCount,
          },
        }),
      },
    );

    if (!res.ok) {
      await this.handleErrorResponse(res, `list ${collectionId}`);
    }

    const rows = (await res.json()) as Array<{ document?: FirestoreDocument }>;
    const items: T[] = [];
    for (const row of rows) {
      if (row.document?.fields) {
        items.push(decodeFields(row.document.fields) as T);
      }
    }
    return items;
  }

  async createDoc<T extends Record<string, unknown>>(
    user: VerifiedUserContext,
    subpath: string,
    data: Omit<T, 'createdAt' | 'updatedAt'>,
    includeUpdatedAt = true,
  ): Promise<T> {
    await this.ensureWorkspace(user);
    const fullDocName = `${this.databasePath}/documents/${subpath}`;
    const transforms = [
      { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
    ];
    if (includeUpdatedAt) {
      transforms.push({
        fieldPath: 'updatedAt',
        setToServerValue: 'REQUEST_TIME',
      });
    }

    const cleanData: Record<string, unknown> = { ...data };
    delete cleanData.createdAt;
    delete cleanData.updatedAt;

    const res = await this.fetchFirestore(
      `${this.documentsRoot}:commit`,
      user.idToken,
      {
        method: 'POST',
        body: JSON.stringify({
          writes: [
            {
              currentDocument: { exists: false },
              update: {
                name: fullDocName,
                fields: encodeFields(cleanData),
              },
              updateTransforms: transforms,
            },
          ],
        }),
      },
    );

    if (!res.ok) {
      await this.handleErrorResponse(res, `create ${subpath}`);
    }

    const created = await this.getDoc<T>(user, subpath);
    if (!created) {
      throw new FirestoreRestError(
        `Document ${subpath} was committed but could not be read back.`,
        500,
      );
    }
    return created;
  }

  async updateDocFields<T extends Record<string, unknown>>(
    user: VerifiedUserContext,
    subpath: string,
    patchFields: Record<string, unknown>,
    expectedUpdateTime?: string,
  ): Promise<T> {
    const fullDocName = `${this.databasePath}/documents/${subpath}`;
    const cleanPatch: Record<string, unknown> = { ...patchFields };
    delete cleanPatch.updatedAt;
    delete cleanPatch.createdAt;
    delete cleanPatch.ownerId;
    delete cleanPatch.id;

    const fieldPaths = Object.keys(cleanPatch);
    const currentDocument = expectedUpdateTime
      ? { updateTime: expectedUpdateTime }
      : { exists: true };

    const res = await this.fetchFirestore(
      `${this.documentsRoot}:commit`,
      user.idToken,
      {
        method: 'POST',
        body: JSON.stringify({
          writes: [
            {
              currentDocument,
              updateMask: { fieldPaths },
              update: {
                name: fullDocName,
                fields: encodeFields(cleanPatch),
              },
              updateTransforms: [
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
          ],
        }),
      },
    );

    if (!res.ok) {
      await this.handleErrorResponse(res, `update ${subpath}`);
    }

    const updated = await this.getDoc<T>(user, subpath);
    if (!updated) {
      throw new FirestoreRestError(
        `Document ${subpath} could not be read back after update.`,
        500,
      );
    }
    return updated;
  }

  async deleteDoc(user: VerifiedUserContext, subpath: string): Promise<boolean> {
    const res = await this.fetchFirestore(
      `${this.documentsRoot}/${subpath}`,
      user.idToken,
      { method: 'DELETE' },
    );

    if (res.status === 404) {
      return false;
    }

    if (!res.ok) {
      await this.handleErrorResponse(res, `delete ${subpath}`);
    }

    return true;
  }
}
