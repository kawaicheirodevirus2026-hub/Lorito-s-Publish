const DB_NAME = 'loritos_cover_assets_db';
const DB_VERSION = 1;
const STORE_NAME = 'cover_images';

export type CoverSlot = 'front' | 'back' | 'digital' | 'platform_pix_qr';

export interface LocalImageRecord {
  key: string;
  blob: Blob;
  fileName: string;
  mimeType: string;
  updatedAt: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function coverAssetKey(bookId: string, slot: CoverSlot): string {
  return slot === 'platform_pix_qr' ? 'platform_pix_qr' : `${bookId}__${slot}`;
}

export async function saveLocalCoverImage(
  bookId: string,
  slot: CoverSlot,
  blob: Blob,
  fileName: string
): Promise<void> {
  const db = await openDb();
  const record: LocalImageRecord = {
    key: coverAssetKey(bookId, slot),
    blob,
    fileName,
    mimeType: blob.type || 'image/png',
    updatedAt: Date.now(),
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function getLocalCoverImage(
  bookId: string,
  slot: CoverSlot
): Promise<LocalImageRecord | null> {
  const db = await openDb();
  const result = await new Promise<LocalImageRecord | null>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(coverAssetKey(bookId, slot));
    req.onsuccess = () => resolve((req.result as LocalImageRecord) || null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return result;
}

export async function deleteLocalCoverImage(
  bookId: string,
  slot: CoverSlot
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(coverAssetKey(bookId, slot));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
