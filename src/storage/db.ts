import type { ProjectData } from '../model/types';
import { validateProject } from '../model/importExport';

const DB_NAME = 'silicon-studio';
const DB_VERSION = 1;
const STORE_NAME = 'projects';
const RECORD_KEY = 'current';
const LOCAL_FALLBACK_KEY = 'silicon-studio-current-project';

let dbPromise: Promise<IDBDatabase> | null = null;

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  if (!hasIndexedDb()) return Promise.reject(new Error('IndexedDB is unavailable'));
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open IndexedDB'));
    request.onblocked = () => reject(new Error('IndexedDB open request was blocked'));
  });
  return dbPromise;
}

export interface LoadResult {
  project?: ProjectData;
  error?: string;
  recovered?: 'indexeddb' | 'localstorage';
}

export async function loadStoredProject(): Promise<LoadResult> {
  let error: string | undefined;
  if (hasIndexedDb()) {
    try {
      const db = await openDb();
      const raw = await new Promise<unknown>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const request = tx.objectStore(STORE_NAME).get(RECORD_KEY);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('IndexedDB read failed'));
      });
      if (raw !== undefined) {
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        const result = validateProject(parsed);
        if (result.ok && result.project) return { project: result.project, recovered: 'indexeddb' };
        error = `Stored project failed validation: ${result.errors.slice(0, 2).join(' ')}`;
      }
    } catch (err) {
      error = err instanceof Error ? err.message : 'IndexedDB read failed';
    }
  }
  try {
    const raw = localStorage.getItem(LOCAL_FALLBACK_KEY);
    if (raw) {
      const result = validateProject(JSON.parse(raw));
      if (result.ok && result.project) return { project: result.project, recovered: 'localstorage' };
    }
  } catch {
    // A storage fallback failure is reported through the returned error below.
  }
  if (error) return { error };
  return {};
}

export async function saveStoredProject(project: ProjectData): Promise<void> {
  if (hasIndexedDb()) {
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(project, RECORD_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
      });
      return;
    } catch (err) {
      // Fall through to localStorage so the user's edits are not lost if IDB is blocked.
      if (err instanceof Error && err.message.includes('blocked')) {
        // no-op, fallback below
      }
    }
  }
  try {
    localStorage.setItem(LOCAL_FALLBACK_KEY, JSON.stringify(project));
  } catch {
    throw new Error('Could not persist the project in IndexedDB or localStorage.');
  }
}

export async function clearStoredProject(): Promise<void> {
  if (hasIndexedDb()) {
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(RECORD_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB delete failed'));
      });
    } catch {
      // Continue with the localStorage fallback.
    }
  }
  try {
    localStorage.removeItem(LOCAL_FALLBACK_KEY);
  } catch {
    // Nothing else to clear.
  }
}

export function storageEngineLabel(): string {
  return hasIndexedDb() ? 'IndexedDB' : 'localStorage fallback';
}
