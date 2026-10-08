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
- The image builds a **client** version with `VITE_DEMO=0`: no demo accounts,
  no guided tour, and no fallback to sample data when the server is down. For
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
Every push to `main` builds the app in GitHub Actions (the **Android app**
workflow):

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
  battery. Push notifications to a closed app need Firebase (Android) or APNs
  (iOS) and are not set up yet.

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
