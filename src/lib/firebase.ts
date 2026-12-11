import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  type Auth,
  type Unsubscribe,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export { firebaseConfig };

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;
let startupConnectionChecked = false;

function isBrowserEnvironment(): boolean {
  return typeof window !== 'undefined' && typeof document !== 'undefined';
}

export function getFirebaseProjectId(): string {
  return String(firebaseConfig.projectId || '').trim();
}

export function getFirebaseDatabaseId(): string {
  return String(firebaseConfig.firestoreDatabaseId || '(default)').trim();
}

export function hasValidFirebaseConfig(): boolean {
  return Boolean(
    firebaseConfig &&
      typeof firebaseConfig.apiKey === 'string' &&
      firebaseConfig.apiKey.trim().length > 0 &&
      typeof firebaseConfig.projectId === 'string' &&
      firebaseConfig.projectId.trim().length > 0 &&
      firebaseConfig.projectId !== 'remixed-project-id' &&
      typeof firebaseConfig.firestoreDatabaseId === 'string' &&
      firebaseConfig.firestoreDatabaseId.trim().length > 0
  );
}

export function getFirebaseApp(): FirebaseApp | null {
  if (!isBrowserEnvironment()) {
    return null;
  }
  if (cachedApp) {
    return cachedApp;
  }
  cachedApp =
    getApps().length > 0
      ? getApp()
      : initializeApp({
          apiKey: firebaseConfig.apiKey,
          authDomain: firebaseConfig.authDomain,
          projectId: firebaseConfig.projectId,
          storageBucket: firebaseConfig.storageBucket,
          messagingSenderId: firebaseConfig.messagingSenderId,
          appId: firebaseConfig.appId,
        });
  return cachedApp;
}

export function getFirebaseAuth(): Auth | null {
  if (!isBrowserEnvironment()) {
    return null;
  }
  if (cachedAuth) {
    return cachedAuth;
  }
  const app = getFirebaseApp();
  if (!app) {
    return null;
  }
  cachedAuth = getAuth(app);
  return cachedAuth;
}

export function getFirebaseDb(): Firestore | null {
  if (!isBrowserEnvironment()) {
    return null;
  }
  if (cachedDb) {
    return cachedDb;
  }
  const app = getFirebaseApp();
  if (!app) {
    return null;
  }
  /* CRITICAL: Passa firestoreDatabaseId explicitamente para usar o banco provisionado */
  cachedDb = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  return cachedDb;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const auth = getFirebaseAuth();
  const currentUser = auth?.currentUser ?? null;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: currentUser?.uid ?? null,
      email: currentUser?.email ?? null,
      emailVerified: currentUser?.emailVerified ?? null,
      isAnonymous: currentUser?.isAnonymous ?? null,
      tenantId: currentUser?.tenantId ?? null,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<{
  ok: boolean;
  offline: boolean;
  permissionDenied: boolean;
  errorMessage?: string;
}> {
  const db = getFirebaseDb();
  if (!db) {
    return {
      ok: false,
      offline: false,
      permissionDenied: false,
      errorMessage: 'Firestore Web SDK disponível apenas no navegador.',
    };
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true, offline: false, permissionDenied: false };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const offline = message.includes('the client is offline');
    const permissionDenied =
      message.includes('Missing or insufficient permissions') ||
      message.includes('permission-denied');
    if (offline) {
      console.error(
        'Please check your Firebase configuration (the client is offline).'
      );
    }
    return {
      ok: permissionDenied && !offline,
      offline,
      permissionDenied,
      errorMessage: message,
    };
  }
}

export function runStartupFirestoreConnectionCheck(): void {
  if (!isBrowserEnvironment() || startupConnectionChecked) {
    return;
  }
  startupConnectionChecked = true;
  void testConnection();
}

if (isBrowserEnvironment()) {
  runStartupFirestoreConnectionCheck();
}

export async function signInWithEmailPassword(
  email: string,
  password: string
): Promise<User> {
  const auth = getFirebaseAuth();
  if (!auth) {
    throw new Error(
      'Firebase Authentication está disponível apenas no navegador.'
    );
  }
  const cleanEmail = email.trim().toLowerCase();
  const credential = await signInWithEmailAndPassword(
    auth,
    cleanEmail,
    password
  );
  return credential.user;
}

export async function sendPasswordResetFirebaseEmail(
  email: string
): Promise<void> {
  const auth = getFirebaseAuth();
  if (!auth) {
    throw new Error(
      'Firebase Authentication está disponível apenas no navegador.'
    );
  }
  const cleanEmail = email.trim().toLowerCase();
  await sendPasswordResetEmail(auth, cleanEmail);
}

export async function sendVerificationEmailToUser(user: User): Promise<void> {
  await sendEmailVerification(user);
}

export async function reloadCurrentFirebaseUser(): Promise<User | null> {
  const auth = getFirebaseAuth();
  if (!auth?.currentUser) return null;
  await auth.currentUser.reload();
  return auth.currentUser;
}

export async function signOutFirebase(): Promise<void> {
  const auth = getFirebaseAuth();
  if (!auth) return;
  await signOut(auth);
}

export async function getCurrentFirebaseIdToken(
  forceRefresh = false
): Promise<string | null> {
  const auth = getFirebaseAuth();
  if (!auth || !auth.currentUser) {
    return null;
  }
  return auth.currentUser.getIdToken(forceRefresh);
}

export function subscribeFirebaseAuthState(
  callback: (user: User | null) => void
): Unsubscribe {
  const auth = getFirebaseAuth();
  if (!auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}

export function isFirebaseAuthError(
  error: unknown
): error is { code: string; message?: string } {
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { code?: unknown }).code === 'string' &&
    (error as { code: string }).code.startsWith('auth/')
  );
}

export function formatFirebaseAuthError(error: unknown): string {
  if (!isFirebaseAuthError(error)) {
    return error instanceof Error
      ? error.message
      : 'Não foi possível autenticar com seu e-mail e senha.';
  }

  switch (error.code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'E-mail ou senha inválidos. Verifique suas credenciais e tente novamente.';
    case 'auth/invalid-email':
      return 'Informe um endereço de e-mail válido.';
    case 'auth/missing-password':
      return 'Informe sua senha para acessar o sistema.';
    case 'auth/too-many-requests':
      return 'Muitas tentativas em sequência. Aguarde alguns minutos e tente novamente.';
    case 'auth/user-disabled':
      return 'Esta conta foi desativada no Firebase Authentication.';
    case 'auth/operation-not-allowed':
      return 'O provedor de login por E-mail e Senha não está ativado no projeto Firebase. Ative em Authentication → Sign-in method.';
    case 'auth/unauthorized-domain':
      return 'Este domínio ainda não está autorizado no Firebase Authentication. Solicite ao administrador a liberação do domínio no Console do Firebase.';
    case 'auth/network-request-failed':
      return 'Falha de rede ao conectar com o Firebase Authentication. Verifique sua conexão e tente novamente.';
    default:
      return error.message
        ? `Erro na autenticação Firebase (${error.code}): ${error.message}`
        : `Erro na autenticação Firebase (${error.code}).`;
  }
}
