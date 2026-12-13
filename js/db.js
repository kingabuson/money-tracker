// Tiny IndexedDB wrapper. Everything stays on this device.
const DB_NAME = 'money-tracker';
const VERSION = 1;
let dbp;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('txns')) db.createObjectStore('txns', { keyPath: 'id' }).createIndex('date', 'date');
      if (!db.objectStoreNames.contains('banklines')) db.createObjectStore('banklines', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

function reqP(req) {
  return new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
}

export async function all(store) {
  const db = await open();
  return reqP(db.transaction(store).objectStore(store).getAll());
}

export async function put(store, ...items) {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  for (const it of items) os.put(it);
  return done(tx);
}

export async function del(store, ...ids) {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  for (const id of ids) tx.objectStore(store).delete(id);
  return done(tx);
}

export async function getMeta(key, fallback) {
  const db = await open();
  const v = await reqP(db.transaction('meta').objectStore('meta').get(key));
  return v === undefined ? fallback : v;
}

export async function setMeta(key, value) {
  const db = await open();
  const tx = db.transaction('meta', 'readwrite');
  tx.objectStore('meta').put(value, key);
  return done(tx);
}

export async function exportAll() {
  const db = await open();
  const meta = {};
  const tx = db.transaction('meta');
  const os = tx.objectStore('meta');
  const keys = await reqP(os.getAllKeys());
  for (const k of keys) meta[k] = await reqP(os.get(k));
  return { app: 'money-tracker', version: 1, exportedAt: new Date().toISOString(), txns: await all('txns'), banklines: await all('banklines'), meta };
}

export async function importAll(data) {
  if (!data || data.app !== 'money-tracker') throw new Error('This file is not a Money backup.');
  const db = await open();
  const tx = db.transaction(['txns', 'banklines', 'meta'], 'readwrite');
  for (const s of ['txns', 'banklines', 'meta']) tx.objectStore(s).clear();
  for (const t of data.txns || []) tx.objectStore('txns').put(t);
  for (const l of data.banklines || []) tx.objectStore('banklines').put(l);
  for (const [k, v] of Object.entries(data.meta || {})) tx.objectStore('meta').put(v, k);
  return done(tx);
}

export async function wipe() {
  const db = await open();
  const tx = db.transaction(['txns', 'banklines', 'meta'], 'readwrite');
  for (const s of ['txns', 'banklines', 'meta']) tx.objectStore(s).clear();
  return done(tx);
}
