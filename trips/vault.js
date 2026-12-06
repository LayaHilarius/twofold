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

// Slow step (PBKDF2): name + passphrase -> 32 secret bytes
export async function stretch(name, passphrase) {
  const material = te.encode(`${normName(name)}\u0000${String(passphrase).normalize('NFKC')}`);
  const base = await crypto.subtle.importKey('raw', material, 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: APP_SALT, iterations: ITER, hash: 'SHA-256' }, base, 256));
}
// Fast step: secret bytes -> vault ID + encryption key
export async function fromSecret(bits) {
  const hk = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const idBits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: te.encode('vault-id') }, hk, 160);
  const id = [...new Uint8Array(idBits)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: te.encode('vault-key') },
    hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { id, key };
}
export async function deriveVault(name, passphrase) {
  const secret = await stretch(name, passphrase);
  return { ...(await fromSecret(secret)), secret };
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

// ---------------------------------------------------------------------------
// Face ID (passkey). Strong mode (iOS 18+): the passkey's PRF secret encrypts the
// vault secret, so it can only be opened after Face ID. Basic mode (older iOS):
// the key stays saved on the phone and Face ID is required before it's used.
// ---------------------------------------------------------------------------
const FACE = 'tt_face';
export function faceInfo() { try { return JSON.parse(localStorage.getItem(FACE) || 'null'); } catch { return null; } }
export function faceSupported() { return !!(window.PublicKeyCredential && navigator.credentials && navigator.credentials.create); }
function prfOut(cred) {
  const ext = cred && cred.getClientExtensionResults ? cred.getClientExtensionResults() : {};
  const f = ext && ext.prf && ext.prf.results && ext.prf.results.first;
  return f ? new Uint8Array(f) : null;
}
async function wrapKey(out) {
  const base = await crypto.subtle.importKey('raw', out, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: te.encode('tt-face-v1') },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function faceCreate(label) {
  const prfSalt = toB64(randomBytes(32));
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: randomBytes(32),
      rp: { name: 'Twofold Trips', id: location.hostname },
      user: { id: randomBytes(16), name: label, displayName: label },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
      attestation: 'none', timeout: 60000,
      extensions: { prf: { eval: { first: fromB64(prfSalt) } } },
    },
  });
  return { credId: toB64(new Uint8Array(cred.rawId)), prfSalt, out: prfOut(cred) };
}
// Only one Face ID request can be pending; a stuck one is cancelled before the next
let pending = null;
export function cancelFace() { if (pending) { try { pending.abort(); } catch { /* ignore */ } pending = null; } }
export async function faceAssert(credId, prfSalt, timeoutMs = 30000) {
  cancelFace();
  const ctrl = new AbortController();
  pending = ctrl;
  const publicKey = { challenge: randomBytes(32), rpId: location.hostname, allowCredentials: [{ type: 'public-key', id: fromB64(credId) }], userVerification: 'required', timeout: timeoutMs };
  if (prfSalt) publicKey.extensions = { prf: { eval: { first: fromB64(prfSalt) } } };
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return prfOut(await navigator.credentials.get({ publicKey, signal: ctrl.signal }));
  } catch (e) {
    if (ctrl.signal.aborted) { const err = new Error('Face ID didn’t respond'); err.name = 'TimeoutError'; throw err; }
    throw e;
  } finally { clearTimeout(timer); if (pending === ctrl) pending = null; }
}
export async function faceFinish({ vault, credId, prfSalt, out }) {
  const base = { v: 1, credId, id: vault.id, name: vault.name };
  if (out && vault.secret) {
    const wk = await wrapKey(out);
    const iv = randomBytes(12);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wk, vault.secret);
    localStorage.setItem(FACE, JSON.stringify({ ...base, mode: 'strong', prfSalt, iv: toB64(iv), ct: toB64(new Uint8Array(ct)) }));
    await forgetVault();
    return 'strong';
  }
  await rememberVault({ id: vault.id, key: vault.key, name: vault.name });
  localStorage.setItem(FACE, JSON.stringify({ ...base, mode: 'basic' }));
  return 'basic';
}
export async function faceUnlock(timeoutMs) {
  const fi = faceInfo();
  if (!fi) throw new Error('Face ID isn’t set up');
  if (fi.mode === 'strong') {
    const out = await faceAssert(fi.credId, fi.prfSalt, timeoutMs);
    if (!out) throw new Error('Face ID didn’t return a key');
    const wk = await wrapKey(out);
    const secret = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(fi.iv) }, wk, fromB64(fi.ct)));
    return { ...(await fromSecret(secret)), name: fi.name };
  }
  await faceAssert(fi.credId, null, timeoutMs);
  const v = await loadVault();
  if (!v) throw new Error('Saved vault missing');
  return v;
}
export async function faceOff() { localStorage.removeItem(FACE); await forgetVault(); }
