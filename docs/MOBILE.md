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
computer. That server speaks plain http, which only a **dev build** of the
phone app accepts (`npm run app:android:dev`, below). In its sign-in screen,
enter `http://<your-computer-ip>:3001` under **Server**. Store and test builds
only talk to https servers.

## 2. Android app

### Get an APK (no tools needed)
Each release tag (`v*`) builds the app in GitHub Actions (the **Android app**
workflow). To build one in between, open **Actions → Android app → Run workflow**.
It isn't run on every push, to save GitHub minutes.

1. Open **GitHub → Actions → Android app → the latest run**.
2. Download `magazin-android-…` from the **Artifacts** section and unzip it.
   GitHub keeps these files for 7 days. A release tag's files stay on the
   **Releases** page.
3. Copy the `.apk` to the phone and open it. Android asks once to allow
   installs from that source.

What the run makes depends on whether the release key is set up (below):

| | With the release key | Without it |
|---|---|---|
| Files | `magazin-<version>.apk` (signed) and `magazin-<version>.aab` (Play Console) | `magazin-<version>-TEST-BUILD-debug.apk` |
| For | customers, Google Play | trying the app yourself |
| Debuggable | no | yes: any computer it is plugged into can read its data |
| Plain-http servers | refused | refused |

Never give a `TEST-BUILD` to customers or upload it to a store.

On first launch the app asks for the **server address**, unless the build
was made with one (see below).

### Build settings (GitHub → Settings → Secrets and variables → Actions)

| Name | Kind | What it does |
|---|---|---|
| `MZ_API_URL` | variable | Server the app uses out of the box, e.g. `https://magazin.example.com/api` |
| `MZ_DEMO` | variable | `0` for client builds (hides demo accounts) |
| `ANDROID_KEYSTORE_BASE64` | secret | `base64 -w0 magazin-release.jks`. Turns on signed release builds (instead of the test build) |
| `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | secrets | The keystore's passwords and alias |

With the secrets set, the workflow produces a **signed release APK** and an
**`.aab` bundle** for the Play Console instead of the test build. Pushing a tag
such as `v1.0.0` attaches the files to a GitHub Release.

### The release key: create it once, never lose it

Every update of the app must be signed with the same key. Android refuses to
install an update signed with another key over the installed app. People would
have to uninstall (losing what is stored on the phone) and install it as a new app.
On Google Play, with Play App Signing (the default for new apps), this is your
*upload key*: Google can register a new one if it is lost, but only after you
prove you own the developer account, and APKs installed from GitHub still can't
be updated. So:

1. Create it once, on your own computer:
   ```sh
   keytool -genkeypair -v -keystore magazin-release.jks -alias magazin \
     -keyalg RSA -keysize 4096 -validity 10000
   ```
   It asks for a password (use a long one) and your name or company.
2. Keep `magazin-release.jks` and its password **outside the repository**: in a
   password manager, plus an offline copy (for example an encrypted USB stick in
   a drawer). `*.jks`, `*.keystore` and `keystore.properties` are gitignored, so
   git won't pick them up by accident.
3. For GitHub builds, add the four secrets above
   (`base64 -w0 magazin-release.jks` gives `ANDROID_KEYSTORE_BASE64`).

### Build locally (Android Studio)
```sh
npm install
npm run app:android      # builds the web app, syncs it into android/, opens Android Studio
npm run app:android:dev  # the same as a dev build: plain-http servers allowed (emulator, Wi-Fi)
# or, with the Android SDK + JDK 21 installed:
npm run app:apk          # → android/app/build/outputs/apk/debug/app-debug.apk
npm run app:release      # → apk/release/app-release.apk + bundle/release/app-release.aab, signed
```

`app:release` signs with the release key. Point to it in
`android/keystore.properties`, which is gitignored:

```properties
storeFile=/home/you/keys/magazin-release.jks
storePassword=the keystore password
keyAlias=magazin
keyPassword=the key password
```

Or set `MZ_KEYSTORE_FILE`, `MZ_KEYSTORE_PASSWORD`, `MZ_KEY_ALIAS` and
`MZ_KEY_PASSWORD`, which take precedence (CI uses these). Without a key,
`assembleRelease` makes an unsigned APK that phones refuse. A half-filled
setting stops the build and names what is missing. Release builds are never
debuggable and refuse plain http, even after a dev sync.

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
   That backend is plain http, so open the project with `npm run app:android:dev`.
   Other builds refuse it.
4. On the sign-in screen, enter the server:
   - **Emulator:** `10.0.2.2:3001`, the emulator's name for your computer.
     `localhost:3001` works too, because the app tries `10.0.2.2` when localhost doesn't answer.
   - **Real phone on the same Wi-Fi:** your computer's address, such as `192.168.1.20`
     (`hostname -I` shows it). `:3001` is added when no port is given.

After changing web code, run `npm run app:build:dev` (or `app:build`) and press
Run again. Android Studio only rebuilds the native shell, and the web files come
from `dist/`.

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

- **https only:** the app talks to https servers. The sign-in screen accepts
  `http://` only for a server on this computer, the emulator's `10.0.2.2` or
  the local network (10.x, 172.16–31.x, 192.168.x), and Android itself refuses
  plain http except in a dev build (`npm run app:build:dev`, which sets
  `MZ_DEV_HTTP=1` for `capacitor.config.ts`). Android can't allow plain http
  only for some addresses, so a server on the Wi-Fi needs https or a dev build.
  iOS allows plain http on the local network (`NSAllowsLocalNetworking`).
- **No backups:** Google backups and phone-to-phone transfers leave the app's
  data out, the sign-in included (`allowBackup="false"`,
  `res/xml/data_extraction_rules.xml`). On a new phone, people sign in again.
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
  | A promotion goes live (once; on its start date if later) | every shop: "New deal: …" |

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
| **Delete account in the app** (Apple 5.1.1(v), Google Play user-data policy) | Every role: **Change password → Delete my account…**. Clients also have **Account → Delete account**. The owner deletes the whole workspace and must type its name; if they also work for another company, their login goes and that company sees them as disabled. Staff and clients have their login anonymised, while orders and invoices stay with the supplier. API: `POST /auth/delete-account`. |
| **Delete account on the web** (Google Play asks for a URL) | The same screens in the web app at your server's address. Point the Play Console field to it. |
| **Privacy policy URL** | `https://<your server>/privacy` (Albanian, then English; `backend/src/legal.ts`). It names what is stored, where, the outside services, how long, and how to delete it. Set `OPERATOR_NAME`, `OPERATOR_ADDRESS` and `OPERATOR_EMAIL` on the server first, and have a lawyer read it. |
| **Reviewer sign-in** | Give the reviewer a client and a driver login on a server they can reach, with the server address in the review notes. The app asks for it on first launch. |
| **Data safety / App privacy forms** | Collected: contact info (name, email, phone) and user content (orders, invoices). No location, no tracking, nothing sold or used for ads. |
