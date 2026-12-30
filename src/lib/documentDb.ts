const DB_NAME = 'loritos_documents_db';
const DB_VERSION = 1;
const STORE_NAME = 'book_documents';

export interface StoredDocumentEntry {
  key: string;
  bookId: string;
  docId: string;
  fileName: string;
  mimeType: string;
  blob: Blob;
  savedAt: string;
}

function makeKey(bookId: string, docId: string): string {
  return `${bookId}::${docId}`;
}

function openDocumentDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        store.createIndex('bookId', 'bookId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Erro ao abrir armazenamento local de documentos.'));
  });
}

export async function saveLocalDocumentBlob(
  bookId: string,
  docId: string,
  fileName: string,
  mimeType: string,
  blob: Blob
): Promise<void> {
  const db = await openDocumentDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const entry: StoredDocumentEntry = {
      key: makeKey(bookId, docId),
      bookId,
      docId,
      fileName,
      mimeType,
      blob,
      savedAt: new Date().toISOString(),
    };
    store.put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Erro ao salvar documento localmente.'));
  });
}

export async function getLocalDocumentBlob(
  bookId: string,
  docId: string
): Promise<StoredDocumentEntry | null> {
  const db = await openDocumentDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(makeKey(bookId, docId));
    req.onsuccess = () => resolve((req.result as StoredDocumentEntry | undefined) || null);
    req.onerror = () => reject(req.error || new Error('Erro ao ler documento local.'));
  });
}

export async function deleteLocalDocumentBlob(bookId: string, docId: string): Promise<void> {
  const db = await openDocumentDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.delete(makeKey(bookId, docId));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Erro ao remover documento local.'));
  });
}

export async function clearLocalDocumentBlobsForBook(bookId: string): Promise<void> {
  const db = await openDocumentDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const idx = store.index('bookId');
    const req = idx.getAllKeys(IDBKeyRange.only(bookId));
    req.onsuccess = () => {
      const keys = req.result || [];
      for (const k of keys) {
        store.delete(k);
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Erro ao limpar documentos locais do livro.'));
  });
}
