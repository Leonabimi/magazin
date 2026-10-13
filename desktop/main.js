// main.js — the Magazin desktop app (Windows, macOS, Linux).
//
// The window runs the same web build as the phone app (copied into ./web by
// scripts/copy-web.js), served from the app's own secure scheme
// app://magazin/ so it opens instantly and offline. Like the phone app, it
// asks for the server address on the sign-in screen the first time.
//
//   npm start      build the web app and open it
//   npm run dev    open against the Vite dev server (npm run dev at the root)
//   npm run dist   installers in ./release (see docs/DESKTOP.md)
import { app, BrowserWindow, Menu, net, protocol, screen, session, shell, ipcMain } from 'electron'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, normalize, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const WEB_ROOT = join(HERE, 'web')
const SCHEME = 'app'
const ORIGIN = `${SCHEME}://magazin`
const DEV_URL = process.env.MAGAZIN_DEV_URL || ''
const BG = '#131A35'

// Must run before `ready`: a standard + secure scheme behaves like https —
// localStorage persists, fetch works, absolute paths (/assets/…) resolve.
protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
])

// Tests run against a throwaway profile (sign-in, server address, window size).
if (process.env.MAGAZIN_USER_DATA) app.setPath('userData', process.env.MAGAZIN_USER_DATA)

// One window per machine: a second launch focuses the first.
if (!app.requestSingleInstanceLock()) app.quit()

app.setName('Magazin')
// Windows ties notifications and the taskbar entry to this id.
if (process.platform === 'win32') app.setAppUserModelId('app.magazin.distribution')
app.setAboutPanelOptions({
  applicationName: 'Magazin',
  applicationVersion: app.getVersion(),
  copyright: '© Magazin',
  website: 'https://github.com/Leonabimi/magazin',
})

/** app://magazin/<path> → a file under ./web; unknown paths get index.html (one-page app). */
function serveWeb() {
  protocol.handle(SCHEME, (req) => {
    const { pathname } = new URL(req.url)
    let file = normalize(join(WEB_ROOT, decodeURIComponent(pathname)))
    if (!file.startsWith(WEB_ROOT + sep) && file !== WEB_ROOT) return new Response('forbidden', { status: 403 })
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(WEB_ROOT, 'index.html')
    return net.fetch(pathToFileURL(file).toString())
  })
}

// ── Window size/position, remembered between launches ──
const STATE_FILE = () => join(app.getPath('userData'), 'window-state.json')
function loadBounds() {
  try {
    const s = JSON.parse(readFileSync(STATE_FILE(), 'utf8'))
    // Only reuse a position that is still on a connected screen.
    const visible = screen.getAllDisplays().some(({ workArea: a }) =>
      s.x >= a.x - 50 && s.y >= a.y - 50 && s.x < a.x + a.width - 100 && s.y < a.y + a.height - 100)
    return visible ? s : { width: s.width, height: s.height, maximized: s.maximized }
  } catch { return { width: 1360, height: 860 } }
}
function saveBounds(win) {
  try { writeFileSync(STATE_FILE(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() })) } catch { /* read-only profile */ }
}

const DEV_ORIGIN = DEV_URL ? new URL(DEV_URL).origin : ''
/** The app's own pages: app://magazin/… (or the Vite dev server with npm run dev). Compared by origin, not by prefix. */
function isAppUrl(url) {
  try {
    const u = new URL(url)
    return (u.protocol === `${SCHEME}:` && u.host === 'magazin') || (!!DEV_ORIGIN && u.origin === DEV_ORIGIN)
  } catch { return false }
}

/** Links to the outside world (map directions, mailto:, tel:, websites) open in the system apps. */
function openOutside(url) {
  if (!/^(https?|mailto|tel):/i.test(url)) return
  if (process.env.MAGAZIN_TEST) console.log(`[magazin] would open outside: ${url}`)
  else shell.openExternal(url)
}

let win = null
function createWindow() {
  const b = loadBounds()
  win = new BrowserWindow({
    x: b.x, y: b.y, width: b.width || 1360, height: b.height || 860,
    minWidth: 380, minHeight: 560,
    title: 'Magazin',
    backgroundColor: BG,
    show: false,
    autoHideMenuBar: process.platform !== 'darwin',
    icon: join(HERE, 'build', 'icon.png'),
    webPreferences: {
      preload: join(HERE, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  })
  if (b.maximized) win.maximize()
  win.once('ready-to-show', () => win.show())
  win.on('close', () => saveBounds(win))
  win.on('focus', () => win.flashFrame(false))
  win.on('closed', () => { win = null })

  win.loadURL(DEV_URL || `${ORIGIN}/`)
}

/**
 * Every page in the app (today one window) stays on the app: a link to anywhere
 * else opens in the system browser, mail or phone app, and no second window or
 * <webview> is ever created. Printing doesn't need a window: invoices print
 * from a hidden frame (src/prototype/invoice-print.ts).
 */
app.on('web-contents-created', (_e, contents) => {
  contents.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: 'deny' } })
  contents.on('will-navigate', (e, url) => { if (!isAppUrl(url)) { e.preventDefault(); openOutside(url) } })
  contents.on('will-attach-webview', (e) => e.preventDefault())
})

/**
 * Downloads (CSV exports, the import template): a Save dialog that starts in
 * Downloads, then the file is shown in its folder. Tests save silently.
 */
function handleDownloads() {
  session.defaultSession.on('will-download', (_e, item) => {
    const target = join(process.env.MAGAZIN_TEST ? app.getPath('userData') : app.getPath('downloads'), item.getFilename())
    if (process.env.MAGAZIN_TEST) item.setSavePath(target)
    else item.setSaveDialogOptions({ defaultPath: target })
    item.once('done', (_ev, state) => {
      if (state === 'completed' && !process.env.MAGAZIN_TEST) shell.showItemInFolder(item.getSavePath())
    })
  })
}

/**
 * Only what the app uses, and only for its own pages: notifications, copying,
 * full screen, and the camera for barcodes (never the microphone). Everything
 * else (location, MIDI, USB/serial/HID devices…) is refused.
 */
const ALLOWED_PERMISSIONS = new Set(['notifications', 'clipboard-sanitized-write', 'fullscreen', 'media'])
function allowPermission(perm, url, details = {}) {
  if (!ALLOWED_PERMISSIONS.has(perm) || !isAppUrl(url)) return false
  if (perm !== 'media') return true
  const kinds = details.mediaTypes ?? [details.mediaType]
  return kinds.length > 0 && kinds.every((k) => k === 'video')
}
function lockDownPermissions() {
  const ses = session.defaultSession
  ses.setPermissionRequestHandler((wc, perm, done, details) => done(allowPermission(perm, details?.requestingUrl || wc.getURL(), details)))
  ses.setPermissionCheckHandler((wc, perm, origin, details) => allowPermission(perm, details?.requestingUrl || origin || wc?.getURL() || '', details))
  ses.setDevicePermissionHandler(() => false)
}

function buildMenu() {
  const mac = process.platform === 'darwin'
  // The page owns ⌘K / Ctrl+K (command palette); the menu item only shows it and fires the same key.
  const palette = () => win?.webContents.executeJavaScript(
    `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, metaKey: true }))`)
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Search and commands…', accelerator: 'CmdOrCtrl+K', registerAccelerator: false, click: palette },
        { type: 'separator' },
        mac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { label: 'Refresh data', accelerator: 'CmdOrCtrl+R', click: () => win?.webContents.reload() },
        { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : [{ type: 'separator' }, { role: 'toggleDevTools' }]),
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        ...(mac ? [] : [{ label: 'About Magazin', click: () => app.showAboutPanel() }]),
        { label: 'Magazin on GitHub', click: () => shell.openExternal('https://github.com/Leonabimi/magazin') },
      ],
    },
  ]))
}

app.on('second-instance', () => {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.focus()
})

app.whenReady().then(() => {
  ipcMain.handle('magazin:version', () => app.getVersion())
  ipcMain.on('magazin:focus', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus() } })
  // Orders waiting on this person: Dock badge (macOS), launcher count (Linux), taskbar flash (Windows).
  ipcMain.on('magazin:badge', (_e, count) => {
    app.setBadgeCount(count)
    if (process.platform === 'win32' && win && count > 0 && !win.isFocused()) win.flashFrame(true)
  })
  serveWeb()
  lockDownPermissions()
  handleDownloads()
  buildMenu()
  createWindow()
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow() })
})

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
