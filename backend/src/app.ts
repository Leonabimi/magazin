// app.js — builds the Fastify app (routes, CORS, error envelope) without listening.
// server.js starts it on a port; the Vitest suites drive it through app.inject().
import Fastify from 'fastify'
import type { FastifyError, FastifyServerOptions } from 'fastify'
import cors from '@fastify/cors'
import { DB_PATH } from './db.ts'
import { ApiError } from './util.ts'

import authRoutes from './routes/auth.ts'
import productRoutes from './routes/products.ts'
import businessRoutes from './routes/businesses.ts'
import orderRoutes from './routes/orders.ts'
import teamRoutes from './routes/team.ts'
import invoiceRoutes from './routes/invoices.ts'
import miscRoutes from './routes/misc.ts'
import dbViewerRoutes from './routes/db-viewer.ts'

export async function buildApp({
  logger = { level: process.env.LOG_LEVEL || 'info' },
}: { logger?: FastifyServerOptions['logger'] } = {}) {
  const app = Fastify({ logger })

  // CORS_ORIGIN="https://app.example.com,https://admin.example.com" locks the
  // browser origins that may call the API. Unset -> reflect any origin (dev).
  // Auth is bearer-token, not cookies, so CORS is a hardening layer, not the
  // tenant boundary — that's the JWT + per-workspace query scoping.
  const corsOrigin = process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',').map((s) => s.trim())
    : true
  await app.register(cors, {
    origin: corsOrigin,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['content-type', 'authorization', 'idempotency-key'],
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

  // Uniform error envelope: { error: { code, message, details } } — matches src/api.js.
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
    return reply.code(500).send({
      error: { code: 'INTERNAL', message: 'internal server error' },
    })
  })

  app.setNotFoundHandler((req, reply) => {
    reply.code(404).send({
      error: { code: 'NOT_FOUND', message: `no route for ${req.method} ${req.url}` },
    })
  })

  app.get('/', async () => ({ name: 'magazin-api', status: 'ok', db: DB_PATH }))
  app.get('/health', async () => ({ ok: true, ts: new Date().toISOString() }))

  await app.register(authRoutes)
  await app.register(productRoutes)
  await app.register(businessRoutes)
  await app.register(orderRoutes)
  await app.register(teamRoutes)
  await app.register(invoiceRoutes)
  await app.register(miscRoutes)
  await app.register(dbViewerRoutes)

  return app
}
