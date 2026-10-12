# Magazin on computers

Magazin runs on Windows, macOS and Linux as a desktop app (Electron, in
`desktop/`). It uses the same screens and the same server as the web and
phone apps. Owners and office staff get their own window, a taskbar or Dock
icon, and keyboard shortcuts, without browser tabs.

| | **Desktop app** | **Installed web app (PWA)** |
|---|---|---|
| How people get it | Run the installer: `.exe`, `.dmg`, `.AppImage` or `.deb` | Open the site in Chrome or Edge → **Install** in the address bar |
| Opens offline | Yes. The app's files are on the computer | Yes, after the first visit |
| Updates | Install the new version | Automatic |
| Server address | Asked once on the sign-in screen, or built in | The site it was installed from |

## Get the installers (no tools needed)

Each release tag (`v*`) builds all three in GitHub Actions (the **Desktop app**
workflow). To build them in between, open **Actions → Desktop app → Run workflow**.
It isn't run on every push: macOS minutes count 10× against GitHub's free minutes.

1. Open **GitHub → Actions → Desktop app → the latest run**.
2. Download `magazin-desktop-Windows-…`, `…-macOS-…` or `…-Linux-…` from **Artifacts** and unzip it.
3. Install:
   - **Windows:** run `magazin-…-win-x64.exe`. Until the build is code-signed, Windows
     SmartScreen says "unknown publisher" → **More info → Run anyway**.
   - **macOS:** open `magazin-…-mac-universal.dmg` and drag Magazin to Applications.
     Until it is signed and notarized, the first open is **right-click → Open**
     (or System Settings → Privacy & Security → **Open Anyway**).
   - **Linux:** `sudo apt install ./magazin-…-linux-amd64.deb` (Ubuntu, Debian, Mint),
     or make the `.AppImage` executable and run it. On Ubuntu 24.04 and newer,
     use the `.deb`. The AppImage needs `--no-sandbox` there, because the
     system restricts the sandbox it uses. Like Chrome, the app keeps its
     cookie key in the desktop keyring. If the keyring is locked (for example
     after an automatic login), Ubuntu asks for the keyring password when
     Magazin starts, and the window stays empty until it is answered.

A `v*` tag (e.g. `v1.2.0`) also attaches the installers to that GitHub
release, next to the Android APK.

On first launch the app asks for the **server address**: the same address
people open in the browser, e.g. `magazin.yourcompany.com`. A build made with
`MZ_API_URL` set skips that question.

## Build settings (GitHub → Settings → Secrets and variables → Actions)

| Name | Kind | What it does |
|---|---|---|
| `MZ_API_URL` | variable | Server the app uses out of the box (shared with Android) |
| `MZ_DEMO` | variable | `0` for client builds: hides the demo accounts |
| `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD` | secrets | Windows code-signing certificate (`base64` of the `.pfx`) and its password. Removes the SmartScreen warning |
| `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD` | secrets | Apple **Developer ID Application** certificate (`base64` of the `.p12`) |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | secrets | Notarization, so macOS opens the app without warnings |

Without certificates the builds are unsigned. They work, but they show the
warnings above.

## Build on your own computer

```sh
cd desktop
npm install
npm start          # builds the web app and opens the desktop window
npm run dist       # installers for this OS in desktop/release/
```

`npm run dev` opens the window on the Vite dev server instead (run
`npm run dev` at the repo root first), with live reload.

Each OS builds its own installers. Windows `.exe` comes from Windows, `.dmg`
from a Mac, and Linux packages from Linux. CI does all three.

## What the desktop app adds

- **Its own window**, remembered size and position, one instance at a time
  (opening it again brings the existing window forward).
- **Menu and shortcuts:** Ctrl/⌘+K search and commands, Ctrl/⌘+R refresh,
  zoom in and out, full screen. Copy and paste work everywhere.
- **New work arrives on its own:** the open app checks the server every 30
  seconds (`GET /pulse`) and reloads only when something changed. When orders
  arrive that wait on *you* (to approve, invoice, pick or deliver), you get a
  toast. If the window is in the background, you also get a system notification,
  and the Dock or taskbar icon shows the count (Windows flashes the taskbar
  button). See `src/prototype/live.ts`.
- **Files:** CSV exports open a Save dialog in Downloads, and the file is
  shown in its folder afterwards. Invoices print through the system print
  dialog, which can also save as PDF.
- **Links leave the app:** websites, `mailto:` and `tel:` links open in the
  browser, mail app or phone app. The app window only ever shows Magazin.
- **Locked down:** the page has no Node.js or file access (`contextIsolation`,
  `sandbox`). It can only use notifications, copying, full screen and the
  camera (barcodes, never the microphone). It can't leave `app://magazin/` or
  open windows: links go to the system apps. Its Content-Security-Policy allows
  only the app's own scripts, and it talks to https servers, or plain http on
  this computer.
- **Fuses:** the installers' Electron binary ignores `ELECTRON_RUN_AS_NODE`,
  `NODE_OPTIONS` and `--inspect`, so it can't be started as a plain Node.js.
  It loads the app only from its own `app.asar`, which Windows and macOS check
  against the hash taken at build time. It encrypts its cookie store with
  the system keyring. Set in `desktop/package.json → build.electronFuses`; check a
  build with `npx @electron/fuses read --app release/linux-unpacked/magazin`.
  An unsigned macOS build is signed ad hoc after the fuses change, so it still
  opens on Apple silicon.

## How it works

`desktop/scripts/copy-web.js` copies the root web build (`dist/`) into
`desktop/web/`. `desktop/main.js` serves it from the app's own secure scheme,
`app://magazin/`. To the page that is a normal HTTPS origin, so sign-in,
cached data and the server address persist like in a browser. The backend
always allows that origin in CORS, next to the phone app's origins.

The page knows it is in the desktop app through `window.magazinDesktop`
(`desktop/preload.cjs` → `isDesktop()` in `src/platform.ts`). It then asks for
the server address and skips the browser-only service worker.

## Testing

`e2e/desktop-smoke.mjs` drives the real app with Playwright. It covers first
launch, connecting to a server, owner, driver and client sign-in, Ctrl+K,
external links, no Content-Security-Policy violations, and a restart that keeps
the session. CI runs it against the **packaged** Linux build. Its fuses turn
`--inspect` off, so the test drives it through Chromium's DevTools port
(`--remote-debugging-port`). It also starts it without the D-Bus session, so a
locked keyring can't hold the window:

```sh
cd desktop && npm run web                     # or npm run dist
cd ../e2e && MZ_API=http://localhost:3001 node desktop-smoke.mjs
MZ_DESKTOP_BIN=../desktop/release/linux-unpacked/magazin node desktop-smoke.mjs   # a packaged build
```

`MZ_DESKTOP_ARGS` passes extra switches, such as `--no-sandbox`. Without
`xvfb-run`, unpack Ubuntu's package without installing it:
`apt-get download xvfb && dpkg -x xvfb_*.deb xvfb`. Then start
`xvfb/usr/bin/Xvfb :93 &` and run the test with `DISPLAY=:93`.

Running from a VS Code terminal? It exports `ELECTRON_RUN_AS_NODE=1`, so
start the app with `env -u ELECTRON_RUN_AS_NODE npm start`. The smoke test
already removes it, and a packaged build ignores it.
