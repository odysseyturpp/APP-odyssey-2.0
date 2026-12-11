import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit as firestoreLimit,
  query,
  runTransaction as firestoreRunTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where as firestoreWhere,
  type Firestore,
  type QueryConstraint,
} from 'firebase/firestore';
import {
  getFirebaseDb,
  handleFirestoreError,
  OperationType,
  testConnection,
} from '../../lib/firebase';
import type { AuthUsuario, PermissaoSistema } from '../../types/odyssey';

export class OdysseyServiceError extends Error {
  public readonly code: string;
  public readonly status?: number;
  public readonly details?: unknown;

  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'OdysseyServiceError';
    this.code = code;
    this.details = details;
  }
}

export interface StoreWhereFilter {
  field: string;
  op: '==' | 'in' | 'array-contains';
  value: unknown;
}

export interface ListDocsOptions {
  filters?: StoreWhereFilter[];
  limitCount?: number;
}

export interface OdysseyStoreTransaction {
  getDoc<T = Record<string, unknown>>(
    collectionName: string,
    id: string
  ): Promise<T | null>;
  listDocs<T = Record<string, unknown>>(
    collectionName: string,
    options?: ListDocsOptions
  ): Promise<T[]>;
  setDoc(
    collectionName: string,
    id: string,
    data: Record<string, unknown>
  ): Promise<void>;
  updateDoc(
    collectionName: string,
    id: string,
    patch: Record<string, unknown>
  ): Promise<void>;
  deleteDoc(collectionName: string, id: string): Promise<void>;
}

export interface OdysseyAuthContext {
  uid: string;
  email: string;
  emailVerified: boolean;
  usuario?: AuthUsuario | null;
}

export interface OdysseyStore {
  readonly kind: 'firestore' | 'memory';
  getAuthContext(): Promise<OdysseyAuthContext | null>;
  serverTimestampValue(): unknown;
  deleteFieldValue(): unknown;
  nowIso(): string;
  getDoc<T = Record<string, unknown>>(
    collectionName: string,
    id: string
  ): Promise<T | null>;
  listDocs<T = Record<string, unknown>>(
    collectionName: string,
    options?: ListDocsOptions
  ): Promise<T[]>;
  setDoc(
    collectionName: string,
    id: string,
    data: Record<string, unknown>
  ): Promise<void>;
  updateDoc(
    collectionName: string,
    id: string,
    patch: Record<string, unknown>
  ): Promise<void>;
  deleteDoc(collectionName: string, id: string): Promise<void>;
  runTransaction<T>(
    fn: (tx: OdysseyStoreTransaction) => Promise<T>
  ): Promise<T>;
  checkConnection(): Promise<{ ok: boolean; message: string }>;
}

export function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out as T;
}

const timestampFieldsMap = new WeakMap<object, Set<string>>();

export function hasTimestampField(docObj: unknown, field: string): boolean {
  if (!docObj || typeof docObj !== 'object') return false;
  return timestampFieldsMap.get(docObj)?.has(field) ?? false;
}

function markTimestampFields(docObj: object, fields: Iterable<string>): void {
  const set = new Set<string>(fields);
  if (set.size > 0) {
    timestampFieldsMap.set(docObj, set);
  }
}

export function normalizeDocValues<T = Record<string, unknown>>(
  raw: Record<string, unknown> | undefined | null,
  fallbackId?: string
): T | null {
  if (!raw) return null;
  const out: Record<string, unknown> = {};
  const tsFields: string[] = [];
  for (const [key, value] of Object.entries(raw)) {
    if (value instanceof Timestamp) {
      out[key] = value.toDate().toISOString();
      tsFields.push(key);
    } else if (
      value &&
      typeof value === 'object' &&
      'toDate' in value &&
      typeof (value as { toDate?: unknown }).toDate === 'function'
    ) {
      out[key] = (value as { toDate: () => Date }).toDate().toISOString();
      tsFields.push(key);
    } else {
      out[key] = value;
    }
  }
  if (fallbackId && !out.id) {
    out.id = fallbackId;
  }
  markTimestampFields(out, tsFields);
  return out as T;
}

export class FirestoreWebStore implements OdysseyStore {
  public readonly kind = 'firestore' as const;
  private readonly getDbFn: () => Firestore | null;
  private readonly getAuthFn: () => Promise<OdysseyAuthContext | null>;

  constructor(
    getDbFn: () => Firestore | null = getFirebaseDb,
    getAuthFn: () => Promise<OdysseyAuthContext | null>
  ) {
    this.getDbFn = getDbFn;
    this.getAuthFn = getAuthFn;
  }

  private requireDb(): Firestore {
    const db = this.getDbFn();
    if (!db) {
      throw new OdysseyServiceError(
        'FIREBASE_NAO_DISPONIVEL',
        'Cloud Firestore está disponível apenas no ambiente de navegador.'
      );
    }
    return db;
  }

  getAuthContext(): Promise<OdysseyAuthContext | null> {
    return this.getAuthFn();
  }

  serverTimestampValue(): unknown {
    return serverTimestamp();
  }

  deleteFieldValue(): unknown {
    return deleteField();
  }

  nowIso(): string {
    return new Date().toISOString();
  }

  async getDoc<T = Record<string, unknown>>(
    collectionName: string,
    id: string
  ): Promise<T | null> {
    const db = this.requireDb();
    const path = `${collectionName}/${id}`;
    try {
      const snap = await getDoc(doc(db, collectionName, id));
      if (!snap.exists()) return null;
      return normalizeDocValues<T>(snap.data(), snap.id);
    } catch (error) {
      if (error instanceof OdysseyServiceError) throw error;
      handleFirestoreError(error, OperationType.GET, path);
    }
  }

  async listDocs<T = Record<string, unknown>>(
    collectionName: string,
    options?: ListDocsOptions
  ): Promise<T[]> {
    const db = this.requireDb();
    const path = collectionName;
    try {
      const constraints: QueryConstraint[] = [];
      for (const f of options?.filters ?? []) {
        constraints.push(firestoreWhere(f.field, f.op, f.value));
      }
      constraints.push(firestoreLimit(options?.limitCount ?? 500));
      const q = query(collection(db, collectionName), ...constraints);
      const snap = await getDocs(q);
      const rows: T[] = [];
      snap.forEach((docSnap) => {
        const normalized = normalizeDocValues<T>(docSnap.data(), docSnap.id);
        if (normalized) rows.push(normalized);
      });
      return rows;
    } catch (error) {
      if (error instanceof OdysseyServiceError) throw error;
      handleFirestoreError(error, OperationType.LIST, path);
    }
  }

  async setDoc(
    collectionName: string,
    id: string,
    data: Record<string, unknown>
  ): Promise<void> {
    const db = this.requireDb();
    const path = `${collectionName}/${id}`;
    try {
      await setDoc(doc(db, collectionName, id), stripUndefined(data));
    } catch (error) {
      if (error instanceof OdysseyServiceError) throw error;
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  async updateDoc(
    collectionName: string,
    id: string,
    patch: Record<string, unknown>
  ): Promise<void> {
    const db = this.requireDb();
    const path = `${collectionName}/${id}`;
    try {
      await updateDoc(doc(db, collectionName, id), stripUndefined(patch));
    } catch (error) {
      if (error instanceof OdysseyServiceError) throw error;
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  async deleteDoc(collectionName: string, id: string): Promise<void> {
    const db = this.requireDb();
    const path = `${collectionName}/${id}`;
    try {
      await deleteDoc(doc(db, collectionName, id));
    } catch (error) {
      if (error instanceof OdysseyServiceError) throw error;
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  async runTransaction<T>(
    fn: (tx: OdysseyStoreTransaction) => Promise<T>
  ): Promise<T> {
    const db = this.requireDb();
    return firestoreRunTransaction(db, async (firestoreTx) => {
      const adapter: OdysseyStoreTransaction = {
        getDoc: async <D = Record<string, unknown>>(
          collectionName: string,
          id: string
        ): Promise<D | null> => {
          const path = `${collectionName}/${id}`;
          try {
            const snap = await firestoreTx.get(doc(db, collectionName, id));
            if (!snap.exists()) return null;
            return normalizeDocValues<D>(snap.data(), snap.id);
          } catch (error) {
            if (error instanceof OdysseyServiceError) throw error;
            handleFirestoreError(error, OperationType.GET, path);
          }
        },
        listDocs: async <D = Record<string, unknown>>(
          collectionName: string,
          options?: ListDocsOptions
        ): Promise<D[]> => {
          const constraints: QueryConstraint[] = [];
          for (const filter of options?.filters ?? []) {
            constraints.push(firestoreWhere(filter.field, filter.op, filter.value));
          }
          constraints.push(firestoreLimit(options?.limitCount ?? 500));
          const q = query(collection(db, collectionName), ...constraints);
          const path = collectionName;
          try {
            const snap = await firestoreTx.get(q);
            return snap.docs.map((item) => normalizeDocValues<D>(item.data(), item.id) as D);
          } catch (error) {
            if (error instanceof OdysseyServiceError) throw error;
            handleFirestoreError(error, OperationType.GET, path);
          }
        },
        setDoc: async (
          collectionName: string,
          id: string,
          data: Record<string, unknown>
        ): Promise<void> => {
          const path = `${collectionName}/${id}`;
          try {
            firestoreTx.set(doc(db, collectionName, id), stripUndefined(data));
          } catch (error) {
            if (error instanceof OdysseyServiceError) throw error;
            handleFirestoreError(error, OperationType.WRITE, path);
          }
        },
        updateDoc: async (
          collectionName: string,
          id: string,
          patch: Record<string, unknown>
        ): Promise<void> => {
          const path = `${collectionName}/${id}`;
          try {
            firestoreTx.update(
              doc(db, collectionName, id),
              stripUndefined(patch)
            );
          } catch (error) {
            if (error instanceof OdysseyServiceError) throw error;
            handleFirestoreError(error, OperationType.UPDATE, path);
          }
        },
        deleteDoc: async (
          collectionName: string,
          id: string
        ): Promise<void> => {
          const path = `${collectionName}/${id}`;
          try {
            firestoreTx.delete(doc(db, collectionName, id));
          } catch (error) {
            if (error instanceof OdysseyServiceError) throw error;
            handleFirestoreError(error, OperationType.DELETE, path);
          }
        },
      };
      return fn(adapter);
    });
  }

  async checkConnection(): Promise<{ ok: boolean; message: string }> {
    const res = await testConnection();
    if (res.offline) {
      return {
        ok: false,
        message:
          'O cliente Firestore está offline ou com configuração de projeto inválida.',
      };
    }
    if (res.ok) {
      return {
        ok: true,
        message: 'Conexão com Cloud Firestore e Firebase Auth confirmada.',
      };
    }
    return {
      ok: false,
      message: res.errorMessage || 'Falha ao verificar Cloud Firestore.',
    };
  }
}

const SERVER_TIMESTAMP_SENTINEL = { __serverTimestamp: true };
const DELETE_FIELD_SENTINEL = { __deleteField: true };

/**
 * Implementação em memória com semântica transacional estrita (leitura antes de escrita,
 * detecção de conflito otimista e rollback completo em caso de erro) para testes automatizados.
 */
export class InMemoryFirestoreStore implements OdysseyStore {
  public readonly kind = 'memory' as const;
  private collections = new Map<string, Map<string, Record<string, unknown>>>();
  private timestampFields = new Map<string, Set<string>>();
  private versions = new Map<string, number>();
  private authContext: OdysseyAuthContext | null = null;
  private txLock: Promise<void> = Promise.resolve();
  private fakeNowMs = Date.now();

  constructor(initialAuth?: OdysseyAuthContext | null) {
    this.authContext = initialAuth ?? null;
  }

  setAuthContext(ctx: OdysseyAuthContext | null): void {
    this.authContext = ctx;
  }

  async getAuthContext(): Promise<OdysseyAuthContext | null> {
    return this.authContext ? { ...this.authContext } : null;
  }

  serverTimestampValue(): unknown {
    return SERVER_TIMESTAMP_SENTINEL;
  }

  deleteFieldValue(): unknown {
    return DELETE_FIELD_SENTINEL;
  }

  nowIso(): string {
    this.fakeNowMs += 1;
    return new Date(this.fakeNowMs).toISOString();
  }

  private applyPatchOrData(
    base: Record<string, unknown> | null,
    incoming: Record<string, unknown>,
    nowStr: string,
    existingTsFields?: Set<string>
  ): { doc: Record<string, unknown>; tsFields: Set<string> } {
    const out: Record<string, unknown> = base ? structuredClone(base) : {};
    const tsFields = new Set<string>(existingTsFields ?? []);
    for (const [k, v] of Object.entries(incoming)) {
      if (v === undefined) continue;
      if (v === DELETE_FIELD_SENTINEL) {
        delete out[k];
        tsFields.delete(k);
      } else if (v === SERVER_TIMESTAMP_SENTINEL) {
        out[k] = nowStr;
        tsFields.add(k);
      } else {
        out[k] = structuredClone(v);
        tsFields.delete(k);
      }
    }
    return { doc: out, tsFields };
  }

  private getCol(name: string): Map<string, Record<string, unknown>> {
    let col = this.collections.get(name);
    if (!col) {
      col = new Map();
      this.collections.set(name, col);
    }
    return col;
  }

  private keyOf(collectionName: string, id: string): string {
    return `${collectionName}/${id}`;
  }

  private cloneWithTsMeta<T>(
    collectionName: string,
    id: string,
    docData: Record<string, unknown> | undefined
  ): T | null {
    if (!docData) return null;
    const cloned = structuredClone(docData);
    const tsSet = this.timestampFields.get(this.keyOf(collectionName, id));
    if (tsSet) {
      markTimestampFields(cloned, tsSet);
    }
    return cloned as T;
  }

  async getDoc<T = Record<string, unknown>>(
    collectionName: string,
    id: string
  ): Promise<T | null> {
    const docData = this.getCol(collectionName).get(id);
    return this.cloneWithTsMeta<T>(collectionName, id, docData);
  }

  async listDocs<T = Record<string, unknown>>(
    collectionName: string,
    options?: ListDocsOptions
  ): Promise<T[]> {
    const col = this.getCol(collectionName);
    const items: T[] = [];
    for (const [docId, value] of col.entries()) {
      let match = true;
      for (const f of options?.filters ?? []) {
        const fieldVal = value[f.field];
        if (f.op === '==') {
          if (fieldVal !== f.value) match = false;
        } else if (f.op === 'in') {
          if (!Array.isArray(f.value) || !f.value.includes(fieldVal)) {
            match = false;
          }
        } else if (f.op === 'array-contains') {
          if (!Array.isArray(fieldVal) || !fieldVal.includes(f.value)) {
            match = false;
          }
        }
        if (!match) break;
      }
      if (match) {
        const cloned = this.cloneWithTsMeta<T>(collectionName, docId, value);
        if (cloned) items.push(cloned);
      }
      if (items.length >= (options?.limitCount ?? 500)) {
        break;
      }
    }
    return items;
  }

  async setDoc(
    collectionName: string,
    id: string,
    data: Record<string, unknown>
  ): Promise<void> {
    const nowStr = this.nowIso();
    const { doc: resolved, tsFields } = this.applyPatchOrData(null, data, nowStr);
    this.getCol(collectionName).set(id, resolved);
    const k = this.keyOf(collectionName, id);
    this.timestampFields.set(k, tsFields);
    this.versions.set(k, (this.versions.get(k) ?? 0) + 1);
  }

  async updateDoc(
    collectionName: string,
    id: string,
    patch: Record<string, unknown>
  ): Promise<void> {
    const col = this.getCol(collectionName);
    const existing = col.get(id);
    if (!existing) {
      throw new OdysseyServiceError(
        'NAO_ENCONTRADO',
        `Documento ${collectionName}/${id} não encontrado para atualização.`
      );
    }
    const nowStr = this.nowIso();
    const k = this.keyOf(collectionName, id);
    const { doc: merged, tsFields } = this.applyPatchOrData(
      existing,
      patch,
      nowStr,
      this.timestampFields.get(k)
    );
    col.set(id, merged);
    this.timestampFields.set(k, tsFields);
    this.versions.set(k, (this.versions.get(k) ?? 0) + 1);
  }

  async deleteDoc(collectionName: string, id: string): Promise<void> {
    this.getCol(collectionName).delete(id);
    const k = this.keyOf(collectionName, id);
    this.timestampFields.delete(k);
    this.versions.set(k, (this.versions.get(k) ?? 0) + 1);
  }

  async runTransaction<T>(
    fn: (tx: OdysseyStoreTransaction) => Promise<T>
  ): Promise<T> {
    // Serializa transações e aplica buffering atômico com detecção de leitura após escrita
    let release!: () => void;
    const prevLock = this.txLock;
    this.txLock = new Promise<void>((res) => {
      release = res;
    });
    await prevLock;

    try {
      const stagedWrites: Array<
        | { type: 'set'; col: string; id: string; data: Record<string, unknown> }
        | { type: 'update'; col: string; id: string; patch: Record<string, unknown> }
        | { type: 'delete'; col: string; id: string }
      > = [];
      const readVersions = new Map<string, number>();
      let hasWritten = false;

      const tx: OdysseyStoreTransaction = {
        getDoc: async <D = Record<string, unknown>>(
          collectionName: string,
          id: string
        ): Promise<D | null> => {
          if (hasWritten) {
            throw new OdysseyServiceError(
              'TRANSACAO_INVALIDA',
              'Firestore exige que todas as leituras ocorram antes das escritas na transação.'
            );
          }
          const k = this.keyOf(collectionName, id);
          readVersions.set(k, this.versions.get(k) ?? 0);
          const d = this.getCol(collectionName).get(id);
          return this.cloneWithTsMeta<D>(collectionName, id, d);
        },
        listDocs: async <D = Record<string, unknown>>(
          collectionName: string,
          options?: ListDocsOptions
        ): Promise<D[]> => {
          if (hasWritten) {
            throw new OdysseyServiceError(
              'TRANSACAO_INVALIDA',
              'Firestore exige que todas as leituras ocorram antes das escritas na transação.'
            );
          }
          const col = this.getCol(collectionName);
          const items: D[] = [];
          for (const [docId, value] of col.entries()) {
            readVersions.set(this.keyOf(collectionName, docId), this.versions.get(this.keyOf(collectionName, docId)) ?? 0);
            let match = true;
            for (const filter of options?.filters ?? []) {
              const fieldValue = value[filter.field];
              if (filter.op === '==') match = fieldValue === filter.value;
              else if (filter.op === 'in') match = Array.isArray(filter.value) && filter.value.includes(fieldValue);
              else if (filter.op === 'array-contains') match = Array.isArray(fieldValue) && fieldValue.includes(filter.value);
              if (!match) break;
            }
            if (match) {
              const cloned = this.cloneWithTsMeta<D>(collectionName, docId, value);
              if (cloned) items.push(cloned);
            }
            if (items.length >= (options?.limitCount ?? 500)) break;
          }
          return items;
        },
        setDoc: async (
          collectionName: string,
          id: string,
          data: Record<string, unknown>
        ): Promise<void> => {
          hasWritten = true;
          stagedWrites.push({ type: 'set', col: collectionName, id, data });
        },
        updateDoc: async (
          collectionName: string,
          id: string,
          patch: Record<string, unknown>
        ): Promise<void> => {
          hasWritten = true;
          stagedWrites.push({
            type: 'update',
            col: collectionName,
            id,
            patch,
          });
        },
        deleteDoc: async (
          collectionName: string,
          id: string
        ): Promise<void> => {
          hasWritten = true;
          stagedWrites.push({ type: 'delete', col: collectionName, id });
        },
      };

      const result = await fn(tx);

      // Verifica conflitos de versão antes de efetivar o commit
      for (const [k, expectedVer] of readVersions.entries()) {
        if ((this.versions.get(k) ?? 0) !== expectedVer) {
          throw new OdysseyServiceError(
            'CONFLITO_CONCORRENCIA',
            'Conflito de concorrência detectado na transação.'
          );
        }
      }

      const nowStr = this.nowIso();
      for (const op of stagedWrites) {
        const k = this.keyOf(op.col, op.id);
        if (op.type === 'set') {
          const { doc: resolved, tsFields } = this.applyPatchOrData(
            null,
            op.data,
            nowStr
          );
          this.getCol(op.col).set(op.id, resolved);
          this.timestampFields.set(k, tsFields);
        } else if (op.type === 'update') {
          const existing = this.getCol(op.col).get(op.id);
          if (!existing) {
            throw new OdysseyServiceError(
              'NAO_ENCONTRADO',
              `Documento ${op.col}/${op.id} não encontrado na transação.`
            );
          }
          const { doc: merged, tsFields } = this.applyPatchOrData(
            existing,
            op.patch,
            nowStr,
            this.timestampFields.get(k)
          );
          this.getCol(op.col).set(op.id, merged);
          this.timestampFields.set(k, tsFields);
        } else if (op.type === 'delete') {
          this.getCol(op.col).delete(op.id);
          this.timestampFields.delete(k);
        }
        this.versions.set(k, (this.versions.get(k) ?? 0) + 1);
      }

      return result;
    } finally {
      release();
    }
  }

  async checkConnection(): Promise<{ ok: boolean; message: string }> {
    return {
      ok: true,
      message: 'Store em memória ativo para testes automatizados.',
    };
  }

  snapshotAll(): Record<string, Array<Record<string, unknown>>> {
    const out: Record<string, Array<Record<string, unknown>>> = {};
    for (const [colName, colMap] of this.collections.entries()) {
      out[colName] = Array.from(colMap.values()).map((d) => structuredClone(d));
    }
    return out;
  }
}

export function checkPermissionOnUser(
  user: AuthUsuario | null | undefined,
  _permission: PermissaoSistema
): boolean {
  // A existência de AuthUsuario representa um membro autenticado e ativo.
  // Todos os membros recebem o mesmo conjunto de permissões.
  return Boolean(user);
}
