import { auth } from './firebase';

export interface FilesStorageStatus {
  cloudinaryConfigured: boolean;
  missingSecrets: string[];
}

export interface UploadDocumentResult {
  ok: boolean;
  secureUrl: string;
  publicId: string;
  resourceType: 'raw' | 'image' | 'video';
  bytes: number;
}

async function getIdTokenOrThrow(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Entre com sua conta Google para gerenciar arquivos.');
  }
  return user.getIdToken();
}

async function parseErrorJson(resp: Response, fallback: string): Promise<{ error: string; code?: string }> {
  try {
    const data = (await resp.json()) as { error?: string; code?: string };
    return { error: data.error || fallback, code: data.code };
  } catch {
    return { error: fallback };
  }
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Falha ao codificar o arquivo.'));
    reader.readAsDataURL(blob);
  });
}

export async function fetchFilesStorageStatus(): Promise<FilesStorageStatus> {
  const resp = await fetch('/api/files/status');
  if (!resp.ok) {
    return { cloudinaryConfigured: false, missingSecrets: [] };
  }
  return (await resp.json()) as FilesStorageStatus;
}

export async function uploadBookFileToCloudinary(payload: {
  bookId: string;
  bookOwnerId: string;
  docId: string;
  fileName: string;
  mimeType: string;
  kind: 'importado' | 'pdf_gerado' | 'cover';
  blob: Blob;
}): Promise<{ uploaded: UploadDocumentResult | null; unconfigured: boolean }> {
  const status = await fetchFilesStorageStatus().catch(() => ({
    cloudinaryConfigured: false,
    missingSecrets: [],
  }));
  if (!status.cloudinaryConfigured) {
    return { uploaded: null, unconfigured: true };
  }

  // Respect 12 MB backend cap
  if (payload.blob.size > 12 * 1024 * 1024) {
    throw new Error('Arquivo excede o limite de 12 MB para armazenamento no Cloudinary.');
  }

  const token = await getIdTokenOrThrow();
  const contentBase64 = await blobToBase64(payload.blob);
  const resp = await fetch('/api/files/upload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      bookId: payload.bookId,
      bookOwnerId: payload.bookOwnerId,
      docId: payload.docId,
      fileName: payload.fileName,
      mimeType: payload.mimeType,
      kind: payload.kind,
      contentBase64,
    }),
  });
  if (resp.status === 503) {
    const err = await parseErrorJson(resp, 'Cloudinary não configurado.');
    if (err.code === 'MISSING_CONFIG') {
      return { uploaded: null, unconfigured: true };
    }
    throw new Error(err.error);
  }
  if (!resp.ok) {
    const err = await parseErrorJson(resp, 'Erro ao enviar arquivo para o Cloudinary.');
    throw new Error(err.error);
  }
  return { uploaded: (await resp.json()) as UploadDocumentResult, unconfigured: false };
}

export async function deleteBookFileFromCloudinary(payload: {
  publicId: string;
  resourceType: 'raw' | 'image' | 'video';
  bookOwnerId: string;
}): Promise<{ deleted: boolean; unconfigured: boolean; result?: string }> {
  const token = await getIdTokenOrThrow();
  const resp = await fetch('/api/files/delete', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (resp.status === 503) {
    const err = await parseErrorJson(resp, 'Cloudinary não configurado.');
    if (err.code === 'MISSING_CONFIG') {
      return { deleted: false, unconfigured: true };
    }
    throw new Error(err.error);
  }
  if (!resp.ok) {
    const err = await parseErrorJson(resp, 'Falha ao excluir arquivo no Cloudinary.');
    throw new Error(err.error);
  }
  const data = (await resp.json()) as { ok?: boolean; deleted?: boolean; result?: string };
  return {
    deleted: Boolean(data.ok || data.deleted),
    unconfigured: false,
    result: data.result,
  };
}
