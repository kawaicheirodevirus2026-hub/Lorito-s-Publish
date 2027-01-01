import { initializeApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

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
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Verifique a configuração do Firebase: cliente offline.');
    }
  }
}

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

function isInIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function isMobileBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
}

function isEmbeddedInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Instagram|FBAN|FBAV|WhatsApp|TikTok|BytedanceWebview|musical_ly|Line\/|wv\)/i.test(
    navigator.userAgent || ''
  );
}

export function getAuthErrorMessage(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const host = typeof window !== 'undefined' ? window.location.hostname : '';

  if (code === 'auth/unauthorized-domain') {
    return `Domínio não autorizado no Firebase (${host}). Adicione este domínio em Firebase Console > Authentication > Configurações > Domínios autorizados.`;
  }
  if (code === 'auth/popup-blocked') {
    return isEmbeddedInAppBrowser()
      ? 'Este navegador interno bloqueia o login Google. Toque nos três pontos e escolha "Abrir no Chrome" ou "Abrir no Safari".'
      : 'Pop-up bloqueado pelo navegador. Permita pop-ups para este site ou tente abrir no Chrome/Safari.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'A janela de login foi fechada antes de concluir. Tente novamente.';
  }
  if (code === 'auth/cancelled-popup-request') {
    return 'Outra janela de login já estava aberta. Tente novamente.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Sem conexão com o serviço de login. Verifique sua internet e tente novamente.';
  }
  if (
    code === 'auth/operation-not-supported-in-this-environment' ||
    code === 'auth/web-storage-unsupported'
  ) {
    return 'Este navegador não permite login Google aqui. Abra o site diretamente no Chrome ou Safari (fora do modo anônimo).';
  }
  if (isEmbeddedInAppBrowser()) {
    return 'O login Google pode ser bloqueado dentro de apps (WhatsApp/Instagram). Abra o site no Chrome ou Safari.';
  }
  return code
    ? `Não foi possível entrar com Google (${code}). Tente novamente ou abra no Chrome/Safari.`
    : 'Login cancelado ou bloqueado pelo navegador.';
}

export async function signInWithGoogle(): Promise<{ redirected: boolean }> {
  try {
    await signInWithPopup(auth, googleProvider);
    return { redirected: false };
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    // On real standalone mobile browsers (never inside the AI Studio preview iframe),
    // automatically fall back to redirect when popups are blocked.
    if (
      !isInIframe() &&
      (code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        (isMobileBrowser() && code === 'auth/cancelled-popup-request'))
    ) {
      await signInWithRedirect(auth, googleProvider);
      return { redirected: true };
    }
    throw err;
  }
}

export async function completeRedirectSignIn(): Promise<{
  signedIn: boolean;
  error?: unknown;
}> {
  if (isInIframe()) return { signedIn: false };
  try {
    const result = await getRedirectResult(auth);
    return { signedIn: Boolean(result?.user) };
  } catch (error) {
    return { signedIn: false, error };
  }
}

export async function signOutUser() {
  return firebaseSignOut(auth);
}

void testConnection();
