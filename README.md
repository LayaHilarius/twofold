# Twofold

A private money-and-plans app for two people. It covers shared expenses (who paid, splits, settle-up), an investment portfolio, trip planning with budgets and itineraries, and savings goals and milestones.

It runs as a web app that you add to your iPhone home screen. After that it opens full-screen like a native app and works offline. It is free to run and doesn't need an App Store listing.

---

## How it stays private

| Layer | What it does |
|---|---|
| **End-to-end encryption** | Every record is encrypted on the phone with AES-256-GCM before it is uploaded. The key comes from your shared **vault passphrase** (PBKDF2-SHA256, 600,000 rounds). Google/Firebase only ever store ciphertext. |
| **Login** | Firebase Authentication with email and password. You can switch off new sign-ups once you have both registered. |
| **Allow-list** | Firestore rules let exactly two user IDs read or write. Everyone else, including other signed-in accounts, is refused. |
| **Tamper checks** | Each ciphertext is bound to its record ID. The vault settings can't be overwritten after they are created. |
| **Browser hardening** | Strict Content-Security-Policy: no third-party scripts except the pinned Firebase SDK, no iframes, and no referrer leaks. |
| **On the phone** | The key is non-extractable. With "Keep unlocked" turned off, the app locks after 3 minutes in the background. |

**Important:** if you both forget the vault passphrase, the data can't be recovered by anyone. Write it down somewhere safe. Use Settings → Export backup now and then.

Don't store card numbers, CVVs, net-banking passwords or full account numbers in notes. No app needs them.

---

## Try it first (2 minutes, no setup)

With `js/config.js` left as `null`, Twofold runs in **single-device mode**. Data stays in that browser only, still encrypted.

```bash
cd public
python3 -m http.server 8080
# open http://localhost:8080
```

---

## Set up sync for both phones (about 20 minutes, free)

Use a **personal** Google account and your personal laptop if you can. Don't use a work-managed account.

### 1. Create the Firebase project
1. Go to <https://console.firebase.google.com> and click **Create a project** (e.g. `twofold-laya`). You can turn Google Analytics off.
2. Stay on the free **Spark** plan. No card is needed.

### 2. Turn on login
**Build → Authentication → Get started → Sign-in method → Email/Password → Enable.**

### 3. Create the database
**Build → Firestore Database → Create database** → pick location **asia-south1 (Mumbai)** → **Start in production mode**.

### 4. Register the web app
**Project settings (gear) → Your apps → Web (`</>`)** → give it a nickname → copy the `firebaseConfig` object into `public/js/config.js`:

```js
export const FIREBASE_CONFIG = {
  apiKey: "…",
  authDomain: "…",
  projectId: "…",
  storageBucket: "…",
  messagingSenderId: "…",
  appId: "…"
};
```
These values are safe to commit. They identify the project and don't grant access.

### 5. Deploy
```bash
npm install -g firebase-tools     # or prefix the commands with: npx firebase-tools
firebase login
firebase use --add                # choose your project
firebase deploy                   # uploads the app + rules
```
You'll get a URL like `https://twofold-laya.web.app`.

### 6. Create both accounts
1. Each of you opens the URL in **Safari** and taps **Create account**.
2. Each of you will see an **"Almost there"** screen with a **user ID**. Copy both IDs.
3. Paste the IDs into `firestore.rules` in place of `REPLACE_WITH_UID_1` / `REPLACE_WITH_UID_2`, then run:
   ```bash
   firebase deploy --only firestore:rules
   ```
4. **Lock the door:** Firebase console → Authentication → **Settings → User actions** → untick **Enable create (sign-up)**.

### 7. Create the vault
- **One** of you reopens the app, enters both names and picks the vault passphrase.
- The other signs in and enters the **same** passphrase.

### 8. Add to Home Screen (both phones)
Safari → **Share** → **Add to Home Screen** → **Add**. From now on, open Twofold from the icon.

---

## Alternative: host on GitHub Pages (nothing to install)
Everything can be done in a browser.
1. Do steps 1–4 above in the Firebase console.
2. In the console, open **Firestore → Rules**, paste the contents of `firestore.rules`, and click **Publish**. Do this again once you have both user IDs.
3. On GitHub, create a **public** repo named `twofold`. Upload the **contents** of `public/` to the repo root, so that `index.html` sits at the top level. Commit.
4. Open **Settings → Pages → Source: Deploy from a branch → main / (root)** and save. Your app will be at `https://<username>.github.io/twofold/`.
5. In Firebase, go to **Authentication → Settings → Authorized domains** and add `<username>.github.io`.
6. To update later, edit or upload the files on GitHub. Bump `VERSION` in `sw.js` each time.

Note: GitHub Pages isn't allowed for commercial software. Move hosting to Firebase or similar before you monetise.

## Updating the app
1. Change the files.
2. Bump `VERSION` in `public/sw.js` (e.g. `twofold-v2`).
3. Run `firebase deploy --only hosting`.
4. Close and reopen the app on each phone (sometimes twice).

## Free-tier headroom
Spark gives 1 GiB of Firestore storage and 50k reads / 20k writes per day. Two people logging expenses use a tiny fraction of that. Each record is a few hundred bytes.

## Project layout
```
public/
  index.html              app shell + Content-Security-Policy
  styles.css              all styling (light + dark mode)
  js/app.js               screens, forms, calculations
  js/crypto.js            AES-GCM + PBKDF2, remembered key
  js/store.js             Firebase / local storage backends
  js/config.js            your Firebase config
  sw.js                   offline cache
  manifest.webmanifest    home-screen app metadata
firestore.rules           2-person allow-list
firebase.json             hosting + security headers
```

## Ideas for later
- ~~Face ID unlock~~ done: Settings → Turn on Face ID unlock
- Recurring expenses (rent, SIPs, subscriptions)
- CSV export for taxes
- A native SwiftUI client that reads the same encrypted data, for when you go to the App Store
