const DB_NAME = 'folio_direto_audio_db';
const DB_VERSION = 1;
const STORE_NAME = 'chapter_audios';

export interface LocalAudioRecord {
  key: string; // `${bookId}__${chapterId}`
  blob: Blob;
  fileName: string;
  mimeType: string;
  durationSec: number;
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

function audioKey(bookId: string, chapterId: string): string {
  return `${bookId}__${chapterId}`;
}

export async function saveLocalChapterAudio(
  bookId: string,
  chapterId: string,
  blob: Blob,
  fileName: string,
  durationSec: number
): Promise<void> {
  const db = await openDb();
  const record: LocalAudioRecord = {
    key: audioKey(bookId, chapterId),
    blob,
    fileName,
    mimeType: blob.type || 'audio/webm',
    durationSec: Math.round(durationSec || 0),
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

export async function getLocalChapterAudio(
  bookId: string,
  chapterId: string
): Promise<LocalAudioRecord | null> {
  const db = await openDb();
  const result = await new Promise<LocalAudioRecord | null>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(audioKey(bookId, chapterId));
    req.onsuccess = () => resolve((req.result as LocalAudioRecord) || null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return result;
}

export async function deleteLocalChapterAudio(bookId: string, chapterId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(audioKey(bookId, chapterId));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
