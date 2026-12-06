// Face ID unlock using a passkey (WebAuthn) on this iPhone.
//
// Strong mode (iOS 18+): the passkey's PRF extension gives a secret that only comes out
// after a successful Face ID. That secret encrypts the vault key, so without your face
// (or the passphrase) the key on this phone is unreadable.
//
// Basic mode (older iOS without PRF): the vault key stays in this phone's app storage and
// Face ID is required before the app will use it.

import * as C from './crypto.js';

const LS = 'tf_faceid';
const INFO = new TextEncoder().encode('twofold-faceid-v1');

export function faceInfo() {
  try { return JSON.parse(localStorage.getItem(LS) || 'null'); } catch { return null; }
}

export function faceSupported() {
  return !!(window.PublicKeyCredential && navigator.credentials && navigator.credentials.create);
}

export async function platformAvailable() {
  try { return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; }
}

async function wrapKeyFrom(prfOut) {
  const base = await crypto.subtle.importKey('raw', prfOut, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: INFO },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
  );
}

function prfFrom(cred) {
  const ext = cred && cred.getClientExtensionResults ? cred.getClientExtensionResults() : {};
  const first = ext && ext.prf && ext.prf.results && ext.prf.results.first;
  return first ? new Uint8Array(first) : null;
}

// Step 1 of setup — must be called straight from a tap.
export async function createCredential(label) {
  const prfSalt = C.toB64(C.randomBytes(32));
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: C.randomBytes(32),
      rp: { name: 'Twofold', id: location.hostname },
      user: { id: C.randomBytes(16), name: label || 'Twofold', displayName: label || 'Twofold' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
      attestation: 'none',
      timeout: 60000,
      extensions: { prf: { eval: { first: C.fromB64(prfSalt) } } },
    },
  });
  return { credId: C.toB64(new Uint8Array(cred.rawId)), prfSalt, out: prfFrom(cred) };
}

// Face ID check. Returns the PRF secret when the phone supports it, else null.
export async function assertFace(credId, prfSalt) {
  const publicKey = {
    challenge: C.randomBytes(32),
    rpId: location.hostname,
    allowCredentials: [{ type: 'public-key', id: C.fromB64(credId) }],
    userVerification: 'required',
    timeout: 60000,
  };
  if (prfSalt) publicKey.extensions = { prf: { eval: { first: C.fromB64(prfSalt) } } };
  const cred = await navigator.credentials.get({ publicKey });
  return prfFrom(cred);
}

// Step 2 of setup: store what's needed to unlock next time.
export async function finishSetup({ raw, key, credId, prfSalt, out }) {
  if (out) {
    const wk = await wrapKeyFrom(out);
    const wrapped = await C.encryptJSON(wk, { raw: C.toB64(raw) }, 'faceid');
    localStorage.setItem(LS, JSON.stringify({ v: 1, mode: 'strong', credId, prfSalt, wrapped }));
    await C.forgetKey(); // nothing usable left in plain storage
    return 'strong';
  }
  await C.rememberKey(key);
  localStorage.setItem(LS, JSON.stringify({ v: 1, mode: 'basic', credId }));
  return 'basic';
}

export async function unlockWithFace() {
  const fi = faceInfo();
  if (!fi) throw new Error('Face ID is not set up');
  if (fi.mode === 'strong') {
    const out = await assertFace(fi.credId, fi.prfSalt);
    if (!out) throw new Error('Face ID did not return a key');
    const wk = await wrapKeyFrom(out);
    const { raw } = await C.decryptJSON(wk, fi.wrapped, 'faceid');
    return C.importRaw(C.fromB64(raw));
  }
  await assertFace(fi.credId, null);
  const key = await C.loadRememberedKey();
  if (!key) throw new Error('Saved key missing');
  return key;
}

export async function disableFace() {
  localStorage.removeItem(LS);
  await C.forgetKey();
}
