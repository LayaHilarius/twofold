// Trip vault: a private, encrypted space for two people. No accounts.
// From the vault name + passphrase the phone derives (PBKDF2, 600k rounds):
//   • a vault ID  (where the data lives; can't be guessed, reveals nothing)
//   • an AES-256 key (never leaves the phone; non-extractable)
// Every field value is encrypted separately, so two people can still edit
// different fields of the same item at the same time without overwriting.
import { toB64, fromB64, randomBytes } from '../js/crypto.js';

const te = new TextEncoder();
const td = new TextDecoder();
const APP_SALT = te.encode('twofold-trips-vault-v1');
export const ITER = 600000;
const PLAIN = new Set(['updatedAt']); // needed for change detection; everything else is encrypted

export function normName(name) { return String(name || '').trim().toLowerCase().replace(/\s+/g, ' '); }

export async function deriveVault(name, passphrase) {
  const material = te.encode(`${normName(name)}\u0000${String(passphrase).normalize('NFKC')}`);
  const base = await crypto.subtle.importKey('raw', material, 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: APP_SALT, iterations: ITER, hash: 'SHA-256' }, base, 256);
  const hk = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const idBits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: te.encode('vault-id') }, hk, 160);
  const id = [...new Uint8Array(idBits)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: te.encode('vault-key') },
    hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { id, key };
}

const isMap = (v) => v && typeof v === 'object' && !Array.isArray(v);

async function encVal(key, v) {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(JSON.stringify(v)));
  return `e1.${toB64(iv)}.${toB64(new Uint8Array(ct))}`;
}
async function decVal(key, s) {
  if (typeof s !== 'string' || !s.startsWith('e1.')) return s;
  const [, iv, ct] = s.split('.');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, key, fromB64(ct));
  return JSON.parse(td.decode(pt));
}

// Encrypt every value (maps are walked so nested fields still merge one by one)
export async function encFields(key, obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (PLAIN.has(k)) out[k] = v;
    else if (isMap(v)) out[k] = await encFields(key, v);
    else out[k] = await encVal(key, v);
  }
  return out;
}
export async function decFields(key, obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === 'id' || PLAIN.has(k)) out[k] = v;
    else if (isMap(v)) out[k] = await decFields(key, v);
    else out[k] = await decVal(key, v);
  }
  return out;
}

export async function encryptCheck(key) { return encVal(key, 'twofold-trips'); }
export async function verifyCheck(key, s) { try { return (await decVal(key, s)) === 'twofold-trips'; } catch { return false; } }

// ---- remember the vault on this phone (key stays non-extractable in IndexedDB) ----
function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('tt-vault', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('k');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
export async function rememberVault(v) {
  try {
    const d = await db();
    await new Promise((res, rej) => { const tx = d.transaction('k', 'readwrite'); tx.objectStore('k').put(v, 'current'); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    return true;
  } catch { return false; }
}
export async function loadVault() {
  try {
    const d = await db();
    return await new Promise((res) => { const q = d.transaction('k').objectStore('k').get('current'); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); });
  } catch { return null; }
}
export async function forgetVault() {
  try { const d = await db(); await new Promise((res) => { const tx = d.transaction('k', 'readwrite'); tx.objectStore('k').delete('current'); tx.oncomplete = res; tx.onerror = res; }); }
  catch { /* nothing stored */ }
}
