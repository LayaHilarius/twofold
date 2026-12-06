// Storage backends. Both only ever see encrypted records: { id, iv, ct, updatedAt }.
//  - FirebaseStore: syncs between your two phones (Firestore, free Spark plan)
//  - LocalStore:    single-device mode, used when no Firebase config is set (good for trying it out)

const FB = 'https://www.gstatic.com/firebasejs/13.4.0';

export class LocalStore {
  constructor() {
    this.mode = 'local';
    this.listener = null;
  }
  async init() {}
  onAuth(cb) { cb({ uid: 'local', email: 'this device' }); return () => {}; }
  async getMeta() {
    try { return JSON.parse(localStorage.getItem('tf_meta') || 'null'); } catch { return null; }
  }
  async createMeta(meta) { localStorage.setItem('tf_meta', JSON.stringify(meta)); }
  _all() {
    try { return JSON.parse(localStorage.getItem('tf_items') || '{}'); } catch { return {}; }
  }
  _save(all) {
    localStorage.setItem('tf_items', JSON.stringify(all));
    if (this.listener) this.listener(Object.values(all));
  }
  subscribe(cb) {
    this.listener = cb;
    cb(Object.values(this._all()));
    return () => { this.listener = null; };
  }
  async put(rec) { const all = this._all(); all[rec.id] = rec; this._save(all); }
  async putMany(recs) { const all = this._all(); recs.forEach(r => { all[r.id] = r; }); this._save(all); }
  async remove(id) { const all = this._all(); delete all[id]; this._save(all); }
  async signOut() {}
  async getItem(id) { return this._all()[id] || null; }
  // Extra collections (trip planner). One localStorage key per record, like one Firestore doc per record.
  col(name) {
    const prefix = `tf_col_${name}:`;
    const read = () => {
      const out = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(prefix)) { try { out[k.slice(prefix.length)] = JSON.parse(localStorage.getItem(k)); } catch { /* skip */ } }
      }
      return out;
    };
    const listeners = new Set();
    const emit = () => { const list = Object.values(read()); listeners.forEach((cb) => cb(list)); };
    const merge = (a, b) => {
      const out = { ...(a || {}) };
      for (const [k, v] of Object.entries(b)) {
        if (v === undefined) continue;
        out[k] = v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k]) ? merge(out[k], v) : v;
      }
      return out;
    };
    window.addEventListener('storage', (e) => { if (e.key && e.key.startsWith(prefix)) emit(); });
    const get1 = (id) => { try { return JSON.parse(localStorage.getItem(prefix + id) || 'null'); } catch { return null; } };
    return {
      subscribe: (cb) => { listeners.add(cb); cb(Object.values(read())); return () => listeners.delete(cb); },
      get: async (id) => get1(id),
      put: async (rec) => { localStorage.setItem(prefix + rec.id, JSON.stringify(rec)); emit(); },
      patch: async (id, fields) => { localStorage.setItem(prefix + id, JSON.stringify(merge(get1(id), { ...fields, id }))); emit(); },
      remove: async (id) => { localStorage.removeItem(prefix + id); emit(); },
    };
  }
}

export class FirebaseStore {
  constructor(config) {
    this.mode = 'firebase';
    this.config = config;
  }
  async init() {
    const [appM, authM, fsM] = await Promise.all([
      import(`${FB}/firebase-app.js`),
      import(`${FB}/firebase-auth.js`),
      import(`${FB}/firebase-firestore.js`),
    ]);
    this.a = authM; this.f = fsM;
    const app = appM.initializeApp(this.config);
    // initializeAuth (not getAuth) => no hidden iframe, works with a strict CSP.
    this.auth = authM.initializeAuth(app, {
      persistence: [authM.indexedDBLocalPersistence, authM.browserLocalPersistence],
    });
    try {
      this.db = fsM.initializeFirestore(app, {
        localCache: fsM.persistentLocalCache({ tabManager: fsM.persistentMultipleTabManager() }),
        ignoreUndefinedProperties: true,
      });
    } catch {
      this.db = fsM.initializeFirestore(app, { ignoreUndefinedProperties: true });
    }
  }
  onAuth(cb) { return this.a.onAuthStateChanged(this.auth, (u) => cb(u ? { uid: u.uid, email: u.email } : null)); }
  signIn(email, pw) { return this.a.signInWithEmailAndPassword(this.auth, email, pw); }
  signUp(email, pw) { return this.a.createUserWithEmailAndPassword(this.auth, email, pw); }
  signOut() { return this.a.signOut(this.auth); }
  resetPassword(email) { return this.a.sendPasswordResetEmail(this.auth, email); }

  async getMeta() {
    const snap = await this.f.getDoc(this.f.doc(this.db, 'vault', 'meta'));
    return snap.exists() ? snap.data() : null;
  }
  async createMeta(meta) { await this.f.setDoc(this.f.doc(this.db, 'vault', 'meta'), meta); }

  subscribe(cb, onError) {
    return this.f.onSnapshot(
      this.f.collection(this.db, 'items'),
      (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (err) => onError && onError(err)
    );
  }
  async put(rec) {
    const { id, ...data } = rec;
    await this.f.setDoc(this.f.doc(this.db, 'items', id), data);
  }
  async putMany(recs) {
    // Firestore batches max out at 500 writes
    for (let i = 0; i < recs.length; i += 400) {
      const b = this.f.writeBatch(this.db);
      recs.slice(i, i + 400).forEach(({ id, ...data }) => b.set(this.f.doc(this.db, 'items', id), data));
      await b.commit();
    }
  }
  async remove(id) { await this.f.deleteDoc(this.f.doc(this.db, 'items', id)); }
  async getItem(id) {
    const snap = await this.f.getDoc(this.f.doc(this.db, 'items', id));
    return snap.exists() ? { id, ...snap.data() } : null;
  }
  // Extra encrypted collections (used by the trip planner)
  col(name) {
    const { f, db } = this;
    return {
      subscribe: (cb, onError) => f.onSnapshot(f.collection(db, name),
        (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => onError && onError(e)),
      get: async (id) => { const s = await f.getDoc(f.doc(db, name, id)); return s.exists() ? { id, ...s.data() } : null; },
      put: async ({ id, ...data }) => f.setDoc(f.doc(db, name, id), data),
      // Field-level merge: two people editing different fields never overwrite each other
      patch: async (id, fields) => f.setDoc(f.doc(db, name, id), fields, { merge: true }),
      remove: async (id) => f.deleteDoc(f.doc(db, name, id)),
    };
  }
}
