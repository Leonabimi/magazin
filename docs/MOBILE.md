# Magazin on phones

Magazin runs on phones in two ways. Both use the same code and the same server.

| | **Installed web app (PWA)** | **Native app (Android / iOS)** |
|---|---|---|
| How people get it | Open the site → **Install the app** (Android/desktop) or Share → **Add to Home Screen** (iPhone) | Install the APK, or later from Google Play / the App Store |
| Updates | Automatic; a "new version ready → Reload" prompt | New build of the app |
| Works offline | Opens and shows the last synced data | Same |
| Needs | The site served over **https** | Android: nothing extra. iOS: a Mac + Apple Developer account |

Both versions remember the sign-in, open straight into the workspace, and
refresh the data when the app comes back to the foreground. With no
connection they show the last synced orders, route and catalog, plus an
"Offline" banner. Saving changes always needs the server.

---

## 1. The server the phones talk to

Phones need a Magazin server they can reach. The Docker image runs the API
and the web app together:

```sh
docker build -t magazin .
docker run -d --name magazin -p 3001:3001 \
  -v magazin-data:/data \
  -e JWT_SECRET="$(openssl rand -base64 48)" \
  magazin
```

- Put it behind HTTPS, for example Caddy, nginx or a host such as Fly.io, Render or Railway.
  The installable web app needs HTTPS, and app stores expect it.
- Data lives in the `/data` volume (SQLite). The image writes a consistent
  backup to `/data/backups` at start-up and every 24 hours, keeping the last 14
  (`BACKUP_KEEP`). Copy that folder off the server too, for example with a
  nightly `rsync`. To take one by hand: `docker exec magazin npm run backup`.
- The image builds a **client** version with `VITE_DEMO=0`: no demo accounts
  and no fallback to sample data when the server is down. The product tour
  still works: it uses the built-in sample data, without signing in. For
  a demo server, build with `--build-arg VITE_DEMO=1`.
- `CORS_ORIGIN` can lock down browser origins. The phone app's own origins
  are always allowed.
- Behind a reverse proxy, add `-e TRUST_PROXY=1` so the sign-in rate limit
  (8 failed attempts per 15 minutes) sees real client IPs. Leave it off when
  the container is exposed directly.

**Testing on your own Wi-Fi.** Run `cd backend && npm run dev` on your
computer. In the app's sign-in screen, enter `http://<your-computer-ip>:3001`
under **Server**.

## 2. Android app

### Get an APK (no tools needed)
Each release tag (`v*`) builds the app in GitHub Actions (the **Android app**
workflow). To build one in between, open **Actions → Android app → Run workflow**.
It isn't run on every push, to save GitHub minutes.

1. Open **GitHub → Actions → Android app → the latest run**.
2. Download `magazin-android-…` from the **Artifacts** section and unzip it.
3. Copy `magazin-…-debug.apk` to the phone and open it. Android asks once to
   allow installs from that source.

On first launch the app asks for the **server address**, unless the build
was made with one (see below).

### Build settings (GitHub → Settings → Secrets and variables → Actions)

| Name | Kind | What it does |
|---|---|---|
| `MZ_API_URL` | variable | Server the app uses out of the box, e.g. `https://magazin.example.com/api` |
| `MZ_DEMO` | variable | `0` for client builds (hides demo accounts) |
| `ANDROID_KEYSTORE_BASE64` | secret | `base64 -w0 release.jks`. Turns on signed release builds |
| `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | secrets | The keystore's passwords and alias |

Create the keystore once and keep it safe. Google Play needs the same key for
every update:

```sh
keytool -genkey -v -keystore release.jks -alias magazin -keyalg RSA -keysize 2048 -validity 10000
```

With the secrets set, the workflow also produces a **signed release APK** and
an **`.aab` bundle** for the Play Console. Pushing a tag such as `v1.0.0`
attaches the files to a GitHub Release.

### Build locally (Android Studio)
```sh
npm install
npm run app:android      # builds the web app, syncs it into android/, opens Android Studio
# or, with the Android SDK + JDK 21 installed:
npm run app:apk          # → android/app/build/outputs/apk/debug/app-debug.apk
```

On Linux, `cap open android` looks for Android Studio in `/usr/local/android-studio`.
If it is somewhere else, point to it first:
`export CAPACITOR_ANDROID_STUDIO_PATH=~/android-studio/bin/studio.sh`, or open the
`android/` folder from Android Studio (**File → Open**). Android Studio brings its own
JDK, so nothing else needs installing.

Running it in Android Studio:

1. Wait for the Gradle sync to finish. It shows in the bottom bar, and the first sync takes a few minutes.
2. **Device Manager → Create device** (for example Pixel 8, a recent Android
   image). To use a real phone, turn on *Developer options → USB debugging*
   and connect it.
3. Press **Run ▶**. Start the backend on the computer first (`cd backend && npm run dev`).
4. On the sign-in screen, enter the server:
   - **Emulator:** `10.0.2.2:3001`, the emulator's name for your computer.
     `localhost:3001` works too, because the app tries `10.0.2.2` when localhost doesn't answer.
   - **Real phone on the same Wi-Fi:** your computer's address, such as `192.168.1.20`
     (`hostname -I` shows it). `:3001` is added when no port is given.

After changing web code, run `npm run app:build` and press Run again. Android
Studio only rebuilds the native shell, and the web files come from `dist/`.

## 3. iOS app

iOS builds need macOS with Xcode and, to install on real iPhones, an Apple
Developer account.

```sh
npm install
npm run app:ios          # builds the web app, syncs it into ios/, opens Xcode
```

In Xcode, pick your team under *Signing & Capabilities*, then run it on a
connected iPhone or use **Product → Archive** to send it to TestFlight or the
App Store.

The **iOS app** workflow (run it manually from GitHub Actions) compiles the
project for the simulator to confirm it builds.

Until the App Store version exists, iPhone users can install the web app:
open the site in Safari → Share → **Add to Home Screen**.

## 4. What's different inside the native app

- **Edge-to-edge:** content runs under the status bar, and the bars follow the light/dark theme.
- **Android back button:** closes the open sheet, drawer or menu first. With nothing open, it sends the app to the background.
- **Haptics:** a short vibration on confirmations such as *Delivered* or *Approved*, and on warnings.
- **Splash screen and launcher icons:** generated from `resources/`. After changing the artwork, regenerate them with
  `npx @capacitor/assets generate --iconBackgroundColor '#131A35' --splashBackgroundColor '#131A35'`.
- **App id:** `app.magazin.distribution`. Change it in `capacitor.config.ts` and `android/app/build.gradle` before the first store upload. It can't change afterwards.
- **Live updates:** while the app is open, new work for the signed-in person
  shows up within 30 seconds, with a toast and a short vibration (see
  `src/prototype/live.ts`). The app stops checking in the background to save
  battery. With the app closed, push notifications take over (below).
- **Push notifications:** when an order moves, whoever acts next gets a
  notification in their phone's language:

  | Step | Who is notified |
  |---|---|
  | New order | the owner and managers |
  | Approved | finance |
  | Invoiced | the warehouse |
  | Picked | the assigned driver (or every driver), and the shop: "on its way" |
  | Delivered | the shop |
  | A promotion goes live (once; on its start date if later) | the shops of its tiers: "New deal: …" |

  Tapping a notification opens that order. Signing out, a password change or reset, or a deleted
  account stops the notifications on that phone. Code: `backend/src/push.ts` (server) and
  `src/native-push.ts` (app). The app asks for permission only when the server is set up for that
  platform.

### Setting up push notifications

**Android (Firebase Cloud Messaging, free):**
1. In the [Firebase console](https://console.firebase.google.com), create a project and add an
   Android app with the package name `app.magazin.distribution`.
2. Download `google-services.json`:
   - For local builds, put it in `android/app/`. It is gitignored.
   - For CI, store its contents in the `GOOGLE_SERVICES_JSON` repository secret.
   Builds without it work normally, without push.
3. *Project settings → Service accounts → Generate new private key*. Give the downloaded
   JSON to the server as `FCM_SERVICE_ACCOUNT`, either the JSON text or a path to the file.

**iPhone (APNs, with an Apple Developer account):**
1. *Certificates, Identifiers & Profiles → Keys*: create a key with *Apple Push Notifications
   service*, then download the `.p8` file.
2. Set these on the server:
   - `APNS_KEY`: the `.p8` text or its path.
   - `APNS_KEY_ID`, `APNS_TEAM_ID`.
   - `APNS_TOPIC=app.magazin.distribution`.
   - `APNS_SANDBOX=1` while testing builds run from Xcode.
3. The Xcode project already has the Push Notifications entitlement (`App.entitlements`).

With Docker: `docker run … -e FCM_SERVICE_ACCOUNT="$(cat firebase-key.json)" magazin`.

## 5. Before submitting to Google Play or the App Store

Both stores reject apps with sign-up that lack in-app account deletion, a
privacy policy, or a way for the reviewer to sign in.

| Requirement | Where it is |
|---|---|
| **Delete account in the app** (Apple 5.1.1(v), Google Play user-data policy) | Every role: **Change password → Delete my account…**. Clients also have **Account → Delete account**. The owner deletes the whole workspace and must type its name. Staff and clients have their login anonymised, while orders and invoices stay with the supplier. API: `POST /auth/delete-account`. |
| **Delete account on the web** (Google Play asks for a URL) | The same screens in the web app at your server's address. Point the Play Console field to it. |
| **Privacy policy URL** | Not in this repo. It must name what is stored (name, email and phone of each login, the business's orders and invoices, and the name of whoever signed for a delivery), where (your server), and how to delete it (above). |
| **Reviewer sign-in** | Give the reviewer a client and a driver login on a server they can reach, with the server address in the review notes. The app asks for it on first launch. |
| **Data safety / App privacy forms** | Collected: contact info (name, email, phone) and user content (orders, invoices). No location, no tracking, nothing sold or used for ads. |
