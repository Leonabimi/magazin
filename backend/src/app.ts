// app.ts — builds the Fastify app (routes, CORS, error envelope) without listening.
// server.ts starts it on a port; the Vitest suites drive it through app.inject().
import Fastify from 'fastify'
import type { FastifyError, FastifyServerOptions } from 'fastify'
import cors from '@fastify/cors'
import compress from '@fastify/compress'
import fastifyStatic from '@fastify/static'
import { existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ApiError } from './util.ts'

import authRoutes from './routes/auth.ts'
import { SIGNUP_OPEN } from './auth.ts'
import { features } from './features.ts'
import { mailEnabled } from './mail.ts'
import productRoutes from './routes/products.ts'
import businessRoutes from './routes/businesses.ts'
import orderRoutes from './routes/orders.ts'
import teamRoutes from './routes/team.ts'
import invoiceRoutes from './routes/invoices.ts'
import miscRoutes from './routes/misc.ts'
import dbViewerRoutes from './routes/db-viewer.ts'
import workspaceRoutes from './routes/workspace.ts'
import standingRoutes from './routes/standing.ts'
import promotionRoutes from './routes/promotions.ts'
import fiscalRoutes from './routes/fiscal.ts'
import emptiesRoutes from './routes/empties.ts'
import purchaseRoutes from './routes/purchases.ts'
import returnRoutes from './routes/returns.ts'
import shopPriceRoutes from './routes/shop-prices.ts'
import cashRoutes from './routes/cash.ts'
import shopCreditRoutes from './routes/shop-credit.ts'
import vanRoutes from './routes/van.ts'
import opsRoutes from './routes/ops.ts'
import legalRoutes from './routes/legal.ts'
import billingRoutes from './routes/billing.ts'
import { recordError } from './errors.ts'

/**
 * TRUST_PROXY → which proxies to believe: "1" or "true" is one hop (Caddy), "2" two; unset
 * none (the socket's address). A hop count is "trust the first n addresses from the socket
 * back", as proxy-addr does for a number (hop 0 is the socket itself).
 */
export function trustProxyFor(v: string | undefined): false | ((address: string, hop: number) => boolean) {
  const n = v === 'true' ? 1 : Number(v)
  return Number.isInteger(n) && n > 0 && n < 10 ? (_address, hop) => hop < n : false
}

export async function buildApp({
  logger = { level: process.env.LOG_LEVEL || 'info' },
}: { logger?: FastifyServerOptions['logger'] } = {}) {
  // Every route also answers under /api/…, so one server can host the web app
  // at / and the API at /api (what a production build calls by default).
  const app = Fastify({
    logger,
    // Behind a reverse proxy (Caddy, nginx, a PaaS) set TRUST_PROXY=1 so
    // req.ip — used by the login rate limit — is the real client address.
    // How many proxies sit in front (Caddy: 1). Only the address the nearest proxy
    // added is believed: trusting every X-Forwarded-For hop would let a client
    // name any IP it likes and slip past the sign-in lockout (ratelimit.ts).
    trustProxy: trustProxyFor(process.env.TRUST_PROXY),
    rewriteUrl: (req) => {
      const url = req.url || '/'
      if (!(url === '/api' || url.startsWith('/api/') || url.startsWith('/api?'))) return url
      const rest = url.slice(4)
      return rest.startsWith('/') ? rest : `/${rest}`      // "/api?x" is "/?x", not "?x"
    },
  })

  // CORS_ORIGIN="https://app.example.com,https://admin.example.com" locks the
  // browser origins that may call the API. Unset -> reflect any origin (dev).
  // Auth is bearer-token, not cookies, so CORS is a hardening layer, not the
  // tenant boundary — that's the JWT + per-workspace query scoping.
  // The phone app's web view (Android / iOS) and the desktop app always call
  // from these origins.
  const APP_ORIGINS = ['https://localhost', 'capacitor://localhost', 'http://localhost', 'app://magazin']
  const corsOrigin = process.env.CORS_ORIGIN
    ? [...process.env.CORS_ORIGIN.split(',').map((s) => s.trim()), ...APP_ORIGINS]
    : true
  await app.register(cors, {
    origin: corsOrigin,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['content-type', 'authorization', 'idempotency-key'],
  })

  // gzip responses over 1 KB: the order list is large, repetitive JSON
  // (~10x smaller), and phones on mobile data load it on every sign-in.
  await app.register(compress, { encodings: ['gzip', 'deflate'], threshold: 1024 })

  // Security headers on every response. The web app's HTML also gets a
  // Content-Security-Policy: scripts only from this server, fonts from Google
  // Fonts, map tiles/routing/geocoding from OpenStreetMap and OSRM, never framed.
  // 'wasm-unsafe-eval' lets the barcode reader compile its WebAssembly (it
  // allows WebAssembly only, not JavaScript eval).
  const CSP = [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "connect-src 'self' https://router.project-osrm.org https://nominatim.openstreetmap.org",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('x-content-type-options', 'nosniff')
    reply.header('referrer-policy', 'strict-origin-when-cross-origin')
    reply.header('x-frame-options', 'DENY')
    // The camera is for scanning barcodes, and only for this app's own pages.
    reply.header('permissions-policy', 'camera=(self), microphone=(), geolocation=(), payment=()')
    reply.header('cross-origin-opener-policy', 'same-origin')
    if (req.protocol === 'https') reply.header('strict-transport-security', 'max-age=15552000')
    if (String(reply.getHeader('content-type') || '').startsWith('text/html')) reply.header('content-security-policy', CSP)
    return payload
  })

  // Tolerate an empty body on JSON requests — several transition endpoints
  // (approve/pick/invoice/void) legitimately take no payload.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    const text = String(body)
    if (!text.trim()) return done(null, {})
    try {
      done(null, JSON.parse(text))
    } catch (err) {
      const e = err as FastifyError
      e.statusCode = 400
      done(e)
    }
  })

  // Uniform error envelope: { error: { code, message, details } } — matches src/api.ts.
  app.setErrorHandler((err: FastifyError, req, reply) => {
    if (err instanceof ApiError) {
      return reply.code(err.statusCode).send({
        error: { code: err.code, message: err.message, details: err.details },
      })
    }
    if (err.validation) {
      return reply.code(400).send({
        error: { code: 'BAD_REQUEST', message: err.message, details: err.validation },
      })
    }
    if (err.statusCode && err.statusCode < 500) {
      return reply.code(err.statusCode).send({
        error: { code: err.code || 'ERROR', message: err.message },
      })
    }
    req.log.error(err)
    // Kept for the operator, who gets an email (errors.ts). The route pattern, not
    // the URL, so /orders/1 and /orders/2 are the same place.
    recordError({
      source: 'server',
      message: err.message || String(err),
      stack: err.stack,
      path: `${req.method} ${req.routeOptions?.url || req.url.split('?')[0]}`,
      workspaceId: req.auth?.workspaceId,
      userId: req.auth?.userId,
      userAgent: String(req.headers['user-agent'] || ''),
    }, req.log)
    return reply.code(500).send({
      error: { code: 'INTERNAL', message: 'internal server error' },
    })
  })

  // The built web app (../dist) is served at / when it exists, unless
  // SERVE_WEB=0. WEB_DIST points elsewhere if the bundle lives somewhere else.
  const here = dirname(fileURLToPath(import.meta.url))
  const webDist = resolve(process.env.WEB_DIST || resolve(here, '../../dist'))
  const serveWeb = process.env.SERVE_WEB !== '0' && existsSync(resolve(webDist, 'index.html'))
  if (serveWeb) {
    await app.register(fastifyStatic, {
      root: webDist, index: false, cacheControl: false,
      // Hashed bundles never change; the shell and service worker must revalidate.
      setHeaders: (res, path) => {
        res.header('cache-control', /[\\/]assets[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache')
      },
    })
  }

  app.setNotFoundHandler((req, reply) => {
    // Browser navigations to an unknown path get the app shell.
    if (serveWeb && req.method === 'GET' && (req.headers.accept || '').includes('text/html')) {
      return reply.header('cache-control', 'no-cache').sendFile('index.html')
    }
    reply.code(404).send({
      error: { code: 'NOT_FOUND', message: `no route for ${req.method} ${req.url}` },
    })
  })

  app.get('/', async (req, reply) => {
    if (serveWeb && (req.headers.accept || '').includes('text/html')) {
      return reply.header('cache-control', 'no-cache').sendFile('index.html')
    }
    return { name: 'magazin-api', status: 'ok' }
  })
  // signup: whether the sign-in screen offers "Create workspace" (SIGNUP_OPEN);
  // mail: whether "Forgot password?" can email a link (mail.ts);
  // features: which switched parts the app shows (features.ts).
  app.get('/health', async () => ({ ok: true, name: 'magazin-api', signup: SIGNUP_OPEN, mail: mailEnabled(), features: features(), ts: new Date().toISOString() }))

  await app.register(authRoutes)
  await app.register(productRoutes)
  await app.register(businessRoutes)
  await app.register(orderRoutes)
  await app.register(teamRoutes)
  await app.register(invoiceRoutes)
  await app.register(miscRoutes)
  await app.register(dbViewerRoutes)
  await app.register(workspaceRoutes)
  await app.register(standingRoutes)
  await app.register(promotionRoutes)
  await app.register(fiscalRoutes)
  await app.register(emptiesRoutes)
  await app.register(returnRoutes)
  await app.register(shopPriceRoutes)
  await app.register(cashRoutes)
  await app.register(shopCreditRoutes)
  await app.register(purchaseRoutes)
  // Switched off (features.ts), van sales has no endpoints: 404.
  if (features().vanSales) await app.register(vanRoutes)
  await app.register(opsRoutes)
  await app.register(legalRoutes)
  await app.register(billingRoutes)

  return app
}
