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
  // Extra encrypted collections (used by the trip planner)
  col(name) {
    const key = `tf_col_${name}`;
    const read = () => { try { return JSON.parse(localStorage.getItem(key) || '{}'); } catch { return {}; } };
    let listener = null;
    const write = (all) => { localStorage.setItem(key, JSON.stringify(all)); if (listener) listener(Object.values(all)); };
    return {
      subscribe: (cb) => { listener = cb; cb(Object.values(read())); return () => { listener = null; }; },
      get: async (id) => read()[id] || null,
      put: async (rec) => { const all = read(); all[rec.id] = rec; write(all); },
      remove: async (id) => { const all = read(); delete all[id]; write(all); },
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
      });
    } catch {
      this.db = fsM.getFirestore(app);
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
      remove: async (id) => f.deleteDoc(f.doc(db, name, id)),
    };
  }
}
