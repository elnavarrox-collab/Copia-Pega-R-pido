import {SavedFileMeta} from '../types';

const DB_NAME = 'clipnota_files_db';
const DB_VERSION = 1;
const META_STORE = 'file_meta';
const BLOB_STORE = 'file_blobs';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, {keyPath: 'id'});
      }
      if (!db.objectStoreNames.contains(BLOB_STORE)) {
        db.createObjectStore(BLOB_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('No se pudo abrir IndexedDB'));
  });
}

export async function listSavedFiles(): Promise<SavedFileMeta[]> {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(META_STORE, 'readonly');
      const store = tx.objectStore(META_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as SavedFileMeta[]) ?? [];
        items.sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return b.createdAt - a.createdAt;
        });
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveFileRecord(meta: SavedFileMeta, blob: Blob): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([META_STORE, BLOB_STORE], 'readwrite');
    tx.objectStore(META_STORE).put(meta);
    tx.objectStore(BLOB_STORE).put(blob, meta.id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('No se pudo guardar el archivo'));
  });
}

export async function updateFileMeta(meta: SavedFileMeta): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(META_STORE, 'readwrite');
    tx.objectStore(META_STORE).put(meta);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('No se pudo actualizar el archivo'));
  });
}

export async function getFileBlob(id: string): Promise<Blob | null> {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(BLOB_STORE, 'readonly');
      const req = tx.objectStore(BLOB_STORE).get(id);
      req.onsuccess = () => resolve((req.result as Blob) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteFileRecord(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([META_STORE, BLOB_STORE], 'readwrite');
    tx.objectStore(META_STORE).delete(id);
    tx.objectStore(BLOB_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('No se pudo eliminar el archivo'));
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}


export interface BackupFileRecord {
  meta: SavedFileMeta;
  dataUrl: string;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('No se pudo leer un archivo del respaldo'));
    reader.readAsDataURL(blob);
  });
}

export async function exportSavedFilesBundle(): Promise<BackupFileRecord[]> {
  const db = await openDB();
  const metas = await new Promise<SavedFileMeta[]>((resolve, reject) => {
    const tx = db.transaction(META_STORE, 'readonly');
    const request = tx.objectStore(META_STORE).getAll();
    request.onsuccess = () => resolve((request.result as SavedFileMeta[]) ?? []);
    request.onerror = () => reject(request.error ?? new Error('No se pudieron leer los archivos guardados.'));
  });
  metas.sort((a, b) => a.createdAt - b.createdAt);
  const records: BackupFileRecord[] = [];
  for (const meta of metas) {
    const blob = await getFileBlob(meta.id);
    if (!blob) throw new Error(`No se pudo recuperar el archivo "${meta.fileName}" para el respaldo.`);
    records.push({meta, dataUrl: await blobToDataUrl(blob)});
  }
  return records;
}

export async function replaceSavedFilesBundle(input: unknown): Promise<SavedFileMeta[]> {
  if (!Array.isArray(input)) throw new Error('La lista de archivos del respaldo no es válida.');
  const prepared: Array<{meta: SavedFileMeta; blob: Blob}> = [];
  for (const entry of input) {
    if (!entry || typeof entry !== 'object') throw new Error('Un registro de archivo está dañado.');
    const record = entry as {meta?: SavedFileMeta; dataUrl?: string};
    const meta = record.meta;
    if (!meta || typeof meta.id !== 'string' || typeof meta.fileName !== 'string' ||
        typeof meta.title !== 'string' || !['pdf', 'image', 'audio'].includes(meta.kind) ||
        typeof record.dataUrl !== 'string') {
      throw new Error('El respaldo contiene metadatos de archivo no válidos.');
    }
    const match = /^data:([^;,]+)?;base64,([A-Za-z0-9+/=]*)$/.exec(record.dataUrl);
    if (!match) throw new Error(`El contenido de "${meta.fileName}" no tiene un formato válido.`);
    const binary = atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    const blob = new Blob([bytes], {type: match[1] || meta.mimeType || 'application/octet-stream'});
    if (meta.sizeBytes > 0 && blob.size !== meta.sizeBytes) {
      throw new Error(`El tamaño de "${meta.fileName}" no coincide con el respaldo.`);
    }
    prepared.push({meta, blob});
  }

  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([META_STORE, BLOB_STORE], 'readwrite');
    tx.objectStore(META_STORE).clear();
    tx.objectStore(BLOB_STORE).clear();
    for (const item of prepared) {
      tx.objectStore(META_STORE).put(item.meta);
      tx.objectStore(BLOB_STORE).put(item.blob, item.meta.id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('No se pudieron restaurar los archivos del respaldo.'));
    tx.onabort = () => reject(tx.error ?? new Error('Se canceló la restauración de archivos.'));
  });
  return prepared.map((item) => item.meta);
}
