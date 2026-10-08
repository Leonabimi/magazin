// copy-web.js — puts the root web build (../dist) and the app icon where the
// desktop app and electron-builder expect them. Run after `npm run build`.
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const desktop = join(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(desktop, '..', 'dist')
if (!existsSync(join(dist, 'index.html'))) {
  console.error('No web build in ../dist — run `npm run build` at the repo root first.')
  process.exit(1)
}
rmSync(join(desktop, 'web'), { recursive: true, force: true })
cpSync(dist, join(desktop, 'web'), { recursive: true })
// The service worker is for the browser version; the desktop app already has every file.
rmSync(join(desktop, 'web', 'sw.js'), { force: true })

mkdirSync(join(desktop, 'build'), { recursive: true })
cpSync(join(desktop, '..', 'resources', 'icon-only.png'), join(desktop, 'build', 'icon.png'))
console.log('web build copied into desktop/web')
