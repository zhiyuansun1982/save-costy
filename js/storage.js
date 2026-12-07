const DB_NAME = "local-wechat-ledger";
const DB_VERSION = 1;
const STORE_NAME = "app-state";
const STATE_KEY = "primary";
const FALLBACK_KEY = "local-wechat-ledger-state-v1";

let databasePromise;
let storageMode = "indexeddb";

function openDatabase() {
  if (databasePromise) {
    return databasePromise;
  }

  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  return databasePromise;
}

async function readFromIndexedDb() {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).get(STATE_KEY);
    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => reject(request.error);
  });
}

async function writeToIndexedDb(state) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(state, STATE_KEY);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

export async function loadState() {
  try {
    const state = await readFromIndexedDb();
    storageMode = "indexeddb";
    return state;
  } catch (error) {
    console.warn("IndexedDB unavailable, using localStorage.", error);
    storageMode = "localstorage";
    const raw = localStorage.getItem(FALLBACK_KEY);
    return raw ? JSON.parse(raw) : null;
  }
}

export async function saveState(state) {
  try {
    await writeToIndexedDb(state);
    storageMode = "indexeddb";
  } catch (error) {
    console.warn("IndexedDB write failed, using localStorage.", error);
    storageMode = "localstorage";
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(state));
  }
}

export async function clearState() {
  try {
    const database = await openDatabase();
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).delete(STATE_KEY);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  } catch (error) {
    console.warn("IndexedDB clear failed.", error);
  }

  localStorage.removeItem(FALLBACK_KEY);
}

export function getStorageMode() {
  return storageMode;
}

export async function requestPersistentStorage() {
  if (!navigator.storage?.persist) {
    return false;
  }

  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
