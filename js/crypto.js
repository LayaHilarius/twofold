// End-to-end encryption for Twofold.
// Every record is encrypted on the phone with AES-256-GCM before it leaves the device.
// The key is derived from your shared vault passphrase (PBKDF2-SHA256, 600k rounds),
// so Firebase/Google only ever stores unreadable ciphertext.

const enc = new TextEncoder();
const dec = new TextDecoder();

export const ITERATIONS = 600000;

export function toB64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s);
}

export function fromB64(str) {
  const bin = atob(str);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

export const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));

export function newSalt() {
  return toB64(randomBytes(16));
}

export async function deriveKey(passphrase, saltB64, iterations = ITERATIONS) {
  const base = await crypto.subtle.importKey(
    'raw', enc.encode(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']
  );
  // extractable = false: the raw key can never be read back out, even by this app.
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: fromB64(saltB64), iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

// Same key as deriveKey, but as raw bytes — used only once, to wrap it for Face ID.
export async function deriveRaw(passphrase, saltB64, iterations = ITERATIONS) {
  const base = await crypto.subtle.importKey(
    'raw', enc.encode(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: fromB64(saltB64), iterations, hash: 'SHA-256' }, base, 256
  );
  return new Uint8Array(bits);
}

export function importRaw(raw) {
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

// `bindTo` is authenticated (not secret) data, e.g. the record id,
// so a ciphertext can't be copied onto a different record.
export async function encryptJSON(key, obj, bindTo) {
  const iv = randomBytes(12);
  const params = { name: 'AES-GCM', iv };
  if (bindTo) params.additionalData = enc.encode(bindTo);
  const ct = await crypto.subtle.encrypt(params, key, enc.encode(JSON.stringify(obj)));
  return { iv: toB64(iv), ct: toB64(new Uint8Array(ct)) };
}

export async function decryptJSON(key, { iv, ct }, bindTo) {
  const params = { name: 'AES-GCM', iv: fromB64(iv) };
  if (bindTo) params.additionalData = enc.encode(bindTo);
  const pt = await crypto.subtle.decrypt(params, key, fromB64(ct));
  return JSON.parse(dec.decode(pt));
}

// Binary data (photos): encrypt the bytes directly.
export async function encryptBytes(key, bytes, bindTo) {
  const iv = randomBytes(12);
  const params = { name: 'AES-GCM', iv };
  if (bindTo) params.additionalData = enc.encode(bindTo);
  const ct = await crypto.subtle.encrypt(params, key, bytes);
  return { iv: toB64(iv), ct: toB64(new Uint8Array(ct)) };
}

export async function decryptBytes(key, { iv, ct }, bindTo) {
  const params = { name: 'AES-GCM', iv: fromB64(iv) };
  if (bindTo) params.additionalData = enc.encode(bindTo);
  return new Uint8Array(await crypto.subtle.decrypt(params, key, fromB64(ct)));
}

const VERIFY = { check: 'twofold-vault-v1' };

export async function makeVerifier(key) {
  return encryptJSON(key, VERIFY, 'verifier');
}

export async function checkVerifier(key, verifier) {
  try {
    const v = await decryptJSON(key, verifier, 'verifier');
    return v && v.check === VERIFY.check;
  } catch {
    return false;
  }
}

// ---- "Remember on this device": keep the non-extractable key in IndexedDB ----
const DB = 'twofold-keys';
function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('k');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function rememberKey(key) {
  try {
    const db = await idb();
    await new Promise((res, rej) => {
      const tx = db.transaction('k', 'readwrite');
      tx.objectStore('k').put(key, 'vault');
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
    return true;
  } catch { return false; }
}

export async function loadRememberedKey() {
  try {
    const db = await idb();
    return await new Promise((res) => {
      const r = db.transaction('k').objectStore('k').get('vault');
      r.onsuccess = () => res(r.result || null);
      r.onerror = () => res(null);
    });
  } catch { return null; }
}

export async function forgetKey() {
  try {
    const db = await idb();
    await new Promise((res) => {
      const tx = db.transaction('k', 'readwrite');
      tx.objectStore('k').delete('vault');
      tx.oncomplete = res; tx.onerror = res;
    });
  } catch { /* nothing stored */ }
}
